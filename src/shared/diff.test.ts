import { expect, test } from 'vitest'
import { changedPart, diffRows } from './diff'

test('removed and added lines stand side by side, with their numbers', () => {
  const patch = ['diff --git a/a b/a', '--- a/a', '+++ b/a', '@@ -1,4 +1,5 @@', ' one', '-const a = 1', '-gone', '+const a = 2', ' four', '+--- new', '\\ No newline at end of file', ''].join('\n')
  expect(diffRows(patch)).toEqual([
    { kind: 'same', old: { n: 1, text: 'one' }, now: { n: 1, text: 'one' } },
    { kind: 'changed', old: { n: 2, text: 'const a = 1', mark: [10, 11] }, now: { n: 2, text: 'const a = 2', mark: [10, 11] } },
    { kind: 'changed', old: { n: 3, text: 'gone' } },
    { kind: 'same', old: { n: 4, text: 'four' }, now: { n: 3, text: 'four' } },
    { kind: 'changed', now: { n: 4, text: '--- new' } },
  ])
})

test('lines left out between two changes are a gap', () => {
  const rows = diffRows('@@ -10,2 +10,2 @@ function x() {\n a\n-b\n+c\n@@ -40 +40 @@\n-d\n+e\n')
  expect(rows.map(r => r.kind)).toEqual(['gap', 'same', 'changed', 'gap', 'changed'])
  expect(rows[4]).toMatchObject({ old: { n: 40 }, now: { n: 40 } })
})

test('a new file has no left side, an empty patch no rows, a huge line is cut', () => {
  expect(diffRows('--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+x\r\n')).toEqual([{ kind: 'changed', now: { n: 1, text: 'x' } }])
  expect(diffRows('')).toEqual([])
  const [row] = diffRows(`@@ -0,0 +1 @@\n+${'x'.repeat(5000)}\n`)
  expect(row?.kind === 'changed' && row.now?.text.length).toBe(1001)
})

test('only what differs is marked, never half an emoji, nothing when too little is shared', () => {
  expect(changedPart('foo(bar)', 'foo(bar, 1)')).toEqual({ old: [7, 7], now: [7, 10] })
  expect(changedPart('alpha beta', 'other words')).toBeNull()
  expect(changedPart('status 😀 ok', 'status 😁 ok')).toEqual({ old: [7, 9], now: [7, 9] })
})
