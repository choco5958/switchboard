// What a phone asked of this computer's terminals (bridge/remote.ts): start a session, show a
// terminal's screen, stop its turn, type into it. The bridge has checked the phone; here each ask
// is held to what the app itself offers: a folder of the project list, an installed agent, a
// terminal of the dock. Asks are taken only from a bridge that proved the app's key.

import { randomBytes } from 'node:crypto'
import type { BridgeReply } from './bridgeClient'
import type { BridgeState, TermInfo } from '../shared/types'
import { hiddenProjects, HIDDEN_KEY, projectsOf, REMOVED_KEY, removedProjects, savedProjects, stillRemoved } from '../shared/projects'
import { PASTE_END, PASTE_START } from './agentInput'
import { t } from '../shared/i18n'

export type RemoteTerm = TermInfo & {
  key: string
  seq: number
  paste: boolean
  lines: () => string[]
  cursor: () => { x: number; y: number }
  write: (data: string) => void
}

export type RemoteDeps = {
  call: (method: string, path: string, body?: unknown) => Promise<BridgeReply>
  terminals: () => RemoteTerm[]
  agents: (settings: Record<string, unknown>) => Promise<{ id: string; label: string }[]>
  start: (cwd: string, agent: string, text: string) => Promise<TermInfo | { error: string }>
  opened: (info: TermInfo) => void
  // How long a screen ask waits for something new, and between two looks; shorter in tests.
  waitMs?: number
  lookMs?: number
}

// The keys a phone has no key for, as a terminal sends them.
export const KEYS: Record<string, string> = {
  enter: '\r', esc: '\x1b', tab: '\t', shiftTab: '\x1b[Z', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', backspace: '\x7f', ctrlC: '\x03', space: ' ',
}
const TEXT_MAX = 4000
const ENTER_AFTER_MS = 120

// Typed words as one line, or as a paste where the program takes one: a line break in them would
// otherwise send what is written so far. No other control character goes in.
export function typedText(text: string, paste: boolean): string {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ')
  if (!clean.includes('\n')) return clean
  return paste ? `${PASTE_START}${clean}${PASTE_END}` : clean.replace(/\n+/g, ' ')
}

type Reply = { status: number; json: unknown }
const no = (error: string, status = 400): Reply => ({ status, json: { error } })

export function createRemote(deps: RemoteDeps) {
  // The dock's ids start over with each run of the app: with this in front, one a phone kept from
  // an earlier run names no terminal, instead of another one.
  const run = randomBytes(6).toString('hex')
  const idOf = (term: { id: string }) => `${run}.${term.id}`
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  const find = (body: Record<string, unknown>) =>
    deps.terminals().find(one => (typeof body.id === 'string' ? idOf(one) === body.id : typeof body.terminal === 'string' && body.terminal !== '' && one.key === body.terminal))

  const offered = async () => {
    const reply = await deps.call('GET', '/state')
    if (!reply.proven) return null
    const state = reply.json as unknown as BridgeState
    const away = new Set([...hiddenProjects(state.settings?.[HIDDEN_KEY]), ...stillRemoved(state, removedProjects(state.settings?.[REMOVED_KEY]))])
    const folders = projectsOf(state, savedProjects(state.settings?.projects))
      .filter(p => p.cwd && !away.has(p.name))
      .sort((a, b) => b.active - a.active)
      .map(p => ({ name: p.name, cwd: p.cwd }))
    return { folders, agents: await deps.agents(state.settings ?? {}) }
  }

  const screen = async (body: Record<string, unknown>): Promise<Reply> => {
    const first = find(body)
    if (!first) return no(t('remote.noTerminal'), 404)
    // Nothing new since what the phone has: wait for it a while instead of being asked again and again.
    const until = Date.now() + (deps.waitMs ?? 8000)
    let term: RemoteTerm | undefined = first
    while (term && term.alive && term.seq === body.seq && Date.now() < until) {
      await pause(deps.lookMs ?? 150)
      term = find({ id: idOf(first) })
    }
    if (!term) return no(t('remote.noTerminal'), 404)
    // The output is drawn a moment after it came.
    await pause(20)
    return { status: 200, json: { id: idOf(term), title: term.title, project: term.project, alive: term.alive, seq: term.seq, lines: term.lines(), cursor: term.cursor() } }
  }

  const handle = async (kind: string, body: Record<string, unknown>): Promise<Reply> => {
    if (kind === 'offer') {
      const offer = await offered()
      return offer ? { status: 200, json: offer } : no(t('remote.noTerminal'))
    }
    if (kind === 'start') {
      const offer = await offered()
      const cwd = String(body.cwd ?? '')
      const agent = String(body.agent ?? '')
      if (!offer?.folders.some(f => f.cwd === cwd)) return no(t('term.noFolder', { path: cwd }))
      if (!offer.agents.some(a => a.id === agent)) return no(t('agents.unknown', { id: agent }))
      const started = await deps.start(cwd, agent, String(body.text ?? '').slice(0, TEXT_MAX))
      if ('error' in started) return no(started.error)
      deps.opened(started)
      return { status: 200, json: { id: idOf(started), title: started.title } }
    }
    if (kind === 'terminals') return { status: 200, json: { terminals: deps.terminals().map(one => ({ id: idOf(one), title: one.title, project: one.project, alive: one.alive })) } }
    if (kind === 'screen') return screen(body)
    if (kind === 'stop' || kind === 'type') {
      const term = find(body)
      if (!term?.alive) return no(t('remote.noTerminal'), 404)
      if (kind === 'stop') {
        // What stops a turn in every agent's terminal; in a plain shell it does nothing to stop.
        term.write(KEYS.esc!)
        return { status: 200, json: { ok: true } }
      }
      const key = typeof body.key === 'string' && Object.hasOwn(KEYS, body.key) ? KEYS[body.key] : undefined
      if (key) term.write(key)
      else if (typeof body.text === 'string' && body.text) {
        term.write(typedText(body.text.slice(0, TEXT_MAX), term.paste))
        if (body.enter === true) {
          // Apart from the words, or a program reads both as one paste and sends nothing.
          await pause(ENTER_AFTER_MS)
          find({ id: idOf(term) })?.write(KEYS.enter!)
        }
      } else return no('nothing to type')
      return { status: 200, json: { ok: true } }
    }
    return no(`unknown: ${kind}`)
  }

  return {
    // The bridge says that a phone asked something: take it, do it, answer.
    onAsk: async (): Promise<void> => {
      const reply = await deps.call('GET', '/remote/asks')
      if (!reply.ok || !reply.proven || !Array.isArray(reply.json.asks)) return
      await Promise.all(
        (reply.json.asks as { id: string; kind: string; body: Record<string, unknown> }[]).map(async ask => {
          const done = await handle(ask.kind, ask.body ?? {}).catch(error => no(error instanceof Error ? error.message : String(error), 500))
          await deps.call('POST', `/remote/asks/${ask.id}`, done)
        }),
      )
    },
    handle,
  }
}
