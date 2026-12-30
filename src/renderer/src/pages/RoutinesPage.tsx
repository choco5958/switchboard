import { useEffect, useRef, useState } from 'react'
import type { Routine, RoutineRun, RoutineSchedule } from '../../../shared/types'
import type { ProjectInfo } from '../../../shared/projects'
import { listed, t, type Key } from '../../../shared/i18n'
import { useToast } from '../parts'
import { clock } from '../model'
import { MIN_INTERVAL_MINUTES, ROUTINE_FAIL_LIMIT } from '../../../../bridge/schedule.ts'
import { agentLabel, routineAgents, type CustomAgent } from '../../../shared/agents'
import { Icon } from '../Icons'
import { Button, Dialog, EmptyState, Field, IconButton, Input, Menu, MenuItem, MenuSeparator, More, Page, Picker, Segmented, Switch, TextArea, cx } from '../ui'

// Work given to a session at a set time (bridge/schedule.ts). Each goes to a connected session of
// its project; with none, the app opens one there.

type Draft = { id: number; name: string; project: string; cwd: string; agent: string; prompt: string; kind: RoutineSchedule['kind']; time: string; every: string; at: string; runMissed: boolean }

const EMPTY: Draft = { id: 0, name: '', project: '', cwd: '', agent: 'claude', prompt: '', kind: 'daily', time: '09:00', every: '60', at: '', runMissed: false }

const STATUS_KEYS: Record<RoutineRun['status'], Key> = {
  waiting: 'routines.status.waiting',
  sent: 'routines.status.sent',
  done: 'routines.status.done',
  quiet: 'routines.status.quiet',
  failed: 'routines.status.failed',
  skipped: 'routines.status.skipped',
  missed: 'routines.status.missed',
}

function parse(routine: Routine): RoutineSchedule | null {
  try {
    return JSON.parse(routine.schedule) as RoutineSchedule
  } catch {
    return null
  }
}

export function scheduleLabel(schedule: RoutineSchedule | null): string {
  if (!schedule) return '-'
  if (schedule.kind === 'daily') return t('routines.daily', { time: schedule.time })
  if (schedule.kind === 'weekdays') return t('routines.weekdays', { time: schedule.time })
  if (schedule.kind === 'interval') return t('routines.interval', { n: schedule.every })
  return t('routines.once', { at: schedule.at.replace('T', ' ') })
}

// Why a draft cannot be saved yet, the first missing piece; null when it can. The save button
// stays off until then, and this line says what to fill in, rather than a silent grey button.
// The bridge checks the same things (bridge/schedule.ts parseSchedule, POST /routines).
export function whyNotSave(draft: Pick<Draft, 'name' | 'project' | 'prompt' | 'kind' | 'time' | 'every' | 'at'>, now = Date.now()): string | null {
  if (!draft.name.trim()) return t('routines.needName')
  if (!draft.project) return t('routines.needProject')
  if (!draft.prompt.trim()) return t('routines.needPrompt')
  if ((draft.kind === 'daily' || draft.kind === 'weekdays') && !/^\d{1,2}:\d{2}$/.test(draft.time)) return t('routines.needTime')
  if (draft.kind === 'interval' && !(Math.floor(Number(draft.every)) >= MIN_INTERVAL_MINUTES)) return t('routines.needInterval', { n: MIN_INTERVAL_MINUTES })
  if (draft.kind === 'once') {
    if (!draft.at) return t('routines.needAt')
    if (new Date(draft.at).getTime() <= now) return t('routines.pastAt')
  }
  return null
}

// A once whose time is not ahead any more: the bridge keeps it off (POST /routines).
export function onceOver(schedule: RoutineSchedule | null, now = Date.now()): boolean {
  return schedule?.kind === 'once' && !(new Date(schedule.at).getTime() > now)
}

// Why no routine can be added now: no background server to keep it, or no project folder to run in.
export function whyNotAdd(connected: boolean, folders: number): string | null {
  if (!connected) return t('routines.offline')
  if (folders === 0) return t('routines.noFolders')
  return null
}

function draftOf(routine: Routine): Draft {
  const s = parse(routine)
  return {
    id: routine.id,
    name: routine.name,
    project: routine.project,
    cwd: routine.cwd,
    agent: routine.agent || 'claude',
    prompt: routine.prompt,
    kind: s?.kind ?? 'daily',
    time: s && 'time' in s ? s.time : '09:00',
    every: s?.kind === 'interval' ? String(s.every) : '60',
    at: s?.kind === 'once' ? s.at : '',
    runMissed: routine.missed === 'run-once',
  }
}

// Something to schedule, for someone who has not done it before: a press fills the form in.
const EXAMPLES: { name: Key; prompt: Key; kind: Draft['kind']; every?: string }[] = [
  { name: 'routines.example1', prompt: 'routines.example1Prompt', kind: 'weekdays' },
  { name: 'routines.example2', prompt: 'routines.example2Prompt', kind: 'interval', every: '60' },
]

export function RoutinesPage({ routines = [], runs = [], projects, customs, connected }: { routines?: Routine[]; runs?: RoutineRun[]; projects: ProjectInfo[]; customs: CustomAgent[]; connected: boolean }) {
  // Which agent CLIs are installed, for the agent a routine goes to.
  const [found, setFound] = useState<Record<string, unknown> | null>(null)
  useEffect(() => {
    void window.ide.detectAgents?.().then(detected => setFound(detected.found))
  }, [])
  const toast = useToast()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<Routine | null>(null)
  const keep = useRef<HTMLButtonElement>(null)
  // Projects taken off the sidebar list still run routines, so they stay pickable here.
  const folders = projects.filter(p => p.cwd)
  // Routines live in the background server; without it nothing here can be saved or run.
  const blocked = whyNotAdd(connected, folders.length)

  const call = async (path: string, body?: unknown) => {
    const reply = await window.ide.bridge('POST', path, body)
    if (!reply.ok) toast(t('common.saveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    return reply.ok
  }
  const save = async (made: Draft) => {
    const schedule = made.kind === 'interval' ? { kind: 'interval', every: Number(made.every) } : made.kind === 'once' ? { kind: 'once', at: made.at } : { kind: made.kind, time: made.time }
    const ok = await call('/routines', {
      id: made.id || undefined,
      name: made.name,
      prompt: made.prompt,
      project: made.project,
      agent: made.agent,
      // A routine whose project no longer has a known folder keeps its own.
      cwd: folders.find(p => p.name === made.project)?.cwd ?? made.cwd,
      schedule,
      missed: made.runMissed ? 'run-once' : 'skip',
    })
    if (ok) setDraft(null)
  }
  const add = (over: Partial<Draft> = {}) => setDraft({ ...EMPTY, project: folders[0]?.name ?? '', ...over })

  return (
    <Page
      title={t('rail.routines')}
      lead={
        <>
          {t('routines.hint')}
          <More>{t('routines.hintMore')}</More>
        </>
      }
      actions={
        <Button variant="primary" disabled={blocked !== null} aria-describedby={blocked ? 'routines-blocked' : undefined} onClick={() => add()}>
          <Icon name="plus" size="sm" />
          {t('routines.add')}
        </Button>
      }
    >
      {blocked && (
        <p id="routines-blocked" className="quiet">
          {blocked}
        </p>
      )}
      {routines.length === 0 && (
        <>
          <EmptyState>{t('routines.empty')}</EmptyState>
          {!blocked && (
            <ul className="start-examples" aria-label={t('start.examples')}>
              {EXAMPLES.map(one => (
                <li key={one.name}>
                  <button type="button" className="start-example" onClick={() => add({ name: t(one.name), prompt: t(one.prompt), kind: one.kind, every: one.every ?? EMPTY.every })}>
                    {t(one.name)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {routines.length > 0 && (
        <ul className="lines">
          {routines.map(r => (
            <RoutineLine
              key={r.id}
              routine={r}
              last={[...runs].reverse().find(run => run.routine_id === r.id)}
              customs={customs}
              connected={connected}
              onToggle={() => void call('/routines', { ...r, schedule: parse(r), enabled: r.enabled !== 1 })}
              onRun={() => void call(`/routines/${r.id}/run`).then(ok => ok && toast(t('routines.started', { name: r.name })))}
              onEdit={() => setDraft(draftOf(r))}
              onDelete={() => setDeleting(r)}
            />
          ))}
        </ul>
      )}
      {draft && <RoutineForm draft={draft} folders={folders} agents={routineAgents(found, customs, draft.agent)} connected={connected} onSave={made => void save(made)} onClose={() => setDraft(null)} />}
      {deleting && (
        <Dialog label={t('routines.deleteAsk')} onClose={() => setDeleting(null)} initial={keep} className="ask-dialog">
          <h2>{t('routines.deleteAsk')}</h2>
          <p>
            <b>{deleting.name}</b>
          </p>
          <div className="dialog-actions">
            <Button ref={keep} onClick={() => setDeleting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void call(`/routines/${deleting.id}/delete`)
                setDeleting(null)
              }}
            >
              {t('routines.delete')}
            </Button>
          </div>
        </Dialog>
      )}
    </Page>
  )
}

function RoutineLine({
  routine: r,
  last,
  customs,
  connected,
  onToggle,
  onRun,
  onEdit,
  onDelete,
}: {
  routine: Routine
  last?: RoutineRun
  customs: CustomAgent[]
  connected: boolean
  onToggle: () => void
  onRun: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const [menu, setMenu] = useState(false)
  const more = useRef<HTMLSpanElement>(null)
  const schedule = parse(r)
  // A once whose time has passed has no run left to switch on: it needs a new time first.
  const over = !r.enabled && onceOver(schedule)
  const about = listed([scheduleLabel(schedule), r.project, agentLabel(r.agent || 'claude', customs), r.enabled && r.next_at ? t('routines.next', { at: clock(r.next_at) }) : ''])
  return (
    <li className={cx('line', !r.enabled && 'off')}>
      <button type="button" className="line-main" title={t('routines.edit')} onClick={onEdit}>
        <span className="line-text">
          <span className="line-title">{r.name}</span>
          <span className="line-about">{about}</span>
          {r.failed_off === 1 && !r.enabled && <span className="line-note strong">{t('routines.failedOff', { n: ROUTINE_FAIL_LIMIT })}</span>}
          {last && (
            <span className="line-note" title={last.result || last.failure}>
              {t('routines.last', { at: clock(last.scheduled_for), status: t(STATUS_KEYS[last.status]) })}
              {(last.failure || last.result) && `: ${(last.failure || last.result).split('\n')[0]}`}
            </span>
          )}
        </span>
      </button>
      <Switch checked={r.enabled === 1} disabled={over || !connected} label={t(over ? 'routines.pastAt' : 'routines.enabled')} onChange={onToggle} />
      <span ref={more}>
        <IconButton icon="more" size="sm" label={t('routines.menu')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(on => !on)} />
        {menu && (
          <Menu label={r.name} within={more} end onClose={() => setMenu(false)}>
            <MenuItem disabled={!connected} onSelect={onRun}>
              {t('routines.runNow')}
            </MenuItem>
            <MenuItem onSelect={onEdit}>{t('routines.edit')}</MenuItem>
            <MenuSeparator />
            <MenuItem disabled={!connected} onSelect={onDelete}>
              {t('routines.delete')}
            </MenuItem>
          </Menu>
        )}
      </span>
    </li>
  )
}

const KINDS: { kind: Draft['kind']; label: Key }[] = [
  { kind: 'daily', label: 'routines.kind.daily' },
  { kind: 'weekdays', label: 'routines.kind.weekdays' },
  { kind: 'interval', label: 'routines.kind.interval' },
  { kind: 'once', label: 'routines.kind.once' },
]

function RoutineForm({
  draft: given,
  folders,
  agents,
  connected,
  onSave,
  onClose,
}: {
  draft: Draft
  folders: ProjectInfo[]
  agents: { id: string; label: string }[]
  connected: boolean
  onSave: (draft: Draft) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(given)
  const name = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }))
  const blocked = connected ? whyNotSave(draft) : t('routines.offline')
  const title = t(draft.id ? 'routines.editTitle' : 'routines.newTitle')
  return (
    <Dialog label={title} onClose={onClose} initial={name}>
      <form
        onSubmit={event => {
          event.preventDefault()
          if (!blocked) onSave(draft)
        }}
      >
        <h2>{title}</h2>
        <Field label={t('routines.promptLabel')}>
          <TextArea rows={4} placeholder={t('routines.prompt')} value={draft.prompt} onChange={e => set({ prompt: e.target.value })} />
        </Field>
        <Field label={t('routines.nameLabel')}>
          <Input ref={name} placeholder={t('routines.name')} value={draft.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <div className="form-row">
          <Picker label={t('start.folder')} icon="folder" value={draft.project} placeholder={t('routines.pickProject')}>
            {folders.map(p => (
              <MenuItem key={p.name} checked={p.name === draft.project} onSelect={() => set({ project: p.name })}>
                {p.name}
              </MenuItem>
            ))}
          </Picker>
          <Picker label={t('routines.agent')} value={agents.find(a => a.id === draft.agent)?.label ?? draft.agent}>
            {agents.map(a => (
              <MenuItem key={a.id} checked={a.id === draft.agent} onSelect={() => set({ agent: a.id })}>
                {a.label}
              </MenuItem>
            ))}
          </Picker>
        </div>
        <fieldset className="field">
          <legend>{t('routines.when')}</legend>
          <div className="form-row">
            <Segmented label={t('routines.when')} items={KINDS.map(k => ({ key: k.kind, label: t(k.label) }))} value={draft.kind} onChange={kind => set({ kind })} />
            {(draft.kind === 'daily' || draft.kind === 'weekdays') && <Input compact type="time" aria-label={t('routines.when')} value={draft.time} onChange={e => set({ time: e.target.value })} />}
            {draft.kind === 'interval' && (
              <label className="form-row">
                <Input compact type="number" min={MIN_INTERVAL_MINUTES} value={draft.every} onChange={e => set({ every: e.target.value })} /> {t('routines.minutes')}
              </label>
            )}
            {draft.kind === 'once' && <Input compact type="datetime-local" aria-label={t('routines.when')} value={draft.at} onChange={e => set({ at: e.target.value })} />}
          </div>
        </fieldset>
        <label className="check-row" title={t('routines.runMissedTitle')}>
          <input type="checkbox" checked={draft.runMissed} onChange={e => set({ runMissed: e.target.checked })} />
          {t('routines.runMissed')}
        </label>
        <div className="dialog-actions">
          {blocked && (
            <span id="routine-why" className="quiet dialog-why">
              {blocked}
            </span>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={blocked !== null} aria-describedby={blocked ? 'routine-why' : undefined}>
            {t('routines.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
