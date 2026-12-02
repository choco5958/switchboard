import { expect, test } from 'vitest'
import { cut } from './text'

test('a text is cut between characters, never inside one', () => {
  expect(cut('abc', 5)).toBe('abc')
  expect(cut('abcdef', 3)).toBe('abc')
  // 🚀 is two UTF-16 units: a cut after the first leaves half a character.
  expect(cut('ab🚀cd', 3)).toBe('ab')
  expect(cut('ab🚀cd', 4)).toBe('ab🚀')
  expect(cut('🚀', 1)).toBe('')
  expect(cut('한글 조사', 2)).toBe('한글')
  // Written as UTF-8 and read back, half a character comes out as another one.
  for (let max = 0; max <= 12; max++) {
    const kept = cut('a🚀b👍🏽c𠮷d', max)
    expect(new TextDecoder().decode(new TextEncoder().encode(kept)), String(max)).toBe(kept)
  }
  expect(cut('abc', 0)).toBe('')
})
