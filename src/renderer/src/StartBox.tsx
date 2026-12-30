import { useEffect, useRef, useState } from 'react'
import { t, type Key } from '../../shared/i18n'
import type { AgentDetect } from '../../shared/types'
import { CLAUDE } from '../../shared/agents'
import { AGENTS_FOUND, type AgentChoice } from './Dock'
import { openSettings } from './flows'
import { composing } from './ime'
import { useToast } from './parts'
import { Button, Dialog, MenuItem, MenuSeparator, Picker, cx } from './ui'

// "What should be done?": the one way a session starts. The work in the person's own words, the
// folder and the agent, then start; the agent opens in that folder with the words as its first
// instruction. Home shows it on top, ⌘N and the + beside a project open it as a dialog.

// `busy`: a session works in it now.
export type StartFolder = { name: string; cwd: string; busy?: boolean }
// `apart`: in a work folder of its own (src/shared/workFolders.ts).
export type StartAnswer = { cwd: string; choice: AgentChoice; text: string; apart: boolean }

// What is written so far, kept while the screens change: in memory only, as it may hold a secret.
let draft = ''
const FOLDER_KEY = 'switchboard:start-folder'

function lastFolder(): string {
  try {
    return localStorage.getItem(FOLDER_KEY) ?? ''
  } catch {
    return ''
  }
}

// The folder to start in: the one asked for, the one used last, else the first (the newest).
export function folderToStart(folders: readonly StartFolder[], asked: string | undefined, last: string): string | null {
  return asked ?? folders.find(f => f.cwd === last)?.cwd ?? folders[0]?.cwd ?? null
}

export const homeShort = (cwd: string) => cwd.replace(/^(\/Users|\/home)\/[^/]+/, '~')

export function StartBox({
  folders,
  choices,
  folder: asked,
  big = false,
  examples = false,
  focus = false,
  onPickFolder,
  onStart,
  onShell,
}: {
  folders: StartFolder[] // every project with a folder, the one used last first
  choices: AgentChoice[] // Dock.tsx agentChoices, the preferred one first
  folder?: string // the folder it was opened for
  big?: boolean // alone on the screen, while there is nothing else to see
  examples?: boolean // first instructions to try, for someone who has not used an agent before
  focus?: boolean
  onPickFolder: () => Promise<string | null> // the system's folder dialog; the folder becomes a project
  onStart: (answer: StartAnswer) => Promise<boolean>
  onShell: (cwd: string) => void
}) {
  const [text, setText] = useState(draft)
  const [picked, setPicked] = useState<string | null>(null)
  const [kind, setKind] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const usable = choices.filter(c => c.installed && !c.blocked)
  const choice = usable.find(c => c.kind === kind) ?? usable[0]
  const cwd = picked ?? folderToStart(folders, asked, lastFolder())
  const folder = folders.find(f => f.cwd === cwd) ?? (cwd ? { name: cwd.split('/').filter(Boolean).at(-1) ?? cwd, cwd } : null)

  // Whether that folder can give the session a work folder of its own; asked for each start anew.
  const [apart, setApart] = useState(false)
  const [can, setCan] = useState<{ cwd: string; ok: boolean; changed: number } | null>(null)
  useEffect(() => {
    if (!cwd) return
    let gone = false
    void window.ide.workCan(cwd).then(found => !gone && setCan({ cwd, ...found }))
    return () => {
      gone = true
    }
  }, [cwd])
  const splits = can?.cwd === cwd && can.ok
  const alone = apart && splits

  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus])
  const write = (next: string) => {
    draft = next
    setText(next)
  }
  const pick = (next: string) => {
    setPicked(next)
    try {
      localStorage.setItem(FOLDER_KEY, next)
    } catch {
      // per-viewer convenience only
    }
  }
  // Another folder: the system's dialog. Asked for by start when there is none yet.
  const pickOther = async () => {
    const next = await onPickFolder()
    if (next) pick(next)
    return next
  }
  const start = async () => {
    if (busy || !choice) return
    setBusy(true)
    try {
      const where = folder?.cwd ?? (await pickOther())
      if (!where) return
      pick(where)
      if (await onStart({ cwd: where, choice, text: text.trim(), apart: alone })) {
        write('')
        setApart(false)
      }
    } finally {
      setBusy(false)
    }
  }
  const shell = async () => {
    const where = folder?.cwd ?? (await pickOther())
    if (where) onShell(where)
  }

  if (choices.length > 0 && !choice) return <NoAgent choices={choices} />
  return (
    <div className={cx('start', big && 'start-big')}>
      <form
        className="start-box"
        onSubmit={event => {
          event.preventDefault()
          void start()
        }}
      >
        <textarea
          ref={field}
          className="start-text"
          rows={big ? 3 : 2}
          value={text}
          maxLength={50_000}
          aria-label={t('start.title')}
          placeholder={t('start.placeholder')}
          onChange={event => write(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || composing(event)) return
            event.preventDefault()
            void start()
          }}
        />
        <div className="start-bar">
          <Picker label={t('start.folder')} icon="folder" value={folder?.name} placeholder={t('start.pickFolder')}>
            {folders.map(f => (
              <MenuItem key={f.cwd} checked={f.cwd === folder?.cwd} hint={homeShort(f.cwd)} onSelect={() => pick(f.cwd)}>
                {f.name}
              </MenuItem>
            ))}
            {folders.length > 0 && <MenuSeparator />}
            <MenuItem icon="folder" onSelect={() => void pickOther()}>
              {t('start.otherFolder')}
            </MenuItem>
            {splits && (
              <MenuItem checked={apart} hint={t('start.apartHint')} onSelect={() => setApart(on => !on)}>
                {t('start.apart')}
              </MenuItem>
            )}
          </Picker>
          <Picker label={t('start.agent')} value={choice?.label ?? t('start.looking')}>
            {usable.map(c => (
              <MenuItem key={c.kind} checked={c.kind === choice?.kind} hint={c.via === 'plain' ? t('start.plain') : c.warn} onSelect={() => setKind(c.kind)}>
                {c.label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem icon="terminal" onSelect={() => void shell()}>
              {t('start.shell')}
            </MenuItem>
            <MenuItem icon="plus" onSelect={() => openSettings('settings-agents')}>
              {t('start.moreAgents')}
            </MenuItem>
          </Picker>
          {/* With nothing written yet a session can open empty; Enter in the empty box does the same. */}
          <span className="start-go">
            {!text.trim() && (
              <Button variant="ghost" disabled={busy || !choice} onClick={() => void start()}>
                {t('start.blank')}
              </Button>
            )}
            <Button type="submit" variant="primary" disabled={busy || !choice || !text.trim()} title={t('start.keys')}>
              {t(busy && alone ? 'start.making' : 'start.start')}
            </Button>
          </span>
        </div>
        {/* Two sessions in one folder write over each other: offered once there is something to start. */}
        {(alone || (splits && folder?.busy && text.trim() !== '')) && (
          <p className="start-apart" role="status">
            <span>{alone ? [t('start.apartOn'), can.changed > 0 ? t('start.apartLeft', { n: can.changed }) : ''].filter(Boolean).join(' ') : t('start.busy')}</span>
            <Button size="sm" disabled={busy} onClick={() => setApart(!alone)}>
              {t(alone ? 'start.apartOff' : 'start.apart')}
            </Button>
          </p>
        )}
      </form>
      {examples && (
        <ul className="start-examples" aria-label={t('start.examples')}>
          {EXAMPLES.map(key => (
            <li key={key}>
              <button
                type="button"
                className="start-example"
                onClick={() => {
                  write(t(key))
                  field.current?.focus()
                }}
              >
                {t(key)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const EXAMPLES: Key[] = ['start.example1', 'start.example2', 'start.example3']

// Opens a terminal in the home folder with a command left at its prompt (App.tsx).
export const INSTALL_AGENT = 'switchboard:install-agent'

// A look for the installed CLIs again; every picker takes what it found.
export async function lookForAgents(): Promise<AgentDetect> {
  const found = await window.ide.detectAgents(true)
  window.dispatchEvent(new CustomEvent(AGENTS_FOUND, { detail: found }))
  return found
}

// The command that installs an agent: to copy, or left at the prompt of a terminal opened for it.
export function InstallCommand({ label, command, primary }: { label: string; command: string; primary?: boolean }) {
  const toast = useToast()
  const copy = () =>
    void navigator.clipboard.writeText(command).then(
      () => toast(t('start.copied')),
      () => toast(t('start.copyFailed'), 'bad'),
    )
  return (
    <>
      <code className="install-command">{command}</code>
      <Button size="sm" onClick={copy}>
        {t('start.copy')}
      </Button>
      <Button size="sm" variant={primary ? 'primary' : 'default'} onClick={() => window.dispatchEvent(new CustomEvent(INSTALL_AGENT, { detail: { label, command } }))}>
        {t('start.install')}
      </Button>
    </>
  )
}

// No agent on this computer yet: which one to install, and how. It looks again whenever the window
// comes back, so the box takes this one's place once an agent is in.
function NoAgent({ choices }: { choices: AgentChoice[] }) {
  const [looking, setLooking] = useState(false)
  const look = async () => {
    setLooking(true)
    await lookForAgents().catch(() => undefined)
    setLooking(false)
  }
  useEffect(() => {
    const again = () => void lookForAgents().catch(() => undefined)
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [])
  // Claude Code first, whichever was used last, then the best known others.
  const missing = choices.filter(c => c.install)
  const offered = [...missing.filter(c => c.kind === CLAUDE.id), ...missing.filter(c => c.kind !== CLAUDE.id)].slice(0, 4)
  return (
    <section className="no-agent" aria-labelledby="no-agent">
      <h2 id="no-agent">{t('start.noAgent')}</h2>
      <p>{t('start.noAgentBody')}</p>
      <ul className="install-list">
        {offered.map((one, i) => (
          <li key={one.kind} className="install-item">
            <span className="install-name">{one.label}</span>
            <InstallCommand label={one.label} command={one.install!} primary={i === 0} />
          </li>
        ))}
      </ul>
      <p className="no-agent-foot">
        <span className="quiet">{t('start.installHint')}</span>
        <Button size="sm" variant="ghost" disabled={looking} onClick={() => void look()}>
          {t(looking ? 'agents.looking' : 'agents.lookAgain')}
        </Button>
      </p>
    </section>
  )
}

// The same box over any screen (⌘N, the sidebar's button, + beside a project).
export function StartDialog({ onClose, ...box }: { onClose: () => void } & Omit<Parameters<typeof StartBox>[0], 'big' | 'focus'>) {
  return (
    <Dialog label={t('start.title')} onClose={onClose} className="start-dialog">
      <h2>{t('start.title')}</h2>
      <StartBox {...box} focus />
    </Dialog>
  )
}
