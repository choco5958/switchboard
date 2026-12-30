import { execFile } from 'node:child_process'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { createHash } from 'node:crypto'
import { listed, t } from '../shared/i18n'
import { maskSecrets } from '../shared/pageLog'
import { WORK_FOLDERS_KEY, workFolders, type WorkFolder } from '../shared/workFolders'
import type { Reply, WorkCheck } from '../shared/types'
import { checkWorktree } from './worktreeCheck'

// Making and removing a session's own work folder (src/shared/workFolders.ts): a git worktree on a
// new branch, outside the project's folder. Copying what .worktreeinclude names follows Claude
// Code's own worktrees and ccmanager's worktreeInclude.ts (MIT, github.com/kbwo/ccmanager).

const GIT_MS = 5 * 60_000 // a big project takes a while to write out
const COPY_MAX = 2000

type Ran = { code: number; out: string; err: string }
const git = (cwd: string, args: string[], input?: string): Promise<Ran> =>
  new Promise(resolve => {
    const child = execFile('git', args, { cwd, maxBuffer: 32 * 1024 * 1024, timeout: GIT_MS, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' } }, (error, stdout, stderr) => {
      const code = (error as { code?: unknown } | null)?.code
      resolve({ code: error ? (typeof code === 'number' ? code : 1) : 0, out: stdout, err: stderr })
    })
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
const said = (ran: Ran) => (ran.code === 0 ? ran.out.trim() : '')

// Whether a session in `cwd` can have a folder of its own: it is in a git repository with a commit.
// `changed`: files changed there and not committed, which the new folder will not have.
export async function canSplit(cwd: string): Promise<{ ok: boolean; changed: number }> {
  if (!existsSync(cwd)) return { ok: false, changed: 0 }
  const [head, status] = await Promise.all([git(cwd, ['rev-parse', '--verify', '-q', 'HEAD']), git(cwd, ['status', '--porcelain', '--no-renames', '-z'])])
  const bare = said(await git(cwd, ['rev-parse', '--is-inside-work-tree'])) !== 'true'
  return { ok: head.code === 0 && !bare, changed: status.code === 0 ? status.out.split('\0').filter(Boolean).length : 0 }
}

// A name for the branch and the folder: the first words of the instruction that are safe in both,
// else the time. The branch may be pushed one day, so nothing that looks like a secret goes in.
export function slugOf(text: string, at: Date): string {
  const words = (maskSecrets(text).toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => /^[a-z]{2,16}$/.test(word))
  const two = (n: number) => String(n).padStart(2, '0')
  const time = `${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}`
  return words.length >= 2 ? words.slice(0, 5).join('-').slice(0, 40).replace(/-+$/, '') : time
}

// The files git ignores that a run needs all the same: what .worktreeinclude names (its patterns are
// .gitignore's), or without one the .env files.
async function wanted(repo: string): Promise<string[]> {
  if (!existsSync(join(repo, '.worktreeinclude'))) {
    const ran = await git(repo, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'])
    return said(ran) ? ran.out.split('\0').filter(path => /(^|\/)\.env(\.[^/]+)?$/.test(path)) : []
  }
  const named = await git(repo, ['ls-files', '--others', '--ignored', '--exclude-from=.worktreeinclude', '-z'])
  if (!said(named)) return []
  const ignored = await git(repo, ['check-ignore', '-z', '--stdin'], named.out)
  return ignored.out.split('\0').filter(Boolean)
}

function copyInto(repo: string, path: string, files: string[]): void {
  for (const file of files.slice(0, COPY_MAX)) {
    try {
      // A link's file is elsewhere, and writing through one could leave the new folder.
      if (!lstatSync(join(repo, file)).isFile() || existsSync(join(path, file))) continue
      mkdirSync(dirname(join(path, file)), { recursive: true })
      copyFileSync(join(repo, file), join(path, file), constants.COPYFILE_FICLONE)
    } catch {
      // Left out: the session says what it misses.
    }
  }
}

// Makes the folder for a session started in `cwd`. `at`: the same place in it (a project may be a
// folder inside its repository).
export async function makeWorkFolder(root: string, cwd: string, text: string, now = new Date()): Promise<{ folder: WorkFolder; at: string } | { error: string }> {
  const top = said(await git(cwd, ['rev-parse', '--show-toplevel']))
  if (!top) return { error: t('work.noRepo') }
  // The path git reports has its links followed; `cwd` may not.
  const inside = relative(top, realpathSync(cwd))
  const base = said(await git(top, ['symbolic-ref', '--short', '-q', 'HEAD']))
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const parent = join(realpathSync(root), `${basename(top)}-${createHash('sha256').update(top).digest('hex').slice(0, 6)}`)
  const slug = slugOf(text, now)
  for (let n = 1; n <= 50; n++) {
    const name = n === 1 ? slug : `${slug}-${n}`
    const [path, branch] = [join(parent, name), `switchboard/${name}`]
    if (existsSync(path) || said(await git(top, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]))) continue
    mkdirSync(parent, { recursive: true, mode: 0o700 })
    const made = await git(top, ['worktree', 'add', '-b', branch, path, 'HEAD'])
    if (made.code !== 0) return { error: t('work.failed', { error: made.err.trim().split('\n').at(-1) ?? '' }) }
    copyInto(top, path, await wanted(top))
    return { folder: { path, repo: top, branch, base, at: now.getTime() }, at: inside ? join(path, inside) : path }
  }
  return { error: t('work.failed', { error: slug }) }
}

// `safe`: nothing in it is lost with the folder (its commits are on its branch). `ahead`: commits
// not yet in the branch it was made from; -1 when that cannot be told.
export async function checkWorkFolder(folder: WorkFolder): Promise<WorkCheck> {
  const check = await checkWorktree(folder.path, folder.branch)
  const counted = await git(folder.repo, ['rev-list', '--count', `${folder.base || 'HEAD'}..${folder.branch}`, '--'])
  const ahead = counted.code === 0 ? Number(counted.out) : -1
  const safe = !check.exists || (check.changed.length === 0 && check.kept.length === 0 && check.loose === 0 && !check.unread)
  return { ...check, ahead, safe }
}

// Takes the folder away. Without `force` only when nothing in it is lost and no program works in it
// (a session just closed is given a moment to end). Its branch goes too once all of it is in the
// branch it was made from; else it stays, with its commits.
export async function removeWorkFolder(folder: WorkFolder, force: boolean, waitMs = 5000): Promise<{ ok: boolean; error?: string; kept?: string }> {
  let check = await checkWorkFolder(folder)
  for (const until = Date.now() + waitMs; check.users?.length && Date.now() < until; check = await checkWorkFolder(folder)) await new Promise(resolve => setTimeout(resolve, 500))
  if (!check.safe && !force) return { ok: false, error: t('work.notSafe') }
  if (check.users?.length && !force) return { ok: false, error: t('work.inUse', { list: listed(check.users) }) }
  if (check.exists) {
    // git refuses a folder with files it does not know, ignored ones aside: those the check looked at.
    const gone = await git(folder.repo, ['worktree', 'remove', ...(force ? ['--force'] : []), folder.path])
    if (gone.code !== 0) return { ok: false, error: t('work.removeFailed', { error: gone.err.trim().split('\n').at(-1) ?? '' }) }
  } else await git(folder.repo, ['worktree', 'prune'])
  if (check.ahead !== 0) return { ok: true, ...(check.ahead > 0 ? { kept: folder.branch } : {}) }
  await git(folder.repo, ['branch', '-D', folder.branch])
  return { ok: true }
}

type Call = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<Reply>

// The folders there are, in the setting: made, checked and removed one after another, so two at once
// do not write over each other's list.
export function createWorkFolders({ call, root }: { call: Call; root: string }) {
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const next = last.then(job, job)
    last = next.catch(() => undefined)
    return next
  }
  const list = async (): Promise<WorkFolder[] | null> => {
    const reply = await call('GET', '/state')
    return reply.ok ? workFolders((reply.json.settings as Record<string, unknown> | undefined)?.[WORK_FOLDERS_KEY]) : null
  }
  const save = (next: WorkFolder[]) => call('POST', '/settings', { key: WORK_FOLDERS_KEY, value: next })
  const find = async (path: string) => (await list())?.find(f => f.path === path)
  return {
    make: (cwd: string, text: string) =>
      inTurn(async () => {
        const known = await list()
        // A folder nobody could list afterwards is not made.
        if (!known) return { error: t('work.notConnected') }
        const made = await makeWorkFolder(root, cwd, text)
        // One taken away by hand is no longer listed.
        if ('folder' in made) await save([...known.filter(f => existsSync(f.path)), made.folder])
        return made
      }),
    check: async (path: string): Promise<WorkCheck | null> => {
      const folder = await find(path)
      return folder ? checkWorkFolder(folder) : null
    },
    remove: (path: string, force: boolean) =>
      inTurn(async () => {
        const folder = await find(path)
        if (!folder) return { ok: false, error: t('work.removeFailed', { error: path }) }
        const gone = await removeWorkFolder(folder, force)
        if (gone.ok) await save(((await list()) ?? []).filter(f => f.path !== path))
        return gone
      }),
  }
}
