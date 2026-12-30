import { expect, test } from 'vitest'
import { cut, saidLine } from './text'

test('a cut never leaves half of a character', () => {
  expect(cut('ab😀c', 3)).toBe('ab')
  expect(cut('ab😀c', 4)).toBe('ab😀')
  expect(cut('abc', 5)).toBe('abc')
})

test('what an answer says first is one plain line', () => {
  expect(saidLine('## **고쳤습니다**\n- 시험 12개 통과')).toBe('고쳤습니다')
  expect(saidLine('\n```ts\nconst a = 1')).toBe('const a = 1')
  expect(saidLine('1. See [the page](https://example.com/a) and `run.sh`')).toBe('See the page and run.sh')
  expect(saidLine('---\n***\n')).toBe('')
  expect(saidLine('a'.repeat(300), 10)).toBe(`${'a'.repeat(9)}…`)
  expect(saidLine('snake_case stays, 3 * 4 too')).toBe('snake_case stays, 3 * 4 too')
})
