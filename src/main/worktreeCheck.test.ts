import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { checkWorktree, onlyHere, usersOf } from './worktreeCheck'

let root = ''
let main = ''
let tree = ''
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), text)
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'sb-tree-')))
  main = join(root, 'main')
  tree = join(root, 'tree')
  mkdirSync(main)
  git(main, 'init', '-q', '-b', 'main')
  put(main, '.gitignore', '.env*\nnode_modules/\ndist/\nnotes/\n*.log\n')
  put(main, 'alpha.txt', 'one')
  git(main, 'add', '.')
  git(main, 'commit', '-q', '-m', 'first')
  git(main, 'worktree', 'add', '-q', '-b', 'work', tree)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('a clean worktree loses nothing', async () => {
  expect(await checkWorktree(tree, 'work')).toMatchObject({ exists: true, changed: [], kept: [], loose: 0, unpushed: 0, merged: true, unread: false })
  expect((await checkWorktree(join(root, 'gone'), 'work')).exists).toBe(false)
})

test('uncommitted files keep their whole names, the first one too', async () => {
  put(tree, 'alpha.txt', 'two')
  put(tree, '새 파일.txt', 'x')
  expect((await checkWorktree(tree, 'work')).changed).toEqual(['alpha.txt', '새 파일.txt'])
})

test('ignored files count when they are only here, not when a tool makes them again', async () => {
  put(main, '.env', 'A=1')
  put(tree, '.env', 'A=1')
  put(tree, '.env.local', 'B=2')
  put(tree, 'notes/plan.md', 'plan')
  put(tree, 'node_modules/x/.env', 'C=3')
  put(tree, 'dist/app.js', 'built')
  put(tree, 'dist/server.pem', 'key')
  put(tree, 'debug.log', 'log')
  symlinkSync(join(main, '.env'), join(tree, '.env.link'))
  expect((await checkWorktree(tree, 'work')).kept.sort()).toEqual(['.env.local', 'dist/server.pem', 'notes/plan.md'])
  // The same name with other words in it is a file of its own.
  put(tree, '.env', 'A=9')
  expect((await checkWorktree(tree, 'work')).kept).toContain('.env')
})

test('commits left on a detached HEAD count', async () => {
  git(tree, 'checkout', '-q', '--detach')
  put(tree, 'beta.txt', 'b')
  git(tree, 'add', 'beta.txt')
  git(tree, 'commit', '-q', '-m', 'loose')
  expect(await checkWorktree(tree, 'work')).toMatchObject({ loose: 1, changed: [] })
})

test('what git could not tell is said to be unread, not clean', async () => {
  rmSync(join(tree, '.git'))
  expect((await checkWorktree(tree, 'work')).unread).toBe(true)
  put(tree, 'notes/a', '1')
  put(tree, 'notes/b', '1')
  expect(onlyHere(tree, main, ['notes/'], 2).whole).toBe(false)
})

test('programs in the folder or below are named, a neighbour with a longer name is not', () => {
  const out = 'p1\ncnode\nfcwd\nn/w/tree\np2\nczsh\nfcwd\nn/w/tree/src\np3\ncvim\nfcwd\nn/w/tree-2\np9\ncself\nfcwd\nn/\n'
  expect(usersOf(out, '/w/tree', 9)).toEqual(['node (1)', 'zsh (2)'])
  expect(usersOf(out, '/w/tree', 10)).toBe(null)
  expect(usersOf('', '/w/tree', 9)).toBe(null)
})

test.runIf(process.platform === 'darwin')('a real program working there is found, the check itself is not', async () => {
  expect((await checkWorktree(tree, 'work')).users).toEqual([])
  const child = spawn('sleep', ['30'], { cwd: tree })
  try {
    await new Promise(resolve => child.once('spawn', resolve))
    expect((await checkWorktree(tree, 'work')).users).toEqual([`sleep (${child.pid})`])
  } finally {
    child.kill()
  }
})
