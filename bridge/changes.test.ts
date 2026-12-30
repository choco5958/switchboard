import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changedFiles, forkOf, patchOf, pruneStores, topOf, treeOf } from './changes.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'cide-changes-')))
after(() => rmSync(root, { recursive: true, force: true }))
const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
function repo(name: string): { dir: string; store: string; write: (path: string, text: string) => void } {
  const dir = join(root, name)
  mkdirSync(dir)
  run(dir, 'init', '-q', '-b', 'main')
  const write = (path: string, text: string) => writeFileSync(join(dir, path), text)
  write('.gitignore', '.env\n')
  write('a.txt', 'one\ntwo\nthree\n')
  write('b.txt', 'b1\nb2\nb3\nb4\n')
  run(dir, 'add', '.')
  run(dir, 'commit', '-qm', 'first')
  return { dir, store: join(root, `${name}-store`), write }
}

test('only what changed after the start shows, committed on the way or not', async () => {
  const { dir, store, write } = repo('r1')
  // Uncommitted before the task: not the task's.
  write('a.txt', 'one\nTWO\nthree\n')
  write('before.txt', 'x\n')
  const base = (await treeOf(dir, store))!
  write('a.txt', 'one\nTWO\nthree!\n')
  write('새 파일.txt', 'n\n')
  write('.env', 'K=1\n')
  renameSync(join(dir, 'b.txt'), join(dir, 'c.txt'))
  run(dir, 'add', 'a.txt')
  run(dir, 'commit', '-qm', 'on the way')
  const now = (await treeOf(dir, store))!
  assert.deepEqual((await changedFiles(dir, store, base, now)).sort((x, y) => (x.path < y.path ? -1 : 1)), [
    { path: 'a.txt', how: 'changed', added: 1, removed: 1, binary: false },
    { path: 'c.txt', from: 'b.txt', how: 'renamed', added: 0, removed: 0, binary: false },
    { path: '새 파일.txt', how: 'added', added: 1, removed: 0, binary: false },
  ])
  const { patch, cut } = await patchOf(dir, store, base, now, 'a.txt')
  assert.equal(cut, false)
  assert.match(patch, /\n TWO\n-three\n\+three!\n/)
})

test('the repository itself is left as it was', async () => {
  const { dir, store, write } = repo('r2')
  write('a.txt', 'staged\n')
  run(dir, 'add', 'a.txt')
  write('a.txt', 'staged and edited\n')
  write('new.txt', 'only here\n')
  const look = () => [run(dir, 'count-objects', '-v'), run(dir, 'rev-parse', 'HEAD'), run(dir, 'diff', '--cached'), readFileSync(join(dir, '.git/index')).toString('hex')]
  const before = look()
  const tree = await treeOf(dir, store)
  assert.ok(tree)
  assert.deepEqual(look(), before)
  assert.throws(() => run(dir, 'cat-file', '-e', tree))
})

test('a same-size edit in the same second as the commit is seen', async () => {
  const { dir, store, write } = repo('r3')
  const base = (await treeOf(dir, store))!
  write('a.txt', 'one\ntwo\nTHREE\n')
  assert.deepEqual((await changedFiles(dir, store, base, (await treeOf(dir, store))!)).map(f => f.path), ['a.txt'])
})

test('a worktree is compared with where its branch left main', async () => {
  const { dir, write } = repo('r4')
  const tree = join(root, 'r4-tree')
  run(dir, 'worktree', 'add', '-q', '-b', 'work', tree)
  write('b.txt', 'main went on\n')
  run(dir, 'commit', '-qam', 'main goes on')
  writeFileSync(join(tree, 'a.txt'), 'work\n')
  run(tree, 'commit', '-qam', 'work')
  const store = join(root, 'r4-store')
  assert.equal(await topOf(tree), tree)
  assert.deepEqual((await changedFiles(tree, store, (await forkOf(tree))!, (await treeOf(tree, store))!)).map(f => f.path), ['a.txt'])
})

test('no repository, no commit yet, a bad tree name, a pattern for a path', async () => {
  const plain = join(root, 'plain')
  mkdirSync(plain)
  assert.equal(await topOf(plain), null)
  assert.equal(await topOf(join(root, 'gone')), null)
  run(plain, 'init', '-q', '-b', 'main')
  writeFileSync(join(plain, 'x.txt'), 'x\n')
  const store = join(root, 'plain-store')
  const base = (await treeOf(plain, store))!
  writeFileSync(join(plain, 'y.txt'), 'y\n')
  const now = (await treeOf(plain, store))!
  assert.deepEqual((await changedFiles(plain, store, base, now)).map(f => f.path), ['y.txt'])
  assert.equal(await forkOf(plain), null)
  assert.equal((await patchOf(plain, store, base, now, '*.txt')).patch, '')
  await assert.rejects(patchOf(plain, store, '--output=/tmp/x', now, 'y.txt'))
})

test('stores nobody opened for a month go, nothing else does', () => {
  const stores = join(root, 'stores')
  for (const name of ['task-1', 'task-2', 'keep']) mkdirSync(join(stores, name), { recursive: true })
  const old = Date.now() / 1000 - 40 * 86_400
  for (const name of ['task-1', 'keep']) utimesSync(join(stores, name), old, old)
  pruneStores(stores)
  assert.deepEqual(['task-1', 'task-2', 'keep'].map(name => existsSync(join(stores, name))), [false, true, true])
  pruneStores(join(root, 'none'))
})
