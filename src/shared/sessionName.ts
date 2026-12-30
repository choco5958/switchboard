// What a session is called in the lists: the name the person gave it, else what its CLI calls the
// conversation, else the first instruction it got. An agent's own name ("Claude Code") says nothing
// when three of them run in one project.
import { maskSecrets } from './pageLog.ts'
import { cut } from './text.ts'

export const NAME_MAX = 80
// A first instruction shorter than this ("hi", "계속") gives way to the next longer one.
export const NAME_SHORT = 8

export type SessionNames = {
  name?: string // the person's own (renaming)
  topic?: string // the CLI's own name for the conversation (topicOfTitle)
  asked?: string // the first instruction's first line (nameOfPrompt)
}

export const sessionName = (s: SessionNames | undefined): string => s?.name || s?.topic || s?.asked || ''

const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/g

// One line of text as a name: no control characters, no secrets, at most NAME_MAX long.
export function asName(text: string): string {
  const one = maskSecrets(text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim())
  return one.length > NAME_MAX ? `${cut(one, NAME_MAX - 1).trimEnd()}…` : one
}

// Claude Code's own commands about the session, not work for it.
const SESSION_COMMANDS = /^\/(?:add-dir|agents|clear|compact|config|cost|doctor|effort|exit|fast|help|hooks|login|logout|mcp|memory|model|new|permissions|plugin|quit|reload-plugins|resume|status|statusline|theme|usage|vim)\b/

// The line of an instruction that says what it is about: the first one with a word in it, without a
// heading's, a list's or a quote's marks. '' for a shell line (!ls) and for the CLI's own commands.
export function nameOfPrompt(text: string): string {
  const said = text.trim()
  if (said.startsWith('!') || SESSION_COMMANDS.test(said)) return ''
  for (const line of said.split(/\r?\n/)) {
    const one = asName(line.replace(/^[\s>#*•-]+/, ''))
    if (/[\p{L}\p{N}]/u.test(one)) return one
  }
  return ''
}

// The name Claude Code gives a conversation, from the title it sets on its terminal: a mark of what
// it is doing, then the name ("✳ Fix the login button"). '' before it has one, and for a title some
// other program set, which has no such mark.
export function topicOfTitle(title: string): string {
  const named = /^\p{So}\s+(\S.*)$/u.exec(title.replace(CONTROL, ' ').trim())?.[1] ?? ''
  return /^claude(?: code)?$/i.test(named) ? '' : asName(named)
}
