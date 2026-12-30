// The first instruction of a session whose CLI could not take it as it started (agents.ts
// firstPromptArgs): a shell that does not hand a variable on whole, Windows, or a CLI with no
// argument for it. Claude Code gets it through the bridge once its session is there, any other CLI
// has it typed in once it waits for input. What could not go in goes back to the page, so the
// person never loses what they wrote.

import type { Reply } from '../shared/types'
import { typePrompt } from './agentDelivery'
import { typingBlock, type TypingTarget } from './agentInput'

const LOOK_MS = 500
// A CLI that never comes to the front, or a session that never registers. A menu on the screen or
// a CLI still starting is waited for as long as it takes.
export const GIVE_UP_MS = 90_000

type Held = { claude: boolean; text: string; since: number }

export function startFirstPrompts(options: {
  call: (method: string, path: string, body?: unknown) => Promise<Reply>
  terminal: (key: string) => TypingTarget | undefined
  // It could not go in: the page shows it beside the terminal to copy.
  left: (key: string, text: string) => void
  now?: () => number
}) {
  const now = options.now ?? Date.now
  const held = new Map<string, Held>()
  let timer: ReturnType<typeof setInterval> | null = null
  const drop = (key: string) => {
    held.delete(key)
    if (held.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }

  const look = () => {
    for (const [key, one] of [...held]) {
      const target = options.terminal(key)
      if (!target?.alive) {
        drop(key)
        options.left(key, one.text)
        continue
      }
      const block = one.claude ? 'gone' : typingBlock(target, now())
      if (block === null) {
        drop(key)
        typePrompt(target, one.text, setTimeout, () => options.terminal(key))
      } else if (block !== 'gone') one.since = now()
      else if (now() - one.since > GIVE_UP_MS) {
        drop(key)
        options.left(key, one.text)
      }
    }
  }

  return {
    hold: (key: string, claude: boolean, text: string) => {
      held.set(key, { claude, text, since: now() })
      timer ??= setInterval(look, LOOK_MS)
      timer.unref?.()
    },
    // The sessions as the bridge has them now: a Claude Code one that came up takes its own.
    sessions: async (sessions: readonly { id: string; terminal?: string }[], live: readonly string[]): Promise<void> => {
      for (const [key, one] of [...held]) {
        const session = one.claude ? sessions.find(s => s.terminal === key && live.includes(s.id)) : undefined
        if (!session) continue
        drop(key)
        const reply = await options.call('POST', '/outbox', { sessionId: session.id, text: one.text }).catch(() => undefined)
        if (!reply?.ok) options.left(key, one.text)
      }
    },
    look,
    waiting: () => held.size,
  }
}
