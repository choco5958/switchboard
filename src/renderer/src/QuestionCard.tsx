import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Question, Session } from '../../shared/types'
import { renderMarkdown } from './markdown'
import { ago, clock, keyAction, optionKeys, optionsOf, type Reach } from './model'
import { ResumeButton, useToast } from './parts'
import { draftOf, isWaiting, subscribe, takeBack } from './outbox'
import { sendAnswer } from './answer'
import { t } from '../../shared/i18n'
import { composing } from './ime'
import { Icon } from './Icons'
import { Badge, Button, IconButton, Menu, MenuItem, MenuSeparator, MenuTitle, Notice, TextArea, cx } from './ui'

const HOLD_AGAIN_MS = 2000

// Settings: the single-letter keys (a, b, 1, 2, Enter, H, M) answer from anywhere in the window,
// not only while the decision card holds focus.
export const DECISION_KEYS_KEY = 'decisionKeysAnywhere'

// The answers offered, each a button that answers with it. The recommended one says so and why.
export function AskOptions({ q, picked = '', sending = false, disabled = false, onPick }: { q: Question; picked?: string; sending?: boolean; disabled?: boolean; onPick: (key: string) => void }) {
  const options = optionsOf(q)
  const keys = optionKeys(options)
  if (options.length === 0) return null
  return (
    <ul className="ask-options">
      {options.map(o => {
        const recommended = o.key === q.recommend
        return (
          <li key={o.key}>
            <button
              type="button"
              className={cx('ask-option', recommended && 'recommended', picked === o.key && 'picked')}
              aria-keyshortcuts={(keys.get(o.key) ?? []).join(' ') || undefined}
              disabled={sending || disabled}
              onClick={() => onPick(o.key)}
            >
              <kbd>{keys.get(o.key)?.[0] ?? o.key}</kbd>
              <span className="ask-text">
                <span>{o.label}</span>
                {recommended && q.reason && <span className="ask-why">{q.reason}</span>}
              </span>
              {recommended && (
                <Badge tone="accent" fill="soft">
                  {t('question.recommended')}
                </Badge>
              )}
              {picked === o.key && (sending ? <Icon name="check" size="sm" /> : <kbd>Enter</kbd>)}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// A decision question and its answer, the same on home, under a session's terminal and on its own:
// a press on an option answers with it, and the answer waits a few seconds for Undo (answer.ts).
// A note goes with the option pressed after it, or on its own. By the keyboard an option is picked
// first and Enter sends it, as a stray letter must not answer.
export function QuestionCard({
  q,
  from,
  place = 'page',
  reach = 'unknown',
  resume,
  peers = [],
  onDone,
  onReopen,
  onOpenTask,
  onOpenSession,
  keysAnywhere = false,
}: {
  q: Question
  from?: ReactNode // which session asks; left out where the screen says so already
  place?: 'home' | 'session' | 'page'
  reach?: Reach // whether the session can take the answer now
  resume?: Session // the gone session, when the app can open it again (model.ts resumable)
  peers?: { id: string; name: string; label: string }[] // connected sessions other than the asker, to hand the question to
  onDone?: () => void
  onReopen?: () => void // opens this question again (after Undo)
  onOpenTask?: (() => void) | null
  onOpenSession?: () => void
  keysAnywhere?: boolean // settings: DECISION_KEYS_KEY
}) {
  const options = optionsOf(q)
  const toast = useToast()
  // An answer taken back with Undo comes back here as it was.
  const [choice, setChoice] = useState<string>(() => draftOf(q.id)?.choice ?? '')
  const [memo, setMemo] = useState(() => draftOf(q.id)?.memo ?? '')
  const [noting, setNoting] = useState(() => !!draftOf(q.id)?.memo || options.length === 0)
  // Answered here a moment ago and not gone yet (outbox.ts): no second answer meanwhile.
  const sending = useSyncExternalStore(subscribe, () => isWaiting(q.id))
  const [error, setError] = useState('')
  // The h key puts a question off only when pressed twice: one stray h (typed where the person
  // thought a terminal had focus) only says what the next one would do.
  const [holdArmed, setHoldArmed] = useState(0)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const memoBox = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLElement>(null)
  const more = useRef<HTMLSpanElement>(null)
  const isOpen = q.status !== 'answered'
  const forwardedTo = q.forwarded_to ? (peers.find(p => p.id === q.forwarded_to)?.name ?? q.forwarded_to) : ''
  const chosen = options.find(o => o.key === q.choice)
  const recommended = options.find(o => o.key === q.recommend)

  // The answer waits SEND_DELAY_MS in the app (outbox.ts) while the toast offers Undo; the next
  // question opens at once. Once it has gone the toast says so, or says why it could not.
  const submit = (picked: string, note: string) => {
    if (!picked && !note.trim()) return setError(t('question.needChoice'))
    setError('')
    setChoice(picked)
    sendAnswer(q.id, picked, note, toast, onReopen)
    onDone?.()
  }

  // Opened again while its answer still waits: Undo here too, and the card takes the answer back.
  const undoHere = () => {
    const draft = takeBack(q.id)
    if (!draft) return
    setChoice(draft.choice)
    setMemo(draft.memo)
    setNoting(draft.memo !== '')
  }

  // Another session answers in the person's place; its reply becomes this question's answer.
  const forward = async (to: string) => {
    setBusy(true)
    const reply = await window.ide.forward(q.id, to)
    setBusy(false)
    if (!reply.ok) setError(String(reply.json.error ?? t('question.forwardFailed')))
  }

  // The hint goes once its two seconds are over.
  useEffect(() => {
    if (!holdArmed) return
    const timer = setTimeout(() => setHoldArmed(0), HOLD_AGAIN_MS)
    return () => clearTimeout(timer)
  }, [holdArmed])

  const hold = async () => {
    const reply = await window.ide.hold(q.id)
    if (!reply.ok) return setError(String(reply.json.error ?? t('question.holdFailed')))
    onDone?.()
  }
  const note = () => {
    setNoting(true)
    requestAnimationFrame(() => memoBox.current?.focus())
  }

  // The card takes focus when it opens, so the next question is answerable without clicking it
  // first (not on home, where several show at once). Its single-letter keys work while focus is in
  // the card (a click anywhere on it puts it there), not while typing in a field; a key typed into
  // the terminal or another pane stays there (WCAG 2.1.4). The setting lets them work from anywhere
  // in the window.
  useEffect(() => {
    if (place !== 'home' && !card.current?.contains(document.activeElement)) card.current?.focus({ preventScroll: true })
  }, [q.id, place])
  const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined)
  onKey.current = event => {
    const target = event.target as HTMLElement | null
    if (!(keysAnywhere && place !== 'home') && !(target && card.current?.contains(target))) return
    const typing = target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT' || target?.tagName === 'SELECT'
    // Enter or Space on a focused button, link, tab or menu entry presses that control, not Send.
    const control = target?.closest?.('button, a[href], [role="tab"], [role="menuitem"], [role="button"]')
    const pressing = (event.key === 'Enter' || event.key === ' ') && !!control
    if (event.defaultPrevented || pressing) return
    if (!isOpen || busy || sending || typing || composing(event) || event.metaKey || event.ctrlKey || event.altKey) return
    const action = keyAction(event.key, options, event.repeat)
    if (action.type === 'none') return
    event.preventDefault()
    if (action.type === 'choose') setChoice(action.key)
    if (action.type === 'send') submit(choice, memo)
    if (action.type === 'hold') {
      if (Date.now() - holdArmed < HOLD_AGAIN_MS) {
        setHoldArmed(0)
        void hold()
      } else setHoldArmed(Date.now())
    }
    if (action.type === 'memo') note()
  }
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const onMemoKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !composing(event)) {
      event.preventDefault()
      if (!sending) submit(choice, memo)
    }
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (!memo.trim()) setNoting(false)
      card.current?.focus()
    }
  }

  const hasMenu = isOpen && (peers.length > 0 || !!onOpenTask)
  return (
    <article className="ask" data-place={place} ref={card} tabIndex={-1} aria-label={q.question}>
      <header className="ask-head">
        <span className="state-dot" data-state={isOpen ? 'question' : 'idle'} aria-hidden="true" />
        <b className="ask-kind">{t(q.status === 'held' ? 'question.held' : isOpen ? 'row.question' : 'question.answered')}</b>
        {from && <span className="ask-from">{from}</span>}
        <span className="ask-age quiet" title={clock(q.created_at)}>
          {ago(q.created_at)}
        </span>
        <span className="spacer" />
        {resume && (isOpen || !q.delivered) && <ResumeButton session={resume} />}
        {onOpenSession && (
          <Button variant="ghost" size="sm" onClick={onOpenSession}>
            {t('home.openSession')}
          </Button>
        )}
        {hasMenu && (
          <span ref={more}>
            <IconButton icon="more" size="sm" label={t('question.more')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(on => !on)} />
            {menu && (
              <Menu label={t('question.more')} within={more} end onClose={() => setMenu(false)}>
                {onOpenTask && <MenuItem onSelect={onOpenTask}>{t('session.openTask')}</MenuItem>}
                {onOpenTask && peers.length > 0 && <MenuSeparator />}
                {peers.length > 0 && <MenuTitle>{t('question.forwardPick')}</MenuTitle>}
                {peers.map(p => (
                  <MenuItem key={p.id} disabled={busy || sending} onSelect={() => void forward(p.id)}>
                    {p.label}
                  </MenuItem>
                ))}
              </Menu>
            )}
          </span>
        )}
      </header>
      <h2 className="ask-title">{q.question}</h2>
      {q.found === 1 && <p className="ask-note quiet">{t('question.found')}</p>}
      {/* renderMarkdown escapes every character of the body before adding its own few tags. */}
      {q.body && <div className="ask-body md" dangerouslySetInnerHTML={{ __html: renderMarkdown(q.body) }} />}
      {/* A reason for a key that is not among the options still shows, on its own line. */}
      {q.reason && !recommended && <p className="ask-note">{q.reason}</p>}

      {isOpen ? (
        <>
          <AskOptions q={q} picked={choice} sending={sending} disabled={busy} onPick={key => submit(key, memo)} />
          {error && <Notice tone="error">{error}</Notice>}
          {sending ? (
            <p className="ask-foot" role="status">
              <span>{t('question.queued')}</span>
              <Button size="sm" onClick={undoHere}>
                {t('common.undo')}
              </Button>
            </p>
          ) : (
            <>
              {noting && (
                <div className="ask-memo">
                  <TextArea
                    ref={memoBox}
                    aria-label={t('question.memoLabel')}
                    placeholder={t(options.length > 0 ? 'question.memoPlaceholder' : 'question.memoOnlyPlaceholder')}
                    value={memo}
                    rows={2}
                    onChange={event => setMemo(event.target.value)}
                    onKeyDown={onMemoKey}
                  />
                  <Button variant={memo.trim() ? 'primary' : 'default'} disabled={busy || !memo.trim()} onClick={() => submit('', memo)}>
                    {t('question.sendMemo')}
                  </Button>
                </div>
              )}
              <p className="ask-foot">
                {!noting && (
                  <Button variant="ghost" size="sm" disabled={busy} title={t('question.memoTitle')} onClick={note}>
                    {t('question.addMemo')}
                  </Button>
                )}
                {q.status === 'pending' && (
                  <Button variant="ghost" size="sm" disabled={busy} title={t('question.holdTitle')} onClick={() => void hold()}>
                    {t('question.hold')}
                  </Button>
                )}
                {holdArmed > 0 && <span className="quiet">{t('question.holdAgain')}</span>}
                {forwardedTo && <span className="quiet">{t('question.forwarded', { session: forwardedTo })}</span>}
                {reach === 'gone' && !resume && <span className="quiet">{t('question.goneTitle')}</span>}
              </p>
            </>
          )}
        </>
      ) : (
        <dl className="ask-answer">
          <dt>{t('history.colAnswer')}</dt>
          <dd>{q.choice ? (chosen?.label ?? q.choice) : t('question.memoOnly')}</dd>
          {q.memo && (
            <>
              <dt>{t('history.memo')}</dt>
              <dd>{q.memo}</dd>
            </>
          )}
          <dt>{t('history.colAnsweredAt')}</dt>
          <dd>
            {q.answered_at ? clock(q.answered_at) : '-'}, {q.delivered ? t('question.delivered') : reach === 'gone' ? t('question.notDeliveredGone') : t('question.notDelivered')}
          </dd>
        </dl>
      )}
    </article>
  )
}
