import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { homeOf, workFolderOf, workFolders, WORK_FOLDERS_KEY } from '../shared/workFolders'
import type { Reply } from '../shared/types'
import { canSplit, checkWorkFolder, createWorkFolders, makeWorkFolder, removeWorkFolder, slugOf } from './workFolders'

let dir = ''
let repo = ''
let root = ''
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim()
const write = (path: string, text: string) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}
const AT = new Date(2026, 0, 2, 3, 4)
const make = async (cwd = repo, text = '') => {
  const made = await makeWorkFolder(root, cwd, text, AT)
  if ('error' in made) throw new Error(made.error)
  return made
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'work-')))
  repo = join(dir, 'web')
  root = join(dir, 'worktrees')
  mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  write(join(repo, '.gitignore'), '.env\n.env.local\nsecret.json\nnode_modules/\n')
  write(join(repo, 'app/a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'first')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('a name comes from plain words of the instruction, never from what looks like a secret', () => {
  expect(slugOf('Fix the login button, please!', AT)).toBe('fix-the-login-button-please')
  expect(slugOf('로그인 오류를 고쳐 줘', AT)).toBe('0102-0304')
  expect(slugOf('use token=abcdefghijk and q8Zk2fp0aLwe91mmZZt12 to log in', AT)).toBe('use-token-and-to-log')
})

test('only a folder in a repository with a commit can be split', async () => {
  write(join(repo, 'app/a.txt'), 'two\n')
  write(join(repo, 'new.txt'), 'x')
  expect(await canSplit(join(repo, 'app'))).toEqual({ ok: true, changed: 2 })
  const plain = join(dir, 'plain')
  mkdirSync(plain)
  expect((await canSplit(plain)).ok).toBe(false)
  git(plain, 'init', '-q')
  expect((await canSplit(plain)).ok).toBe(false)
  expect((await canSplit(join(dir, 'none'))).ok).toBe(false)
})

test('the folder has the commit, a branch of its own and the env files, at the same place in the project', async () => {
  write(join(repo, '.env'), 'A=1')
  write(join(repo, 'app/.env.local'), 'B=2')
  write(join(repo, 'secret.json'), '{}')
  write(join(repo, 'node_modules/x/.env'), 'no')
  const { folder, at } = await make(join(repo, 'app'), 'Fix the login')
  expect([folder.repo, folder.base, folder.branch, at]).toEqual([repo, 'main', 'switchboard/fix-the-login', join(folder.path, 'app')])
  expect(folder.path.startsWith(root)).toBe(true)
  expect(readFileSync(join(folder.path, '.env'), 'utf8') + readFileSync(join(at, '.env.local'), 'utf8')).toBe('A=1B=2')
  expect([existsSync(join(folder.path, 'secret.json')), existsSync(join(folder.path, 'node_modules'))]).toEqual([false, false])
  expect(git(folder.path, 'branch', '--show-current')).toBe(folder.branch)
  // The same words again get a folder of their own.
  expect((await make(repo, 'Fix the login')).folder.branch).toBe('switchboard/fix-the-login-2')
})

test('.worktreeinclude says what to bring instead, ignored files only, and no links', async () => {
  write(join(repo, '.worktreeinclude'), 'secret.json\nloose.txt\nnode_modules/link\n')
  write(join(repo, 'secret.json'), '{}')
  write(join(repo, 'loose.txt'), 'not ignored')
  write(join(repo, '.env'), 'A=1')
  mkdirSync(join(repo, 'node_modules'))
  symlinkSync(join(repo, 'secret.json'), join(repo, 'node_modules/link'))
  const { folder } = await make()
  expect(['secret.json', 'loose.txt', '.env', 'node_modules/link'].map(f => existsSync(join(folder.path, f)))).toEqual([true, false, false, false])
})

test('it goes when nothing is lost, and its branch with it only once merged', async () => {
  const { folder } = await make()
  expect(await checkWorkFolder(folder)).toMatchObject({ exists: true, safe: true, ahead: 0 })
  write(join(folder.path, 'app/a.txt'), 'two\n')
  expect(await removeWorkFolder(folder, false, 0)).toMatchObject({ ok: false })
  git(folder.path, 'commit', '-q', '-am', 'second')
  expect(await checkWorkFolder(folder)).toMatchObject({ safe: true, ahead: 1 })
  expect(await removeWorkFolder(folder, false, 0)).toEqual({ ok: true, kept: folder.branch })
  expect([existsSync(folder.path), git(repo, 'log', '-1', '--format=%s', folder.branch)]).toEqual([false, 'second'])

  const other = (await make(repo, 'other work')).folder
  write(join(other.path, 'b.txt'), 'b')
  git(other.path, 'add', '.')
  git(other.path, 'commit', '-q', '-m', 'third')
  git(repo, 'merge', '-q', '--no-edit', other.branch)
  expect(await removeWorkFolder(other, false, 0)).toEqual({ ok: true })
  expect(git(repo, 'branch', '--list', other.branch)).toBe('')
})

test('a branch whose merge cannot be told stays, and a forced removal takes the rest', async () => {
  const { folder } = await make()
  write(join(folder.path, 'app/a.txt'), 'two\n')
  git(repo, 'branch', '-m', 'main', 'trunk')
  expect((await checkWorkFolder(folder)).ahead).toBe(-1)
  expect(await removeWorkFolder(folder, true, 0)).toEqual({ ok: true })
  expect([existsSync(folder.path), git(repo, 'branch', '--list', folder.branch)]).toEqual([false, folder.branch])
})

test('the list is kept in the setting: added when made, gone when removed, by hand too', async () => {
  const settings: Record<string, unknown> = {}
  const call = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    if (method === 'POST') Object.assign(settings, { [(body as { key: string }).key]: (body as { value: unknown }).value })
    return { ok: true, status: 200, json: path === '/state' ? { settings } : {} }
  }
  const book = createWorkFolders({ call, root })
  const [a, b] = await Promise.all([book.make(repo, 'first job'), book.make(repo, 'second job')])
  if ('error' in a || 'error' in b) throw new Error('not made')
  const listed = () => workFolders(settings[WORK_FOLDERS_KEY]).map(f => f.branch)
  expect(listed()).toEqual(['switchboard/first-job', 'switchboard/second-job'])
  expect(homeOf(workFolders(settings[WORK_FOLDERS_KEY]), join(a.folder.path, 'app'))).toBe(join(repo, 'app'))
  expect(workFolderOf(workFolders(settings[WORK_FOLDERS_KEY]), `${a.folder.path}-more`)).toBeUndefined()
  expect(await book.remove(a.folder.path, false)).toEqual({ ok: true })
  expect(await book.remove(a.folder.path, false)).toMatchObject({ ok: false })
  expect(await book.check(join(dir, 'elsewhere'))).toBeNull()
  rmSync(b.folder.path, { recursive: true })
  expect(await book.remove(b.folder.path, false)).toEqual({ ok: true })
  expect(listed()).toEqual([])
  expect(await createWorkFolders({ call: async () => ({ ok: false, status: 0, json: {} }), root }).make(repo, 'x')).toHaveProperty('error')
})
