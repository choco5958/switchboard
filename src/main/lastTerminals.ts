import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CONTINUE_LAST, resumableId } from '../shared/agents'
import type { LastTerminal } from '../shared/types'

// The agents' terminals that were open when the app, or the computer, last went down, to open them
// again in one go (docs/용어.md 「모두 이어서 열기」). Kept in a file as they open and close; one that
// closes is taken out only a little later, since a shutdown ends the terminals before the app.
export const REMOVE_AFTER_MS = 20_000
const KEEP_MS = 14 * 24 * 3600_000
const MAX = 20

// An agent's terminal that runs now. `session`: its conversation's id, '' before anything was said in it.
export type OpenTerminal = { key: string; cwd: string; agent: string; title: string; session: string; working: boolean }

// A terminal's key lets answers be typed into it: the file holds only a hash of it.
export const idOf = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 16)

export function lastOf(open: readonly OpenTerminal[], at: number): LastTerminal[] {
  const out: LastTerminal[] = []
  for (const one of open) {
    const resume = one.agent === 'claude' ? (resumableId(one.session) ? one.session : '') : CONTINUE_LAST
    if (!resume) continue
    // Another CLI goes on with its latest conversation in the folder: twice would be the same one.
    if (resume === CONTINUE_LAST && out.some(o => o.agent === one.agent && o.cwd === one.cwd)) continue
    out.push({ id: idOf(one.key), cwd: one.cwd, agent: one.agent, title: one.title, resume, working: one.working, at })
  }
  return out.slice(0, MAX)
}

const sameTalk = (a: LastTerminal, b: LastTerminal) => a.id === b.id || (a.agent === b.agent && a.resume === b.resume && (a.resume !== CONTINUE_LAST || a.cwd === b.cwd))

function read(file: string, now: number): LastTerminal[] {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')) as LastTerminal[]
    const text = (value: unknown) => typeof value === 'string'
    return list.filter(o => text(o.id) && text(o.cwd) && text(o.agent) && text(o.title) && (resumableId(o.resume) || o.resume === CONTINUE_LAST) && now - o.at < KEEP_MS).slice(0, MAX)
  } catch {
    return []
  }
}

export function createLastTerminals(file: string, now: () => number = Date.now) {
  // What the last run left and nobody has opened or put away yet.
  let left = read(file, now())
  let open: LastTerminal[] = []
  let written: LastTerminal[] = left
  let timer: ReturnType<typeof setTimeout> | null = null

  const write = () => {
    if (timer) clearTimeout(timer)
    timer = null
    written = [...open, ...left].slice(0, MAX)
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(`${file}.new`, JSON.stringify(written), { mode: 0o600 })
      renameSync(`${file}.new`, file)
    } catch {
      // Only the offer at the next start is lost.
    }
  }
  const take = (ids: readonly string[]) => {
    const taken = left.filter(o => ids.includes(o.id))
    left = left.filter(o => !ids.includes(o.id))
    write()
    return taken
  }

  return {
    // The terminals open now, told on every change.
    note: (list: readonly OpenTerminal[]) => {
      const at = now()
      const next = lastOf(list, at)
      const plain = (all: LastTerminal[]) => JSON.stringify(all.map(o => ({ ...o, at: 0 })))
      const changed = plain(next) !== plain(open)
      open = next
      // One opened again some other way is no longer left.
      left = left.filter(o => !open.some(one => sameTalk(one, o)))
      const all = [...open, ...left]
      if (written.some(o => !all.some(one => sameTalk(one, o)))) timer ??= setTimeout(write, REMOVE_AFTER_MS)
      else if (changed) write()
    },
    // The person closed one: it does not come back.
    closed: (key: string) => {
      open = open.filter(o => o.id !== idOf(key))
      write()
    },
    offer: () => left.filter(o => existsSync(o.cwd)),
    take,
    drop: () => void take(left.map(o => o.id)),
    stop: () => timer && clearTimeout(timer),
  }
}
