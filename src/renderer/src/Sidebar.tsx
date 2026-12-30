import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ProjectFolder, ProjectInfo } from '../../shared/projects'
import { agentLabel, type CustomAgent } from '../../shared/agents'
import { limitedUntil } from '../../shared/limit'
import { approvalQuestion, colon, comma, labelled, listed, t, type Key } from '../../shared/i18n'
import { Icon, type IconName } from './Icons'
import { ago, forTime } from './model'
import { ProjectList } from './ProjectList'
import { homeShort } from './StartBox'
import { needsAnswer, needsLook, rowsByProject, type RowState, type SessionRow } from './sessions'
import { BrandMark } from './TopBar'
import { MAC } from './shortcuts'
import { resetText } from './taskInfo'
import { Button, IconButton, Menu, MenuItem, MenuSeparator, cx } from './ui'

// The one sidebar: a new session, home, find, the lamp that lights when a session waits for an
// answer, every project with its sessions under it, the other screens, and the status footer.
// Picking a session row opens it in the main area (SessionView); `+` beside a project starts a new
// session there. A row keeps its place whatever its state, so the list never moves under the hand.

// A shortcut as this system writes it.
const chord = (key: string) => (MAC ? `⌘${key}` : `Ctrl+${key}`)

// Four words for ten states: something to answer, at work, over, stopped. The line under the name
// says the rest (rowNote).
const STATE_WORD: Record<RowState, Key | null> = {
  question: 'row.answer',
  approval: 'row.answer',
  asking: 'row.answer',
  stalled: 'row.stopped',
  limited: 'row.stopped',
  offline: 'row.stopped',
  done: 'row.done',
  working: 'row.working',
  idle: null,
  ended: 'row.ended',
}

export function rowAgent(row: SessionRow, customs: readonly CustomAgent[]): string {
  const label = row.agent === 'shell' ? t('row.shell') : agentLabel(row.agent, customs)
  // A plain shell is called the shell already.
  return row.title === label || row.title.startsWith(`${label} `) ? '' : label
}

// The state in words, with how long it has been so: 'working for 3 min', 'done 20 s ago'.
export function rowStateText(row: SessionRow): string {
  if (row.since && row.state === 'working') return t('row.workingFor', { time: forTime(row.since) })
  if (row.since && (row.state === 'done' || row.state === 'idle')) return t('home.doneAt', { ago: ago(row.since) })
  const word = STATE_WORD[row.state]
  return word ? t(word) : ''
}

// What there is to know besides that: what it asks, why it stopped, what it does now. `long`: in
// whole sentences, where there is room for them.
export function rowNote(row: SessionRow, long = false): string {
  const { session } = row
  if (row.state === 'question') return row.questions[0]!.question
  if (row.state === 'approval') return `${approvalQuestion(row.approvals[0]!.tool)} ${row.approvals[0]!.summary}`
  if (row.state === 'asking') return t(row.term?.asking === 'trust' ? 'trust.title' : 'row.askingNote')
  if (row.state === 'stalled') return t('row.stalledNote')
  if (row.state === 'limited') {
    const until = session ? limitedUntil(session.usage, session.last_seen, Date.now()) : null
    const words = !long ? 'limit.liftsIn' : row.goesOn ? 'limit.liftsGoesOn' : 'limit.lifts'
    return (until && resetText(until, Date.now(), words)) || t(row.goesOn ? 'limit.willGoOn' : 'row.limitedNote')
  }
  if (row.state === 'offline') return t('row.offlineNote')
  if (row.state === 'working') return row.task?.now ?? ''
  return row.said
}

export type NavItem = { icon: IconName; label: string; key: string; on: boolean; onOpen: () => void }

export function Sidebar({
  rows,
  projects,
  hidden,
  hiddenPending,
  folders,
  customs,
  active,
  waiting,
  loaded,
  connected,
  nav,
  footer,
  hiddenForSettings = false,
  onNew,
  onHome,
  onSearch,
  onNextWaiting,
  onOpenRow,
  onRenameRow,
  onCloseRow,
  onShell,
  onAddProject,
  update,
}: {
  rows: SessionRow[]
  projects: ProjectInfo[]
  hidden: string[]
  hiddenPending: Record<string, number>
  folders: ProjectFolder[]
  customs: CustomAgent[]
  active: string // the key of what the main area shows: 'home', a row key, or a screen's
  waiting: { count: number; first: { where: string; what: string } | null } // what waits for an answer (waiting.ts)
  loaded: boolean // the state was read once: until then nobody knows whether anything waits
  connected: boolean | null
  nav: NavItem[]
  footer: ReactNode
  // The settings screen puts its own menu here (SettingsNav); the sidebar stays mounted, folds and all.
  hiddenForSettings?: boolean
  onNew: (cwd?: string) => void
  onHome: () => void
  onSearch: () => void
  onNextWaiting: () => void
  onOpenRow: (row: SessionRow) => void
  onRenameRow: (row: SessionRow) => void
  onCloseRow: (row: SessionRow) => void
  onShell: (cwd: string) => void
  onAddProject: () => void
  update: (key: string, change: (current: unknown) => unknown) => void
}) {
  const byProject = rowsByProject(rows)
  // Rows of a folder that is not a project on the list, such as a terminal opened at home to
  // install an agent. A project the person took off the list stays out of sight.
  const elsewhere = rows.filter(row => !hidden.includes(row.project) && !projects.some(p => p.name === row.project))
  // The row on screen stays in sight in a long list, whichever way it was opened.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('.session-row.on')?.scrollIntoView({ block: 'nearest' })
  }, [active, loaded])
  // The row whose menu is open (a right click), and where it hangs from.
  const [menu, setMenu] = useState<{ row: SessionRow; at: { current: HTMLElement | null } } | null>(null)

  const sessionRow = (row: SessionRow) => {
    const note = rowNote(row)
    const about = listed([rowAgent(row, customs), row.delegatedBy ? t('row.delegatedBy', { from: row.delegatedBy }) : ''])
    const call = needsAnswer(row.state) || needsLook(row.state) || (row.state === 'done' && !!note)
    // A session at rest that was seen says only its agent; the line is short.
    const word = row.state === 'idle' ? '' : note && STATE_WORD[row.state] ? t(STATE_WORD[row.state]!) : rowStateText(row)
    // What it asks, why it stopped or what it answered comes right after the word; else how it goes and in which agent.
    const under = call ? note : listed([note, about])
    return (
      <button
        key={row.key}
        type="button"
        className={cx('row session-row', active === row.key && 'on')}
        data-state={row.state}
        aria-current={active === row.key ? 'page' : undefined}
        title={[row.title, about, note, row.apart ? t('work.apart') : '', homeShort(row.cwd)].filter(Boolean).join('\n')}
        onClick={() => onOpenRow(row)}
        onContextMenu={event => {
          event.preventDefault()
          setMenu({ row, at: { current: event.currentTarget } })
        }}
        onKeyDown={event => {
          if (event.key === 'F2' && row.session) {
            event.preventDefault()
            onRenameRow(row)
          }
        }}
      >
        <span className="state-dot" aria-hidden="true" />
        <span className="session-text">
          <span className="session-title">{row.title}</span>
          {(word || about || note) && (
            <span className="session-sub">
              {word && <span className="session-word">{word}</span>}
              {word && under ? (call ? colon() : comma()) : ''}
              {under}
            </span>
          )}
        </span>
      </button>
    )
  }

  return (
    <aside className="sidebar" hidden={hiddenForSettings}>
      <div className="side-brand">
        <BrandMark />
        <span>Switchboard</span>
      </div>
      <div className="side-top">
        <Button className="side-new" onClick={() => onNew()}>
          <Icon name="plus" size="sm" />
          <span className="side-label">{t('side.new')}</span>
          <kbd>{chord('N')}</kbd>
        </Button>
        <button type="button" className={cx('row side-item', active === 'home' && 'on')} aria-current={active === 'home' ? 'page' : undefined} onClick={onHome}>
          <Icon name="home" size="sm" />
          <span className="side-label">{t('rail.home')}</span>
        </button>
        <button type="button" className="row side-item" onClick={onSearch}>
          <Icon name="search" size="sm" />
          <span className="side-label">{t('top.search')}</span>
          <kbd>{chord('K')}</kbd>
        </button>
      </div>
      {/* The lamp: always the same height, so nothing under it moves as questions come and go. */}
      <button type="button" className={cx('side-lamp', waiting.count > 0 && 'lit')} disabled={waiting.count === 0} title={waiting.count > 0 ? t('side.lampTitle') : undefined} onClick={onNextWaiting}>
        <span className="state-dot" data-state={waiting.count > 0 ? 'question' : 'idle'} aria-hidden="true" />
        <span className="session-text">
          <span className="lamp-head">
            {waiting.count > 0 ? t('home.toAnswer', { n: waiting.count }) : loaded ? t('side.nothingWaits') : connected === false ? t('side.connecting') : ''}
            {waiting.count > 0 && <kbd>{chord('J')}</kbd>}
          </span>
          {waiting.first && (
            <span className="session-sub">
              {labelled(waiting.first.where, waiting.first.what)}
            </span>
          )}
        </span>
      </button>

      <div className="side-projects" ref={list}>
        <ProjectList
          projects={projects}
          hidden={hidden}
          hiddenPending={hiddenPending}
          folders={folders}
          onAddProject={onAddProject}
          onShell={onShell}
          update={update}
          renderRows={p => {
            const list = byProject.get(p.name) ?? []
            if (list.length > 0) return list.map(sessionRow)
            return (
              <button type="button" className="row side-empty" onClick={() => onNew(p.cwd)}>
                <Icon name="plus" size="sm" />
                <span>{t('side.new')}</span>
              </button>
            )
          }}
          renderAdd={p => <IconButton icon="plus" size="sm" className="row-more" label={t('side.newSession', { project: p.name })} onClick={() => onNew(p.cwd)} />}
        />
        {elsewhere.length > 0 && (
          <section aria-labelledby="side-elsewhere">
            <h2 id="side-elsewhere" className="side-group">
              {t('side.elsewhere')}
            </h2>
            <div className="project-sessions">{elsewhere.map(sessionRow)}</div>
          </section>
        )}
      </div>
      {menu && (
        <Menu label={menu.row.title} within={menu.at} onClose={() => setMenu(null)}>
          {menu.row.session && <MenuItem onSelect={() => onRenameRow(menu.row)}>{t('session.rename')}</MenuItem>}
          <MenuItem onSelect={() => void window.ide.openFolder(menu.row.cwd)}>{t('session.openFolder')}</MenuItem>
          {menu.row.term && (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => onCloseRow(menu.row)}>{t('session.closeTerm')}</MenuItem>
            </>
          )}
        </Menu>
      )}

      <nav className="side-nav" aria-label={t('side.screens')}>
        {nav.map(item => (
          <button key={item.key} type="button" className={cx('side-tile', item.on && 'on')} aria-current={item.on ? 'page' : undefined} onClick={item.onOpen}>
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      {footer}
    </aside>
  )
}
