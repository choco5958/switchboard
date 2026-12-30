// What changed in a folder since a task was registered. The folder's files are kept as a git tree
// at the start and compared with the files now (or when the task ended), so edits that were
// already uncommitted before are left out, and commits made on the way change nothing.
// The person's repository is only read: the trees and their files go to the app's own folder,
// through an index of our own, never to the repository's index, HEAD, branches or objects.
import { execFile } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

export type ChangedFile = { path: string; from?: string; how: 'added' | 'deleted' | 'changed' | 'renamed'; added: number; removed: number; binary: boolean }

// An untracked file larger than this is no source file: it is left out.
const FILE_MAX = 2 * 1024 * 1024
export const PATCH_MAX = 1024 * 1024

// Git's own variables of whoever started the bridge would point it at another repository.
const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string): Promise<string> {
  return new Promise((done, failed) => {
    // No fsmonitor: a repository's config must not start a program because someone looked at it.
    const child = execFile(
      'git',
      ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args],
      { cwd, env: { ...cleanEnv(), GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...env }, maxBuffer: 64 * 1024 * 1024, timeout: 30_000, windowsHide: true },
      (error, stdout) => (error ? failed(error) : done(stdout)),
    )
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
}

const listed = (out: string): string[] => out.split('\0').filter(Boolean)
const isTree = (id: string): boolean => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(id)

export async function topOf(cwd: string): Promise<string | null> {
  try {
    return (await git(cwd, ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '') || null
  } catch {
    return null
  }
}

// Git reads objects from the repository and writes them to `store`.
async function storeEnv(top: string, store: string): Promise<NodeJS.ProcessEnv> {
  const objects = resolve(top, (await git(top, ['rev-parse', '--git-path', 'objects'])).replace(/\r?\n$/, ''))
  mkdirSync(store, { recursive: true, mode: 0o700 })
  const quoted = objects.includes(delimiter) || objects.startsWith('"') ? `"${objects.replace(/["\\]/g, '\\$&')}"` : objects
  return { GIT_OBJECT_DIRECTORY: store, GIT_ALTERNATE_OBJECT_DIRECTORIES: quoted }
}

// The folder's files as they are, as a tree: tracked ones and new ones git does not ignore.
export async function treeOf(top: string, store: string): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'switchboard-index-'))
  try {
    const env = { ...(await storeEnv(top, store)), GIT_INDEX_FILE: join(dir, 'index') }
    try {
      // A copy of the person's index: files it already knows are not read again. Its time goes
      // along, rounded down: git reads a file changed at or after it instead of trusting its stat.
      const index = resolve(top, (await git(top, ['rev-parse', '--git-path', 'index'])).replace(/\r?\n$/, ''))
      const at = Math.floor(statSync(index).mtimeMs / 1000)
      copyFileSync(index, env.GIT_INDEX_FILE)
      utimesSync(env.GIT_INDEX_FILE, at, at)
    } catch {
      // A repository nothing was added to yet has none.
    }
    const fresh = listed(await git(top, ['diff-files', '--name-only', '-z'], env))
    for (const path of listed(await git(top, ['ls-files', '-o', '--exclude-standard', '-z'], env))) {
      // A folder here is another repository.
      if (path.endsWith('/')) continue
      try {
        if (lstatSync(join(top, path)).size <= FILE_MAX) fresh.push(path)
      } catch {
        // Gone since it was listed.
      }
    }
    if (fresh.length > 0) await git(top, ['update-index', '--add', '--remove', '-z', '--stdin'], env, `${fresh.join('\0')}\0`)
    const tree = (await git(top, ['write-tree'], env)).trim()
    return isTree(tree) ? tree : null
  } catch {
    return null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Where the folder's branch left the main branch, for a worktree made for one node.
export async function forkOf(top: string): Promise<string | null> {
  for (const base of ['origin/HEAD', 'main', 'master', 'origin/main', 'origin/master']) {
    try {
      const commit = (await git(top, ['merge-base', 'HEAD', base])).trim()
      return (await git(top, ['rev-parse', '--verify', `${commit}^{tree}`])).trim()
    } catch {
      // No such branch here.
    }
  }
  return null
}

const HOW: Record<string, ChangedFile['how']> = { A: 'added', D: 'deleted', R: 'renamed' }

export async function changedFiles(top: string, store: string, base: string, now: string): Promise<ChangedFile[]> {
  if (!isTree(base) || !isTree(now)) throw new Error('not a tree')
  if (base === now) return []
  const parts = (await git(top, ['diff-tree', '-r', '-M', '-z', '--raw', '--numstat', base, now], await storeEnv(top, store))).split('\0')
  const files: ChangedFile[] = []
  let at = 0
  // First ":<mode> <mode> <hash> <hash> <status>" and the name(s) of each file, then the line counts in the same order.
  while (parts[at]?.startsWith(':')) {
    const how = HOW[parts[at]!.split(' ')[4]?.[0] ?? ''] ?? 'changed'
    const from = how === 'renamed' ? parts[++at] : undefined
    files.push({ path: parts[at + 1]!, ...(from ? { from } : {}), how, added: 0, removed: 0, binary: false })
    at += 2
  }
  for (const file of files) {
    const [added = '', removed = ''] = (parts[at] ?? '').split('\t')
    if (added === '-') file.binary = true
    else [file.added, file.removed] = [Number(added) || 0, Number(removed) || 0]
    at += file.from ? 3 : 1
  }
  return files
}

export async function patchOf(top: string, store: string, base: string, now: string, path: string, from = ''): Promise<{ patch: string; cut: boolean }> {
  if (!isTree(base) || !isTree(now)) throw new Error('not a tree')
  // The path is one file's name, never a pattern; no diff or textconv program of the repository's runs.
  const args = ['--literal-pathspecs', 'diff-tree', '-r', '-M', '-p', '-U5', '--no-color', '--no-ext-diff', '--no-textconv', base, now, '--', ...(from ? [from] : []), path]
  const patch = await git(top, args, await storeEnv(top, store))
  return patch.length > PATCH_MAX ? { patch: patch.slice(0, patch.lastIndexOf('\n', PATCH_MAX)), cut: true } : { patch, cut: false }
}

// Stores nobody looked at for `days` go; a task whose store is gone shows no changes.
export function pruneStores(root: string, days = 30, at = Date.now()): void {
  let names: string[]
  try {
    names = readdirSync(root)
  } catch {
    return
  }
  for (const name of names) {
    if (!/^(?:task|node)-\d+$/.test(name)) continue
    const store = join(root, name)
    try {
      if (at - statSync(store).mtimeMs > days * 86_400_000) rmSync(store, { recursive: true, force: true })
    } catch {
      // Another run removed it.
    }
  }
}
