import { expect, test } from 'vitest'
import { NAME_MAX, asName, nameOfPrompt, sessionName, topicOfTitle } from './sessionName'

test('the first line of an instruction with words in it names the session', () => {
  expect(nameOfPrompt('로그인 버튼이 안 눌려요. 고쳐 주세요')).toBe('로그인 버튼이 안 눌려요. 고쳐 주세요')
  expect(nameOfPrompt('\n\n## 결제 화면\n- 버튼을 크게')).toBe('결제 화면')
  expect(nameOfPrompt('---\n> - fix the header')).toBe('fix the header')
  expect(nameOfPrompt('/review 123')).toBe('/review 123')
  for (const nothing of ['', '   ', '---', '/clear', '/model opus', '!ls -la']) expect(nameOfPrompt(nothing), nothing).toBe('')
})

test('a name is one short line without secrets or control characters', () => {
  expect(asName('a\tb\u0007c')).toBe('a b c')
  expect(asName('use sk-ant-api03-abcdefghijklmnop please')).toBe('use sk-*** please')
  const long = asName('가'.repeat(200))
  expect(long).toHaveLength(NAME_MAX)
  expect(long.endsWith('…')).toBe(true)
  // Never half an emoji.
  expect(asName(`${'a'.repeat(NAME_MAX - 2)}😀😀`)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
})

test("Claude Code's terminal title gives its name for the conversation", () => {
  expect(topicOfTitle('✳ Fix the login button')).toBe('Fix the login button')
  expect(topicOfTitle('◐ 로그인 버튼 고치기')).toBe('로그인 버튼 고치기')
  // Its own name before the first instruction, and what a shell calls its terminal.
  for (const other of ['Claude Code', '✳ Claude Code', 'user@host: ~/shop', '~/shop', 'vim README.md', '']) expect(topicOfTitle(other), other).toBe('')
})

test('the name the person gave comes first, then the CLI’s, then the first instruction', () => {
  expect(sessionName({ name: 'mine', topic: 'its', asked: 'first' })).toBe('mine')
  expect(sessionName({ name: '', topic: 'its', asked: 'first' })).toBe('its')
  expect(sessionName({ asked: 'first' })).toBe('first')
  expect(sessionName(undefined)).toBe('')
})
