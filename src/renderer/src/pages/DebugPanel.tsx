import { useCallback, useEffect, useRef, useState } from 'react'
import type { DevGit, DevStatus, Session } from '../../../shared/types'
import { fieldErrors, gitErrorText, makeTarget, targetsOf, type DevDraft, type DevTarget } from '../../../shared/devtargets'
import { t, type Key } from '../../../shared/i18n'
import { debugStore, sendable, sessionFor, useDebugStore, waitUntilAnswering } from '../debugStore'
import { composing } from '../ime'
import { SessionPicker } from '../SessionPicker'
import { saveSetting } from '../settings'
import { Button, Card, Confirm, EmptyState, Field, IconButton, Input, Menu, MenuItem, MenuSeparator, Notice, TextArea } from '../ui'

const POLL_MS = 3000
const LOG_MS = 1500
let answeredRequest = 0
const EMPTY_DRAFT: DevDraft = { name: '', description: '', repo: '', command: '', url: '' }

const FIELDS: { key: keyof DevDraft; label: Key; example?: Key; sample?: string }[] = [
  { key: 'name', label: 'dev.fieldName', example: 'dev.fieldNameExample' },
  { key: 'repo', label: 'dev.fieldRepo', sample: '~/projects/shop' },
  { key: 'command', label: 'dev.fieldCommand', sample: 'npm run dev' },
  { key: 'url', label: 'dev.fieldUrl', sample: 'http://localhost:3000' },
]

function hostPort(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

// What a server is doing, by what it says for itself: it answers, it runs without an answer yet, or
// it is off. The lamp and the word beside it say the same thing.
type Up = 'on' | 'silent' | 'off'
const upOf = (status: DevStatus | undefined): Up => (status?.responding ? 'on' : status?.running || status?.listening ? 'silent' : 'off')
const UP_WORD: Record<Up, Key> = { on: 'dev.on', silent: 'dev.silent', off: 'dev.off' }
const UP_LAMP: Record<Up, string> = { on: 'working', silent: 'stalled', off: 'idle' }

// The dev servers of the browser screen, in its drawer (BrowserView): start, stop, and what they
// print. The list lives in bridge settings ('devTargets'); a session adds to it with open_in_ide.
export function DebugPanel({ settings }: { settings: Record<string, unknown> }) {
  const debug = useDebugStore()
  const targets = targetsOf(settings.devTargets)

  const [statuses, setStatuses] = useState<Record<string, DevStatus>>({})
  const [form, setForm] = useState<{ id: string; draft: DevDraft } | null>(null)
  const targetsRef = useRef(targets)
  targetsRef.current = targets

  const poll = useCallback(async () => {
    const rows = await Promise.all(targetsRef.current.map(target => window.ide.devStatus(target)))
    setStatuses(Object.fromEntries(rows.map(r => [r.id, r])))
  }, [])

  const targetKey = targets.map(target => `${target.id}:${target.url}`).join('|')
  useEffect(() => {
    void poll()
    const timer = setInterval(() => void poll(), POLL_MS)
    const off = window.ide.onDevChange(() => void poll())
    return () => {
      clearInterval(timer)
      off()
    }
  }, [targetKey, poll])

  // The browser's error page asks for a server with its address filled in. The panel mounts each
  // time the drawer opens, so a request it already answered is not answered again.
  useEffect(() => {
    if (!debug.addTarget || debug.addTarget.seq === answeredRequest) return
    answeredRequest = debug.addTarget.seq
    setForm({ id: '', draft: { ...EMPTY_DRAFT, url: debug.addTarget.url } })
  }, [debug.addTarget?.seq])

  if (form)
    return (
      <TargetForm
        given={form.draft}
        id={form.id}
        targets={targets}
        onSaved={target => {
          setForm(null)
          debugStore.setTarget(target.id)
        }}
        onClose={() => setForm(null)}
      />
    )

  const add = () => setForm({ id: '', draft: { ...EMPTY_DRAFT } })
  if (targets.length === 0)
    return (
      <EmptyState
        title={t('dev.emptyTitle')}
        action={
          <Button variant="primary" onClick={add}>
            {t('dev.add')}
          </Button>
        }
      >
        {t('dev.empty')}
      </EmptyState>
    )

  return (
    <section className="debug-panel">
      {targets.map(target => (
        <DevServer
          key={target.id}
          target={target}
          status={statuses[target.id]}
          open={target.id === debug.targetId}
          onToggle={() => debugStore.setTarget(target.id === debug.targetId ? '' : target.id)}
          onStatus={status => setStatuses(current => ({ ...current, [target.id]: status }))}
          onEdit={() => {
            const { name, description, repo, command, url } = target
            setForm({ id: target.id, draft: { name, description, repo, command, url } })
          }}
          onDelete={async () => {
            await window.ide.devStop(target.id)
            await saveSetting('devTargets', targets.filter(one => one.id !== target.id))
          }}
        />
      ))}
      <Button onClick={add}>{t('dev.add')}</Button>
    </section>
  )
}

function DevServer({
  target,
  status,
  open,
  onToggle,
  onStatus,
  onEdit,
  onDelete,
}: {
  target: DevTarget
  status?: DevStatus
  open: boolean
  onToggle: () => void
  onStatus: (status: DevStatus) => void
  onEdit: () => void
  onDelete: () => Promise<void>
}) {
  const [busy, setBusy] = useState<'start' | 'stop' | 'pull' | null>(null)
  const [message, setMessage] = useState('')
  const [printed, setPrinted] = useState('') // what git said when the code could not be brought up to date
  const [menu, setMenu] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [git, setGit] = useState<DevGit | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const more = useRef<HTMLSpanElement>(null)
  const logBox = useRef<HTMLPreElement>(null)
  const up = upOf(status)

  const checkGit = useCallback(() => void window.ide.devGit(target.repo).then(setGit), [target.repo])
  useEffect(() => {
    if (open) checkGit()
  }, [open, checkGit])

  useEffect(() => {
    if (!open || !showLog) return
    const read = () => void window.ide.devLog(target.id).then(setLog)
    read()
    const timer = setInterval(read, LOG_MS)
    return () => clearInterval(timer)
  }, [open, showLog, target.id])

  useEffect(() => {
    if (logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight
  }, [log])

  const act = async (what: 'start' | 'stop' | 'pull', work: () => Promise<string>) => {
    setBusy(what)
    setMessage('')
    setPrinted('')
    try {
      setMessage(await work())
    } finally {
      setBusy(null)
    }
  }

  // Runs it (again) and opens its page once it answers.
  const run = async (): Promise<string> => {
    const result = await window.ide.devRestart(target)
    if (!result.ok) return result.out
    const answered = await waitUntilAnswering(target, onStatus)
    if (!answered) {
      setShowLog(true)
      return t('dev.startedSilent')
    }
    debugStore.openUrl(target.url, true)
    return ''
  }

  const pull = async (): Promise<string> => {
    const result = await window.ide.devPull(target.repo)
    checkGit()
    if (!result.ok) {
      setPrinted(result.out)
      return t('dev.pullFailed')
    }
    if (!status?.running) return t('dev.pulled')
    return (await run()) || t('dev.pulledRestarted')
  }

  return (
    <Card sunk pad="none" data-state={UP_LAMP[up]}>
      <div className="dev-server-head">
        <button type="button" className="dev-server-name" aria-expanded={open} onClick={onToggle}>
          <span className="state-dot" aria-hidden="true" />
          <span className="line-text">
            <span className="line-title">{target.name}</span>
            <span className="line-about">
              {t(UP_WORD[up])}, {hostPort(target.url)}
            </span>
          </span>
        </button>
        {up === 'off' ? (
          <Button size="sm" disabled={busy !== null} onClick={() => void act('start', run)}>
            {t(busy === 'start' ? 'dev.starting' : 'dev.start')}
          </Button>
        ) : (
          <Button size="sm" onClick={() => debugStore.openUrl(target.url)}>
            {t('dev.open')}
          </Button>
        )}
        <span ref={more}>
          <IconButton icon="more" size="sm" label={t('dev.menu')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(on => !on)} />
          {menu && (
            <Menu label={target.name} within={more} end onClose={() => setMenu(false)}>
              {up !== 'off' && (
                <MenuItem disabled={busy !== null} onSelect={() => void act('start', run)}>
                  {t('dev.restart')}
                </MenuItem>
              )}
              {status?.running && (
                <MenuItem
                  disabled={busy !== null}
                  onSelect={() =>
                    void act('stop', async () => {
                      const result = await window.ide.devStop(target.id)
                      onStatus(await window.ide.devStatus(target))
                      return result.ok ? '' : result.out
                    })
                  }
                >
                  {t('dev.stop')}
                </MenuItem>
              )}
              <MenuItem disabled={busy !== null} hint="git pull --ff-only" onSelect={() => void act('pull', pull)}>
                {t('dev.pull')}
              </MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={onEdit}>{t('dev.edit')}</MenuItem>
              <MenuItem onSelect={() => setDeleting(true)}>{t('dev.delete')}</MenuItem>
            </Menu>
          )}
        </span>
      </div>

      {(open || message) && (
        <div className="dev-server-body">
          {message && (
            <p className="small" role="status">
              {message}
            </p>
          )}
          {printed && <pre className="dev-out">{printed}</pre>}
          {open && (
            <>
              {status?.listening && !status.running && <p className="small quiet">{t('dev.notOurs')}</p>}
              {!status?.running && !!status?.exitCode && <p className="small quiet">{t('dev.lastExit', { code: status.exitCode })}</p>}
              <dl className="dev-facts">
                <dt>{t('dev.fieldRepo')}</dt>
                <dd>{target.repo}</dd>
                <dt>{t('dev.command')}</dt>
                <dd className="mono-inline">{target.command}</dd>
                <dt>{t('props.branch')}</dt>
                <dd title={git?.ok ? undefined : git?.error}>{!git ? t('dev.checking') : git.ok ? `${git.branch}, ${git.subject || git.commit}` : gitErrorText(git.error)}</dd>
              </dl>
              <Button variant="link" size="sm" aria-expanded={showLog} onClick={() => setShowLog(on => !on)}>
                {t(showLog ? 'dev.hideLog' : 'dev.showLog')}
              </Button>
              {showLog && (
                <pre ref={logBox} className="dev-out" tabIndex={0} aria-label={t('dev.showLog')}>
                  {log.length ? log.join('\n') : t('dev.noLog')}
                </pre>
              )}
            </>
          )}
        </div>
      )}
      {deleting && (
        <Confirm title={t('dev.deleteTitle', { name: target.name })} action={t('dev.delete')} onConfirm={() => void onDelete()} onClose={() => setDeleting(false)}>
          <p>{t('dev.deleteBody')}</p>
        </Confirm>
      )}
    </Card>
  )
}

function TargetForm({ given, id, targets, onSaved, onClose }: { given: DevDraft; id: string; targets: DevTarget[]; onSaved: (target: DevTarget) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(given)
  const [errors, setErrors] = useState<Partial<Record<keyof DevDraft, string>>>({})
  const [failed, setFailed] = useState('')

  const save = async () => {
    const problems = fieldErrors(draft, targets, id)
    setErrors(problems)
    setFailed('')
    if (Object.keys(problems).length) return
    const target = makeTarget(draft, id || `t${Date.now().toString(36)}`)
    const reply = await saveSetting('devTargets', id ? targets.map(one => (one.id === id ? target : one)) : [...targets, target])
    if (!reply.ok) return setFailed(t('common.saveFailed', { error: String(reply.json.error ?? '') }))
    onSaved(target)
  }

  const set = (key: keyof DevDraft, value: string) => {
    setDraft(current => ({ ...current, [key]: value }))
    if (errors[key]) setErrors(current => ({ ...current, [key]: undefined }))
  }

  return (
    <form
      className="dev-form"
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <h3>{t(id ? 'dev.editTitle' : 'dev.newTitle')}</h3>
      {FIELDS.map(({ key, label, example, sample }) => {
        const input = (
          <Input
            name={key}
            mono={key === 'command'}
            placeholder={example ? t(example) : sample}
            value={draft[key]}
            aria-invalid={!!errors[key]}
            onChange={event => set(key, event.target.value)}
          />
        )
        return (
          <Field key={key} label={t(label)} error={errors[key]}>
            {key === 'repo' ? (
              <span className="field-with-button">
                {input}
                <Button
                  onClick={event => {
                    event.preventDefault()
                    void window.ide.pickFolder().then(folder => {
                      if (!folder) return
                      set('repo', folder)
                      // A name nobody gave yet: the folder's own.
                      if (!draft.name.trim()) set('name', baseName(folder))
                    })
                  }}
                >
                  {t('start.pickFolder')}
                </Button>
              </span>
            ) : (
              input
            )}
          </Field>
        )
      })}
      {failed && <Notice tone="error">{failed}</Notice>}
      <div className="actions">
        <Button variant="primary" type="submit">
          {t('common.save')}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </form>
  )
}

// Words to a session from the browser screen, under its comments (BrowserView's drawer). The
// session picked here is the one screen comments go to as well.
export function DirectInput({ sessions, scope }: { sessions: Session[]; scope?: string | null }) {
  const debug = useDebugStore()
  const choices = sendable(sessions, scope, debug.live)
  const session = sessionFor(debug.session, sessions, scope, debug.live)
  const [text, setText] = useState('')
  const [sent, setSent] = useState('')

  const send = async () => {
    const body = text.trim()
    if (!body || !session) return
    const reply = await window.ide.send(session.id, body, '직접 입력', '')
    if (!reply.ok) return setSent(t('linear.sendFailed', { error: String(reply.json.error ?? '') }))
    setText('')
    setSent(t('dev.sent'))
  }

  if (!session) return <p className="small quiet">{t('dev.noSessionNow')}</p>
  return (
    <div className="direct">
      <SessionPicker sessions={choices} value={session} onChange={debugStore.setSession} />
      <TextArea
        className="direct-input"
        aria-label={t('dev.directPlaceholder')}
        placeholder={t('dev.directPlaceholder')}
        value={text}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !composing(event)) void send()
        }}
      />
      <div className="direct-row">
        <span className="small quiet" role="status">
          {sent}
        </span>
        <Button disabled={!text.trim()} onClick={() => void send()}>
          {t('dev.send')}
        </Button>
      </div>
    </div>
  )
}
