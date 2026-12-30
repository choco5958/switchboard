import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createLastTerminals, lastOf, REMOVE_AFTER_MS, type OpenTerminal } from './lastTerminals'

let dir = ''
let file = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'last-'))
  file = join(dir, 'open.json')
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

const A = '11111111-2222-3333-4444-555555555555'
const B = '66666666-7777-8888-9999-000000000000'
const claude = (key: string, session: string, more: Partial<OpenTerminal> = {}): OpenTerminal => ({ key, cwd: dir, agent: 'claude', title: key, session, working: false, ...more })
const codex = (key: string): OpenTerminal => ({ key, cwd: dir, agent: 'codex', title: key, session: '', working: false })
const saved = () => (JSON.parse(readFileSync(file, 'utf8')) as { title: string }[]).map(o => o.title)

test('what is open is what can be gone on with: no empty conversation, no same one twice', () => {
  const list = lastOf([claude('a', A), claude('new', ''), codex('c1'), codex('c2')], 1)
  expect(list.map(o => [o.title, o.resume])).toEqual([['a', A], ['c1', '@last']])
})

test('the terminals a shutdown ended are offered at the next start, without their keys', () => {
  const first = createLastTerminals(file)
  first.note([claude('key-a', A, { working: true }), claude('key-b', B)])
  // The shutdown: they end, and the app goes before it writes that down.
  first.note([])
  vi.advanceTimersByTime(REMOVE_AFTER_MS - 1)
  first.stop()
  expect(readFileSync(file, 'utf8')).not.toContain('"id":"key-a"')
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0)
  const next = createLastTerminals(file)
  expect(next.offer().map(o => [o.title, o.working])).toEqual([['key-a', true], ['key-b', false]])
  // Nothing open yet is no reason to forget them.
  next.note([])
  vi.advanceTimersByTime(REMOVE_AFTER_MS * 2)
  expect(next.offer()).toHaveLength(2)
  // One taken is opened by the app; the other the person opened from the history.
  expect(next.take([next.offer()[0]!.id]).map(o => o.resume)).toEqual([A])
  next.note([claude('key-c', B)])
  expect(next.offer()).toEqual([])
  expect(saved()).toEqual(['key-c'])
})

test('one the person closed does not come back', () => {
  const one = createLastTerminals(file)
  one.note([claude('a', A), claude('b', B)])
  one.closed('a')
  expect(saved()).toEqual(['b'])
  one.note([claude('b', B)])
  one.stop()
  expect(createLastTerminals(file).offer().map(o => o.title)).toEqual(['b'])
})

test('put away, a folder that is gone or a broken file: nothing is offered', () => {
  const one = createLastTerminals(file)
  one.note([claude('a', A), claude('gone', B, { cwd: join(dir, 'gone') })])
  one.stop()
  const next = createLastTerminals(file)
  expect(next.offer().map(o => o.title)).toEqual(['a'])
  next.drop()
  expect(createLastTerminals(file).offer()).toEqual([])
  writeFileSync(file, '{ not json')
  expect(createLastTerminals(file).offer()).toEqual([])
})
