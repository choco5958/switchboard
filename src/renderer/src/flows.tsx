import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { UpdateStatus } from '../../shared/types'
import type { WorkFolder } from '../../shared/workFolders'
import { t } from '../../shared/i18n'
import { MAC, shortcutGroups } from './shortcuts'
import { WorkLoss, useWorkCheck } from './WorkFolders'
import { Button, Chip, Confirm, Dialog, Field, IconButton, Input, Segmented } from './ui'

// Parts of the app's flows that stand on their own: the shortcut list, the new-version chip,
// and the second step before turning on something that gives sessions broad access.

export function ShortcutHelp({ keysAnywhere, onClose }: { keysAnywhere: boolean; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  return (
    <Dialog label={t('keys.title')} onClose={onClose} initial={close} className="shortcut-help">
      <div className="shortcut-head">
        <h2>{t('keys.title')}</h2>
        <Button ref={close} size="sm" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
      <div className="shortcut-body">
        <ShortcutList keysAnywhere={keysAnywhere} away />
        <p className="quiet small">{t('keys.typingNote', { key: MAC ? '⌘/' : 'Ctrl+/' })}</p>
      </div>
    </Dialog>
  )
}

// Every key the app takes, in groups: in the dialog above (`away` from the settings, so it says
// where the choice is) and in the settings.
export function ShortcutList({ keysAnywhere, away = false }: { keysAnywhere: boolean; away?: boolean }) {
  return shortcutGroups(MAC, keysAnywhere).map(group => (
    <section key={group.title} className="shortcut-group">
      <h3>{t(group.title)}</h3>
      {group.note && <p className="quiet small">{away && !keysAnywhere ? `${t(group.note)} ${t('keys.decisionWhere')}` : t(group.note)}</p>}
      <dl>
        {group.items.map(item => (
          <Fragment key={`${item.label}-${item.keys.join()}`}>
            <dt>
              {item.keys.map((k, i) => (
                <Fragment key={`${k}-${i}`}>
                  {i > 0 && ' '}
                  <kbd>{k}</kbd>
                </Fragment>
              ))}
            </dt>
            <dd>{t(item.label)}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  ))
}

// A small chip in the top bar while a new version downloads or waits to install; it opens the
// update section of the settings (src/main/updater.ts sends the status).
export function UpdateChip({ onOpen }: { onOpen: () => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void window.ide.updateStatus?.().then(setStatus, () => undefined)
    return window.ide.onUpdateStatus?.(setStatus)
  }, [])
  if (!status || (status.state !== 'ready' && status.state !== 'downloading')) return null
  const ready = status.state === 'ready'
  const version = status.latest ?? ''
  return (
    <Chip tone={ready ? 'good' : 'neutral'} title={t(ready ? 'update.chipReadyTitle' : 'update.chipDownloadingTitle', { version })} onClick={onOpen}>
      {t(ready ? 'update.chipReady' : 'update.chipDownloading')}
    </Chip>
  )
}

// Opening a settings section from a screen that does not hold App's tab state (the first run):
// App listens for this event and opens the settings tab at the section named in `detail`.
export const OPEN_SETTINGS = 'switchboard:open-settings'
export const openSettings = (section: string) => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: section }))

const SKIP_AWAY_KEY = 'claude-ide:first-run-connect-skipped'

function awaySkipped(): boolean {
  try {
    return localStorage.getItem(SKIP_AWAY_KEY) === '1'
  } catch {
    return false
  }
}

// Answering away from the desk, by phone or messenger: told once there is a session to answer, and
// gone once one of them is on or the person closes it (remembered on this computer only).
export function AwayTip() {
  const [skipped, setSkipped] = useState(awaySkipped)
  // Told only once it is known that none is on, so it never comes and goes.
  const [off, setOff] = useState(false)
  useEffect(() => {
    if (skipped) return
    void Promise.all(['/telegram', '/discord', '/slack', '/mobile'].map(path => window.ide.bridge('GET', path))).then(
      replies => setOff(replies.every(reply => reply.ok && reply.json.paired !== true && reply.json.enabled !== true)),
      () => undefined,
    )
  }, [skipped])
  if (skipped || !off) return null
  const skip = () => {
    setSkipped(true)
    try {
      localStorage.setItem(SKIP_AWAY_KEY, '1')
    } catch {
      // per-viewer convenience only
    }
  }
  return (
    <aside className="away-tip">
      <p>{t('home.away')}</p>
      <Button size="sm" onClick={() => openSettings('settings-mobile')}>
        {t('home.awayPhone')}
      </Button>
      <Button size="sm" onClick={() => openSettings('settings-messenger')}>
        {t('home.awayMessenger')}
      </Button>
      <IconButton icon="close" size="sm" label={t('home.awayClose')} onClick={skip} />
    </aside>
  )
}

// A session's own name in the person's words; empty takes it back to the one it had by itself.
export function RenameDialog({ name, onRename, onClose }: { name: string; onRename: (name: string) => void; onClose: () => void }) {
  const [text, setText] = useState(name)
  const field = useRef<HTMLInputElement>(null)
  return (
    <Dialog label={t('session.rename')} onClose={onClose} initial={field} className="ask-dialog">
      <form
        onSubmit={event => {
          event.preventDefault()
          onClose()
          if (text.trim() !== name) onRename(text.trim())
        }}
      >
        <h2>{t('session.rename')}</h2>
        <Input ref={field} value={text} maxLength={80} aria-label={t('session.renameLabel')} onChange={event => setText(event.target.value)} onFocus={event => event.target.select()} />
        <p className="quiet">{t('session.renameHint')}</p>
        <div className="dialog-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary">
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

const TRIES = [3, 5, 10] as const
// The command each folder was last kept at, offered first the next time. For this window's person only.
const loopKey = (cwd: string) => `claude-ide:loop:${cwd}`
const lastLoop = (cwd: string): string => {
  try {
    return localStorage.getItem(loopKey(cwd)) ?? ''
  } catch {
    return ''
  }
}

// Keeping a session at a command until it passes (src/main/untilPass.ts): the command, with the ones
// its folder has as a start, and how often to try.
export function LoopDialog({ cwd, onStart, onClose }: { cwd: string; onStart: (command: string, max: number) => Promise<string | null>; onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null)
  const [command, setCommand] = useState(() => lastLoop(cwd))
  const [tries, setTries] = useState<string>('5')
  const [offers, setOffers] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.ide.loopCommands(cwd).then(list => {
      setOffers(list)
      setCommand(now => now || list[0] || '')
    })
  }, [cwd])
  const start = async () => {
    if (!command.trim()) {
      setError(t('loop.needCommand'))
      return field.current?.focus()
    }
    setBusy(true)
    const failed = await onStart(command.trim(), Number(tries))
    setBusy(false)
    if (failed) return setError(failed)
    try {
      localStorage.setItem(loopKey(cwd), command.trim())
    } catch {
      // Offered again only as a convenience.
    }
    onClose()
  }
  return (
    <Dialog label={t('loop.title')} onClose={onClose} initial={field} className="ask-dialog">
      <form
        onSubmit={event => {
          event.preventDefault()
          void start()
        }}
      >
        <h2>{t('loop.title')}</h2>
        <p className="quiet">{t('loop.lead')}</p>
        <Field label={t('loop.command')} error={error}>
          <Input
            ref={field}
            mono
            value={command}
            placeholder="pnpm test"
            spellCheck={false}
            autoCapitalize="off"
            onChange={event => {
              setCommand(event.target.value)
              setError('')
            }}
          />
        </Field>
        {offers.length > 1 && (
          <div className="chips" role="group" aria-label={t('loop.offers')}>
            {offers.map(one => (
              <Chip key={one} on={one === command} aria-pressed={one === command} onClick={() => setCommand(one)}>
                {one}
              </Chip>
            ))}
          </div>
        )}
        <div className="field">
          <span className="field-label" aria-hidden="true">
            {t('loop.max')}
          </span>
          <Segmented label={t('loop.max')} value={tries} onChange={setTries} items={TRIES.map(n => ({ key: String(n), label: t('loop.times', { n }) }))} />
        </div>
        <div className="dialog-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {t('loop.start')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

// Closing a session's terminal ends the agent in it, so it is asked first, by the session's name.
// One in a work folder of its own (WorkFolders.tsx) is asked about that too: ticked from the start
// only when nothing is lost with it. onConfirm's answer: remove the folder as well, and with what.
export function CloseDialog({ name, working, ended, folder, onConfirm, onClose }: { name: string; working: boolean; ended?: boolean; folder?: WorkFolder; onConfirm: (remove: 'no' | 'safe' | 'force') => void; onClose: () => void }) {
  const check = useWorkCheck(folder?.path)
  const [ticked, setTicked] = useState<boolean | null>(null)
  const remove = !!check && (ticked ?? check.safe)
  return (
    <Confirm title={t('session.closeAsk')} action={t('session.close')} onConfirm={() => onConfirm(!remove ? 'no' : check.safe ? 'safe' : 'force')} onClose={onClose}>
      <p>
        <b>{name}</b>
      </p>
      {!ended && <p>{t(working ? 'session.closeWorking' : 'session.closeBody')}</p>}
      {folder && (
        <div className="close-folder">
          <label className="check-row">
            <input type="checkbox" checked={remove} disabled={!check} onChange={event => setTicked(event.target.checked)} />
            {t('work.removeToo')}
          </label>
          <WorkLoss check={check} folder={folder} />
        </div>
      )}
    </Confirm>
  )
}

// The second step before turning on a setting that lets sessions reach further than the default:
// the switch only asks, this says what changes, and only its button turns it on.
export function RiskyConfirm({ title, children, onConfirm, onClose }: { title: string; children: ReactNode; onConfirm: () => void; onClose: () => void }) {
  return (
    <Confirm title={title} action={t('risky.enable')} onConfirm={onConfirm} onClose={onClose}>
      {children}
    </Confirm>
  )
}
