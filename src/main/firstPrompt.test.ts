import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { GIVE_UP_MS, startFirstPrompts } from './firstPrompt'
import type { TypingTarget } from './agentInput'

const NOW = 1_000_000
const waiting = (over: Partial<TypingTarget> = {}): TypingTarget & { typed: string[] } => {
  const typed: string[] = []
  return { alive: true, shell: '/bin/zsh', foreground: 'gemini', expect: ['gemini'], lastOutput: 0, paste: false, screen: ['> '], write: data => void typed.push(data), ...over, typed }
}

function start(target: TypingTarget | undefined, answer: { ok: boolean } = { ok: true }) {
  const calls: { path: string; body: unknown }[] = []
  const left: { key: string; text: string }[] = []
  const clock = { now: NOW }
  const prompts = startFirstPrompts({
    call: async (_method, path, body) => {
      calls.push({ path, body })
      return { status: answer.ok ? 200 : 503, json: {}, ...answer }
    },
    terminal: () => target,
    left: (key, text) => void left.push({ key, text }),
    now: () => clock.now,
  })
  return { prompts, calls, left, clock }
}

describe('the first instruction a CLI could not take as it started', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  test('Claude Code gets it through the bridge once its session is there, and only once', async () => {
    const { prompts, calls, left } = start(waiting())
    prompts.hold('key1', true, '로그인 고쳐 줘')
    await prompts.sessions([{ id: 's0', terminal: 'other' }], ['s0'])
    expect(calls).toEqual([])
    // Registered, not up yet.
    await prompts.sessions([{ id: 's1', terminal: 'key1' }], [])
    expect(calls).toEqual([])
    await prompts.sessions([{ id: 's1', terminal: 'key1' }], ['s1'])
    await prompts.sessions([{ id: 's1', terminal: 'key1' }], ['s1'])
    expect(calls).toEqual([{ path: '/outbox', body: { sessionId: 's1', text: '로그인 고쳐 줘' } }])
    expect(prompts.waiting()).toBe(0)
    expect(left).toEqual([])
  })

  test('another CLI has it typed in once it waits for input', () => {
    const target = waiting()
    const { prompts, left } = start(target)
    prompts.hold('key1', false, 'fix the login')
    prompts.look()
    expect(target.typed).toEqual(['fix the login'])
    vi.runOnlyPendingTimers()
    expect(target.typed.at(-1)).toBe('\r')
    expect(prompts.waiting()).toBe(0)
    expect(left).toEqual([])
  })

  test('a menu on the screen is waited for as long as it takes', () => {
    const target = waiting({ screen: ['Do you trust this folder?', '● 1. Yes', '  2. No'] })
    const { prompts, left, clock } = start(target)
    prompts.hold('key1', false, 'fix the login')
    for (const later of [1, 3, 10]) {
      clock.now = NOW + later * GIVE_UP_MS
      prompts.look()
    }
    expect(target.typed).toEqual([])
    expect(left).toEqual([])
    expect(prompts.waiting()).toBe(1)
  })

  test('what could not go in goes back to the page', async () => {
    // The CLI never came to the front.
    const shell = start(waiting({ foreground: 'zsh' }))
    shell.prompts.hold('key1', false, 'fix the login')
    shell.prompts.look()
    expect(shell.left).toEqual([])
    shell.clock.now = NOW + GIVE_UP_MS + 1
    shell.prompts.look()
    expect(shell.left).toEqual([{ key: 'key1', text: 'fix the login' }])

    // Its terminal was closed.
    const closed = start(undefined)
    closed.prompts.hold('key2', true, '로그인 고쳐 줘')
    closed.prompts.look()
    expect(closed.left).toEqual([{ key: 'key2', text: '로그인 고쳐 줘' }])

    // The bridge refused it.
    const refused = start(waiting(), { ok: false })
    refused.prompts.hold('key3', true, '로그인 고쳐 줘')
    await refused.prompts.sessions([{ id: 's1', terminal: 'key3' }], ['s1'])
    expect(refused.left).toEqual([{ key: 'key3', text: '로그인 고쳐 줘' }])
  })
})
