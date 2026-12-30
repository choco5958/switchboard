import { execFile } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { WorktreeCheck } from '../shared/types'

// What removing a worktree would lose, shown before the person removes it: uncommitted changes,
// ignored files that are nowhere else, commits no branch holds, and the programs working there.
// What could not be read is said to be unread, never shown as clean.

type Ran = { code: number; out: string }
export type Run = (command: string, args: string[], cwd?: string) => Promise<Ran>

// The output as it is: a status line may start with a space.
const runRaw: Run = (command, args, cwd) =>
  new Promise(resolve => {
    execFile(command, args, { cwd, maxBuffer: 32 * 1024 * 1024, timeout: 15_000 }, (error, stdout) => {
      const code = (error as { code?: unknown } | null)?.code
      resolve({ code: error ? (typeof code === 'number' ? code : 1) : 0, out: stdout })
    })
  })

// Folders only tools write to: an install or a build makes them again.
const REMADE = new Set([
  'node_modules', 'target', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.gradle',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.svelte-kit', '.terraform', '.vite', 'DerivedData', 'Pods',
])
// Build output. A person sometimes keeps a key or an env file in one, so those are still looked for.
const OUTPUT = new Set(['dist', 'build', 'out', 'vendor', 'coverage', 'test-results'])
const REMADE_FILE = /^(?:\.DS_Store|Thumbs\.db|next-env\.d\.ts|\.eslintcache)$|\.(?:log|tsbuildinfo|pyc)$/
const SECRET_FILE = /^\.env(?:\..+)?$|\.(?:pem|key|p8|p12|pfx|jks|keystore)$/i
const SAMPLE_FILE = /\.(?:example|sample|template)$/i
const WALK_MAX = 20_000

// The same bytes in the main folder: nothing is lost with this copy.
function sameFile(a: string, b: string): boolean {
  try {
    const [x, y] = [lstatSync(a), lstatSync(b)]
    return x.isFile() && y.isFile() && x.size === y.size && readFileSync(a).equals(readFileSync(b))
  } catch {
    return false
  }
}

// Of the paths git ignores (a folder ends with "/"), the files that are only in `root`.
// `whole` is false when there was too much to look through or a folder could not be read.
export function onlyHere(root: string, main: string, ignored: string[], max = WALK_MAX): { kept: string[]; whole: boolean } {
  const kept: string[] = []
  let seen = 0
  let whole = true
  const visit = (path: string, output: boolean): void => {
    if (!whole) return
    if (++seen > max) {
      whole = false
      return
    }
    const name = path.slice(path.lastIndexOf('/') + 1)
    let stat
    try {
      stat = lstatSync(join(root, path))
    } catch {
      whole = false
      return
    }
    if (stat.isDirectory()) {
      if (REMADE.has(name)) return
      let names: string[]
      try {
        names = readdirSync(join(root, path))
      } catch {
        whole = false
        return
      }
      for (const child of names) visit(`${path}/${child}`, output || OUTPUT.has(name))
      return
    }
    // A link's file is elsewhere.
    if (!stat.isFile() || REMADE_FILE.test(name)) return
    if (output && (!SECRET_FILE.test(name) || SAMPLE_FILE.test(name))) return
    if (main && sameFile(join(root, path), join(main, path))) return
    kept.push(path)
  }
  for (const entry of ignored) {
    const path = entry.replace(/\/$/, '')
    const parents = path.split('/').slice(0, -1)
    if (parents.some(p => REMADE.has(p))) continue
    visit(path, parents.some(p => OUTPUT.has(p)))
  }
  return { kept, whole }
}

// The programs whose current folder is `root` or below, from `lsof -Fpcn`; null when the answer
// is not whole (this process, `self`, must be in it).
export function usersOf(out: string, root: string, self: number): string[] | null {
  const lines = out.split('\n')
  if (!lines.includes(`p${self}`)) return null
  const found = new Set<string>()
  let pid = 0
  let name = ''
  for (const line of lines) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'c') name = line.slice(1)
    else if (line[0] === 'n' && (line.slice(1) === root || line.startsWith(root + sep, 1))) found.add(`${name} (${pid})`)
  }
  return [...found]
}

async function users(root: string, run: Run): Promise<string[] | null> {
  // Windows does not remove a folder a program is in.
  if (process.platform === 'win32') return []
  // +c0 keeps the whole program name. lsof ends with 1 when it could not read one process.
  const { out } = await run('lsof', ['+c0', '-a', '-d', 'cwd', '-u', String(process.getuid!()), '-Fpcn'])
  return usersOf(out, realpathSync(root), process.pid)
}

export async function checkWorktree(path: string, branch: string, run: Run = runRaw): Promise<WorktreeCheck> {
  const check: WorktreeCheck = { exists: false, changed: [], unpushed: 0, merged: false, base: '', kept: [], loose: 0, users: [], unread: false }
  if (!existsSync(path)) return check
  const git = (...args: string[]) => run('git', args, path)
  const line = async (...args: string[]) => {
    const ran = await git(...args)
    return ran.code === 0 ? ran.out.trim() : ''
  }
  const [status, ignored, trees, loose] = await Promise.all([
    git('status', '--porcelain', '--no-renames', '-z'),
    git('ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'),
    git('worktree', 'list', '--porcelain', '-z'),
    // None while a branch is checked out: these are commits made on a detached HEAD.
    git('rev-list', '--count', 'HEAD', '--not', '--branches', '--tags', '--remotes'),
  ])
  const base = (await line('rev-parse', '--abbrev-ref', 'origin/HEAD')) || 'main'
  const against = (await line('rev-parse', '--abbrev-ref', `${branch}@{upstream}`)) || base
  const ahead = await line('rev-list', '--count', `${against}..${branch}`)
  const merged = await git('merge-base', '--is-ancestor', branch, base)
  const main = /^worktree ([^\0]+)/.exec(trees.out)?.[1] ?? ''
  const files = onlyHere(path, main, ignored.out.split('\0').filter(Boolean))
  return {
    exists: true,
    changed: status.out.split('\0').filter(Boolean).map(entry => entry.slice(3)),
    unpushed: Number(ahead) || 0,
    merged: merged.code === 0,
    base,
    kept: files.kept,
    loose: Number(loose.out) || 0,
    // Last: the git runs above work in the folder too, and would be counted.
    users: await users(path, run),
    unread: [status, ignored, loose].some(ran => ran.code !== 0) || !files.whole,
  }
}
