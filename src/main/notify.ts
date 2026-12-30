import { sessionName } from '../shared/sessionName'
import type { BridgeState, Question, Routine, RoutineRun } from '../shared/types'

export type PendingScan = {
  // Ids to remember for the next comparison.
  ids: Set<number>
  // Pending questions not seen before; empty on the baseline pass.
  fresh: Question[]
  count: number
}

// The first state after launch is only a baseline: pending questions that were
// already waiting must not fire a burst of notifications at startup.
export function scanPending(questions: Question[], previous: Set<number> | null): PendingScan {
  const pending = questions.filter(q => q.status === 'pending')
  const ids = new Set(pending.map(q => q.id))
  const fresh = previous === null ? [] : pending.filter(q => !previous.has(q.id))
  return { ids, fresh, count: pending.length }
}

export function firstLine(text: string, max = 80): string {
  const line = (text.split('\n').find(l => l.trim() !== '') ?? '').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// What a notice calls a session: its name, else its project's.
export function noticeName(state: Pick<BridgeState, 'sessions'>, sessionId: string): string {
  const session = state.sessions.find(s => s.id === sessionId)
  return sessionName(session) || session?.project || 'Switchboard'
}

export function badgeText(count: number): string {
  return count > 0 ? String(count) : ''
}

// Several at once collapse into one notification so a batch does not flood the screen.
export type NotifyPlan = { sessionId: string; body: string; questionId: number } | { many: number }

export function planNotification(fresh: Question[]): NotifyPlan | null {
  const q = fresh[0]
  if (!q) return null
  if (fresh.length > 1) return { many: fresh.length }
  return { sessionId: q.session_id, body: firstLine(q.question), questionId: q.id }
}

// A notification shown for questions, permission asks or a finished session ('q<id>', 'a<id>',
// finishedKey). Once none of them holds any more (answered in the app, on the phone, in Telegram or
// in the terminal; the session works again), it is closed: left in the notification center it would
// open something that is already over.
export type Shown = { keys: string[]; close: () => void }

// The notifications still worth showing; the others are closed on the way.
export function retireShown(shown: readonly Shown[], waiting: ReadonlySet<string>): Shown[] {
  return shown.filter(notice => {
    if (notice.keys.some(key => waiting.has(key))) return true
    notice.close()
    return false
  })
}

// Sessions that finished since the last pass (bridge/server.ts finish): each ending once. The first
// pass after launch is only a baseline.
export const finishedKey = (sessionId: string, at: number): string => `s${sessionId}:${at}`
export function scanFinished(finished: BridgeState['finished'], previous: Set<string> | null): { ids: Set<string>; fresh: { sessionId: string; at: number; said: string; stopped?: boolean }[] } {
  const all = Object.entries(finished ?? {}).map(([sessionId, end]) => ({ sessionId, ...end }))
  return {
    ids: new Set(all.map(end => finishedKey(end.sessionId, end.at))),
    fresh: previous === null ? [] : all.filter(end => !previous.has(finishedKey(end.sessionId, end.at))),
  }
}

// Sessions that stalled since the last pass (src/shared/stall.ts). Once per stall: a session
// leaves the set when it moves again, so a later stall notifies again.
export function scanStalled(stalled: readonly string[], previous: Set<string>): { ids: Set<string>; fresh: string[] } {
  return { ids: new Set(stalled), fresh: stalled.filter(id => !previous.has(id)) }
}

// Sessions whose usage limit lifted since the last pass (src/shared/limit.ts), once each.
export function scanReleased(limited: readonly string[], previous: Set<string>): { ids: Set<string>; released: string[] } {
  const ids = new Set(limited)
  return { ids, released: [...previous].filter(id => !ids.has(id)) }
}

// Runs that ended since the last pass and have something to say: done with an answer, or
// failed. The first pass after launch is only a baseline.
export function scanRuns(runs: readonly RoutineRun[], previous: Set<number> | null): { ids: Set<number>; fresh: RoutineRun[] } {
  const ended = runs.filter(run => run.status === 'done' || run.status === 'failed')
  const ids = new Set(ended.map(run => run.id))
  return { ids, fresh: previous === null ? [] : ended.filter(run => !previous.has(run.id)) }
}

// The failed run that made its routine switch itself off: the newest run of a routine that is
// off for its failures. Older failed runs of it tell only their own failure.
export function switchedOff(run: RoutineRun, routines: readonly Routine[], runs: readonly RoutineRun[]): boolean {
  if (run.status !== 'failed') return false
  if (routines.find(r => r.id === run.routine_id)?.failed_off !== 1) return false
  return runs.filter(other => other.routine_id === run.routine_id).at(-1)?.id === run.id
}
