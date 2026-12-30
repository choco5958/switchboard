import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import type { Approval, BridgeState, Session, Task, TermInfo } from '../../shared/types'
import { sessionName } from '../../shared/sessionName'
import { approvalQuestion, eventKindLabel, eventKindSlug, listed, t } from '../../shared/i18n'
import { ago, clock, eventText, taskOfEvent } from './model'
import type { AgentTag } from '../../shared/agents'
import { composing } from './ime'
import { Button, EmptyState, IconButton, Input } from './ui'

// Enter or Space on a focused row or box that is not a button runs what a click runs.
// Keys pressed on a control inside it (a close button) are left to that control.
export function onPress(run: () => void): (event: React.KeyboardEvent) => void {
  return event => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    run()
  }
}

// What happened, one line each: when, what kind of thing and what about it. With `tasks`, a list of
// many sessions' lines, each says the task it was for (or the project) and the agent too.
export function LogLines({
  events,
  tasks,
  empty,
  agents = {},
}: {
  events: BridgeState['events']
  tasks?: Task[]
  empty?: string
  agents?: Record<string, AgentTag> // session id to its agent badge
}) {
  if (events.length === 0 && empty) return <EmptyState>{empty}</EmptyState>
  return (
    <ul className="log-lines">
      {events.map(e => {
        const about = tasks ? listed([taskOfEvent(tasks, e)?.title || e.task_title || e.project, agents[e.session_id]?.label]) : ''
        return (
          <li key={e.id} className="log-line" data-kind={eventKindSlug(e.kind)}>
            <span className="log-time">{clock(e.ts)}</span>
            <span className="log-kind">{eventKindLabel(e.kind)}</span>
            <span className="log-text">
              {eventText(e.text)}
              {about && <span className="log-about">{about}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

// Short notices after an action ("진행 보고를 요청했습니다", or the error). App keeps the
// list and renders <Toast>; any component under it calls useToast() to add one.
export type ToastKind = 'good' | 'bad' | 'info'
// action: one button on the notice, such as Undo; pressing it runs it and closes the notice.
export type ToastAction = { label: string; run: () => void }
export type ToastItem = { id: number; text: string; kind: ToastKind; action?: ToastAction }
// life: how long it stays, when its action only works for a set time (the decision card's Undo).
export type ShowToast = (text: string, kind?: ToastKind, action?: ToastAction, life?: number) => void

const ToastContext = createContext<ShowToast>(() => {})
export const ToastProvider = ToastContext.Provider

export function useToast(): ShowToast {
  return useContext(ToastContext)
}

// The list behind <Toast>: show() adds a notice that leaves by itself after a few seconds.
export function useToastList(ms = 4000): { toasts: ToastItem[]; show: ShowToast; dismiss: (id: number) => void } {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const next = useRef(1)
  const dismiss = useCallback((id: number) => setToasts(list => list.filter(t => t.id !== id)), [])
  const show = useCallback<ShowToast>(
    (text, kind = 'good', action, life) => {
      const id = next.current++
      setToasts(list => [...list.slice(-3), { id, text, kind, action }])
      // A notice with an action stays longer, so there is time to reach its button.
      setTimeout(() => dismiss(id), life ?? (kind === 'bad' || action ? ms * 2 : ms))
    },
    [dismiss, ms],
  )
  return { toasts, show, dismiss }
}

export function Toast({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(item => (
        <div key={item.id} className={`toast toast-${item.kind}`}>
          <span>{item.text}</span>
          {item.action && (
            <Button
              variant="link"
              size="sm"
              className="toast-action"
              onClick={() => {
                onDismiss(item.id)
                item.action?.run()
              }}
            >
              {item.action.label}
            </Button>
          )}
          <IconButton icon="close" size="sm" label={t('common.close')} onClick={() => onDismiss(item.id)} />
        </div>
      ))}
    </div>
  )
}

// A permission ask that came while the person was away (mod tool.check). Allow and deny answer
// it here; 'in the terminal' hands it back to the CLI's own dialog. A deny may say why: the
// session reads it as the reason and looks for another way.
export function ApprovalItem({
  a,
  from,
  onAnswer,
  onOpenSession,
}: {
  a: Approval
  from?: ReactNode // which session asks; left out where the screen says so already
  onAnswer: (decision: 'allow' | 'deny' | 'terminal', note?: string) => void
  onOpenSession?: () => void
}) {
  const [note, setNote] = useState('')
  const [noting, setNoting] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const question = approvalQuestion(a.tool)
  const deny = () => onAnswer('deny', note.trim() || undefined)
  return (
    <article className="ask" aria-label={`${question} ${a.summary}`}>
      <header className="ask-head">
        <span className="state-dot" data-state="approval" aria-hidden="true" />
        <b className="ask-kind">{t('row.approval')}</b>
        {from && <span className="ask-from">{from}</span>}
        <span className="ask-age quiet" title={clock(a.created_at)}>
          {ago(a.created_at)}
        </span>
        <span className="spacer" />
        {onOpenSession && (
          <Button variant="ghost" size="sm" onClick={onOpenSession}>
            {t('home.openSession')}
          </Button>
        )}
      </header>
      <h2 className="ask-title">{question}</h2>
      <pre className="ask-command" title={a.cwd ? t('approval.cwd', { cwd: a.cwd }) : undefined}>
        {a.summary}
      </pre>
      {a.reason && <p className="ask-note">{a.reason}</p>}
      {noting && (
        <Input
          ref={field}
          className="ask-reason"
          value={note}
          maxLength={2000}
          autoFocus
          placeholder={t('approval.notePlaceholder')}
          aria-label={t('approval.notePlaceholder')}
          onChange={e => setNote(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !composing(e)) {
              e.preventDefault()
              deny()
            }
          }}
        />
      )}
      <div className="ask-actions">
        <Button variant="primary" onClick={() => onAnswer('allow')}>
          {t('approval.allow')}
        </Button>
        <Button onClick={deny}>{t(noting ? 'approval.denyWith' : 'approval.deny')}</Button>
        {!noting && (
          <Button variant="ghost" onClick={() => setNoting(true)}>
            {t('approval.denyWhy')}
          </Button>
        )}
        <span className="spacer" />
        <Button variant="ghost" title={t('approval.terminalTitle')} onClick={() => onAnswer('terminal')}>
          {t('approval.terminal')}
        </Button>
      </div>
    </article>
  )
}

// Whether an agent may work in this folder: every CLI asks it on its terminal the first time it opens
// in one. Answered here with a button (src/main/trustAnswer.ts); not trusting it closes the session.
export function TrustAsk({ term, from, onOpenSession, onClose }: { term: TermInfo; from?: ReactNode; onOpenSession?: () => void; onClose?: () => void }) {
  const toast = useToast()
  const [sent, setSent] = useState(false)
  const trust = async () => {
    setSent(true)
    if (await window.ide.termTrust(term.id)) return
    setSent(false)
    toast(t('trust.byHand'), 'bad')
    onOpenSession?.()
  }
  return (
    <article className="ask" aria-label={t('trust.title')}>
      <header className="ask-head">
        <span className="state-dot" data-state="asking" aria-hidden="true" />
        <b className="ask-kind">{t('row.question')}</b>
        {from && <span className="ask-from">{from}</span>}
        <span className="spacer" />
        {onOpenSession && (
          <Button variant="ghost" size="sm" onClick={onOpenSession}>
            {t('home.openSession')}
          </Button>
        )}
      </header>
      <h2 className="ask-title">{t('trust.title')}</h2>
      <pre className="ask-command">{term.cwd}</pre>
      <p className="ask-note">{t('trust.what')}</p>
      <div className="ask-actions">
        <Button variant="primary" disabled={sent} onClick={() => void trust()}>
          {t('trust.yes')}
        </Button>
        {onClose && <Button onClick={onClose}>{t('trust.no')}</Button>}
      </div>
    </article>
  )
}

// Opens a terminal that goes on with a session whose terminal is gone (Dock.tsx);
// detail: { cwd, session, agent?, title? }.
export const RESUME_SESSION = 'switchboard:resume-session'
export const resumeSession = (detail: { cwd: string; session: string; agent?: string; title?: string }) =>
  window.dispatchEvent(new CustomEvent(RESUME_SESSION, { detail }))

// For a gone Claude Code session (model.ts resumable): opens it again with `claude --resume`
// in its folder, so the work goes on and the answers kept for it go in.
export function ResumeButton({ session, primary }: { session: Session; primary?: boolean }) {
  return (
    <Button
      size="sm"
      variant={primary ? 'primary' : 'default'}
      title={t('session.resumeTitle')}
      onClick={() => resumeSession({ cwd: session.cwd, session: session.id, title: sessionName(session) })}
    >
      {t('session.resume')}
    </Button>
  )
}
