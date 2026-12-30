import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Approval, BridgeState, CommandKind, Question, TermInfo } from '../../shared/types'
import { Palette, type PaletteItem } from './Palette'
import { DECISION_KEYS_KEY, QuestionCard } from './QuestionCard'
import { TaskView } from './TaskView'
import { StatusFooter } from './TopBar'
import { queueOf, reachOf, resumable, taskFacts, type Attention } from './model'
import { DebugPage } from './pages/DebugPage'
import { BROWSER_LAN_KEY } from './agentBrowser'
import { DebugPanel, DirectInput } from './pages/DebugPanel'
import { GalleryPage } from './pages/GalleryPage'
import { HomePage } from './pages/HomePage'
import { LinearPage } from './pages/LinearPage'
import { OfflinePage, ProblemLine, type Problem } from './pages/OfflinePage'
import { RecordsPage } from './pages/RecordsPage'
import { RoutinesPage } from './pages/RoutinesPage'
import { FIRST_SECTION, SettingsNav, SettingsPage, sectionOf } from './pages/SettingsPage'
import { HIDDEN_KEY, REMOVED_KEY, hiddenProjects, isRunning, removedProjects, stillRemoved, nameForFolder, pickSession, projectFolders, projectOfCwd, projectsOf, savedProjects } from '../../shared/projects'
import { SHOW_TERMINAL, TerminalStage, agentChoices, useTerminals } from './Dock'
import { Toast, ToastProvider, useToastList } from './parts'
import { Button, Notice, Page } from './ui'
import { resendLeft, waitingIds } from './outbox'
import { sessionName } from '../../shared/sessionName'
import { stalledSessions } from '../../shared/stall'
import { limitedUntil } from '../../shared/limit'
import { CUSTOM_AGENTS_KEY, SHOW_OTHER_AGENTS_KEY, agentLabel, agentTags, customAgents, showOtherAgents } from '../../shared/agents'
import { HOME, isRecord, tabKey, type Tab } from './tabs'
import { DEFAULT_THEME, applyTheme, lastTheme, systemDark, themeOf, watchSystemDark } from './theme'
import { flipTheme, isLight } from './taskInfo'
import { installSettingSaver, postSetting, saveSetting, settle, withPending, type Pending } from './settings'
import { approvalQuestion, listed, LOCALE_TAG, resolveLang, setLang, stageLabel, t } from '../../shared/i18n'
import { waitCount, waitParts } from './waiting'
import { MAC, isHelpKey, isNewKey, isNextKey, isPaletteKey, isSettingsKey, sessionNumber } from './shortcuts'
import { CloseDialog, LoopDialog, OPEN_SETTINGS, RenameDialog, ShortcutHelp } from './flows'
import { nextWaiting, sessionRows, termKey, type SessionRow } from './sessions'
import { Sidebar, rowAgent, rowNote, rowStateText, type NavItem } from './Sidebar'
import { SessionView } from './SessionView'
import { INSTALL_AGENT, StartDialog, homeShort, type StartAnswer } from './StartBox'
import { useSeen } from './seen'
import { removeWorkFolder } from './WorkFolders'
import { WORK_FOLDERS_KEY, homeOf, workFolders, type WorkFolder } from '../../shared/workFolders'
import { Incoming } from './Incoming'

const EMPTY: BridgeState = {
  sessions: [],
  live: [],
  tasks: [],
  questions: [],
  answeredCount: 0,
  events: [],
  nodes: [],
  archived: [],
  agents: [],
  commands: [],
  settings: {},
}

// What the main area shows: home, one session (its sidebar row's key), or another screen.
type Route = Tab | { kind: 'session'; key: string }
const ROUTE_KEY = 'claude-ide:route'
const LAST_DARK_KEY = 'claude-ide:last-dark-theme'

// The component gallery is for building the IDE: shown in development or when the settings ask for it.
export function devMenuShown(settings: Record<string, unknown>): boolean {
  return import.meta.env.DEV || settings.devMenu === true
}

function loadRoute(): Route {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? 'null')
    return saved && typeof saved === 'object' && typeof (saved as Route).kind === 'string' ? (saved as Route) : HOME
  } catch {
    return HOME
  }
}

// A shortcut as this system writes it.
const chord = (key: string) => (MAC ? `⌘${key}` : `Ctrl+${key}`)

const routeKey = (route: Route): string => (route.kind === 'session' ? route.key : tabKey(route))

export function App() {
  const [bridgeState, setState] = useState<BridgeState>(EMPTY)
  // Settings writes still on their way to the bridge, shown at once (settings.ts).
  const [unsaved, setUnsaved] = useState<Pending>({})
  const pendingRef = useRef<Pending>({})
  const state = useMemo(
    () => (Object.keys(unsaved).length === 0 ? bridgeState : { ...bridgeState, settings: withPending(bridgeState.settings, unsaved) }),
    [bridgeState, unsaved],
  )
  const stateRef = useRef(state)
  stateRef.current = state
  const [loaded, setLoaded] = useState(false)
  // null until the first check, so the app never flashes the disconnected notice on start.
  const [connected, setConnected] = useState<boolean | null>(null)
  // The bridge stays down: after a while, why (the log's last line), with a way to open the log.
  const [problem, setProblem] = useState<Problem | null>(null)
  useEffect(() => {
    if (connected !== false) {
      setProblem(null)
      return
    }
    const timer = setInterval(() => void window.ide.bridgeProblem().then(setProblem), 15_000)
    return () => clearInterval(timer)
  }, [connected])
  // Answers an earlier run kept in the outbox but never sent (a forced quit): they go once the
  // bridge answers. One it already has (409) or no longer knows (404) is done with too.
  useEffect(() => {
    if (!connected) return
    void resendLeft(async (id, draft) => {
      const reply = await window.ide.answer(id, draft.choice, draft.memo)
      return reply.ok || reply.status === 409 || reply.status === 404
    })
  }, [connected])
  const [route, setRoute] = useState<Route>(loadRoute)
  const [palette, setPalette] = useState(false)
  const { toasts, show: toast, dismiss } = useToastList()
  const [live, setLive] = useState(true)
  const liveRef = useRef(true)
  // The notification click arrives through an effect that runs once; the ref keeps it calling the latest openQuestion.
  const openQuestionRef = useRef<(id: number) => void>(() => undefined)
  const openSessionRef = useRef<(id: string) => void>(() => undefined)
  // Feature area: UI language. Set before the children render, so one render redraws every string.
  const lang = resolveLang(state.settings.lang, navigator.language)
  setLang(lang)
  useEffect(() => {
    document.documentElement.lang = LOCALE_TAG[lang]
  }, [lang])
  const NO_SESSION = t('app.noSession')
  const toggleLive = () => {
    liveRef.current = !live
    setLive(!live)
    if (!live) void refresh()
  }

  // Busy sessions send many changes a second: one read at a time, and one more after it for
  // whatever came in meanwhile, instead of a full read and redraw for each.
  const reading = useRef(false)
  const readAgain = useRef(false)
  const refresh = useCallback(async () => {
    if (reading.current) {
      readAgain.current = true
      return
    }
    reading.current = true
    try {
      do {
        readAgain.current = false
        const next = await window.ide.state()
        if (next) {
          setState(next)
          setLoaded(true)
        }
      } while (readAgain.current)
    } finally {
      reading.current = false
    }
  }, [])

  // A settings write reads the settings back whether or not Live is paused: a paused screen keeps
  // its tasks and questions as they were, and takes only the new settings.
  const readSettings = useCallback(async () => {
    const next = await window.ide.state()
    if (!next) return
    setState(current => (liveRef.current ? next : { ...current, settings: next.settings }))
    setLoaded(true)
  }, [])
  const writeSetting = useCallback(
    async (key: string, value: unknown) => {
      pendingRef.current = { ...pendingRef.current, [key]: value }
      setUnsaved(pendingRef.current)
      const reply = await postSetting(key, value)
      if (reply.ok) await readSettings()
      pendingRef.current = settle(pendingRef.current, key, value)
      setUnsaved(pendingRef.current)
      return reply
    },
    [readSettings],
  )
  useEffect(() => {
    installSettingSaver(writeSetting)
    return () => installSettingSaver(null)
  }, [writeSetting])
  // A change built on the latest value of a setting, writes still on their way included, so two
  // quick changes in a row both stay.
  const updateSetting = useCallback(
    (key: string, change: (current: unknown) => unknown) => {
      const current = key in pendingRef.current ? pendingRef.current[key] : stateRef.current.settings[key]
      return writeSetting(key, change(current))
    },
    [writeSetting],
  )

  useEffect(() => {
    void refresh()
    void window.ide.connected().then(setConnected)
    const offChange = window.ide.onChange(() => {
      if (liveRef.current) void refresh()
    })
    const offConnection = window.ide.onConnection(setConnected)
    const offNotify = window.ide.onNotifyOpen(id => openQuestionRef.current(id))
    const offSession = window.ide.onNotifySession(id => openSessionRef.current(id))
    return () => {
      offNotify()
      offSession()
      offChange()
      offConnection()
    }
  }, [refresh])

  useEffect(() => {
    try {
      localStorage.setItem(ROUTE_KEY, JSON.stringify(route))
    } catch {
      // per-viewer convenience only
    }
  }, [route])

  // The theme: the saved one, else the default in the system's light or dark. Until the settings
  // are read it is the one of the last run (main.tsx), so the first frames do not change colour.
  const [dark, setDark] = useState(systemDark)
  useEffect(() => watchSystemDark(setDark), [])
  const theme = loaded ? themeOf(state.settings.theme, dark) : lastTheme()
  useEffect(() => {
    if (loaded) applyTheme(theme)
  }, [loaded, theme])

  // The new-session dialog, for a folder when it was opened from a project.
  const [starting, setStarting] = useState<{ cwd?: string } | null>(null)
  const goNextRef = useRef<() => void>(() => undefined)
  // The shortcut list (? or ⌘/); shortcuts.ts names every key the app listens for.
  const [help, setHelp] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const n = sessionNumber(event)
      if (isPaletteKey(event)) {
        event.preventDefault()
        setPalette(open => !open)
      } else if (isNewKey(event)) {
        event.preventDefault()
        setPalette(false)
        setHelp(false)
        setStarting(open => open ?? {})
      } else if (isNextKey(event)) {
        event.preventDefault()
        goNextRef.current()
      } else if (n) {
        event.preventDefault()
        // In the order the sidebar shows them, folded projects left out.
        document.querySelectorAll<HTMLButtonElement>('.sidebar .session-row')[n - 1]?.click()
      } else if (isSettingsKey(event)) {
        event.preventDefault()
        setPalette(false)
        setHelp(false)
        setRoute({ kind: 'settings' })
      } else if (isHelpKey(event) && !event.defaultPrevented) {
        event.preventDefault()
        setHelp(open => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const open = useCallback((tab: Route) => setRoute(tab), [])
  // The settings screen shows one section at a time (SettingsPage); its menu takes the sidebar's
  // place, and going back returns to the screen settings were opened from.
  const [settingsAt, setSettingsAt] = useState(FIRST_SECTION)
  const beforeSettings = useRef<Route>(HOME)
  useEffect(() => {
    if (route.kind !== 'settings') beforeSettings.current = route
  }, [route])
  const openSettingsAt = useCallback(
    (id: string) => {
      setSettingsAt(sectionOf(id))
      open({ kind: 'settings' })
    },
    [open],
  )
  useEffect(() => {
    const go = (event: Event) => openSettingsAt(String((event as CustomEvent<string>).detail))
    window.addEventListener(OPEN_SETTINGS, go)
    return () => window.removeEventListener(OPEN_SETTINGS, go)
  }, [openSettingsAt])

  const saved = useMemo(() => savedProjects(state.settings.projects), [state.settings.projects])
  // The sessions' own work folders; one just made is known here before the setting comes back.
  const [justMade, setJustMade] = useState<WorkFolder | null>(null)
  const apart = useMemo(() => {
    const list = workFolders(state.settings[WORK_FOLDERS_KEY])
    return justMade && !list.some(f => f.path === justMade.path) ? [...list, justMade] : list
  }, [state.settings, justMade])
  const apartRef = useRef(apart)
  apartRef.current = apart
  // Every project, for names and folders; the sidebar leaves out the ones taken off the list.
  const allProjects = useMemo(() => projectsOf(state, saved), [state, saved])
  const hidden = useMemo(() => hiddenProjects(state.settings[HIDDEN_KEY]), [state.settings])
  const removed = useMemo(() => stillRemoved(state, removedProjects(state.settings[REMOVED_KEY])), [state])
  // By name, so a project keeps its place in the sidebar however its sessions come and go.
  const projects = useMemo(
    () => allProjects.filter(p => !hidden.includes(p.name) && !removed.has(p.name)).sort((a, b) => a.name.localeCompare(b.name)),
    [allProjects, hidden, removed],
  )
  const hiddenPending = useMemo(() => Object.fromEntries(allProjects.filter(p => hidden.includes(p.name)).map(p => [p.name, p.pending])), [allProjects, hidden])
  const folders = useMemo(() => projectFolders(state.settings.projectFolders), [state.settings])
  // Feature area: agent CLIs other than Claude Code. Badges by session, and the person's own CLIs.
  const customs = useMemo(() => customAgents(state.settings[CUSTOM_AGENTS_KEY]), [state.settings])
  const tags = useMemo(() => agentTags(state.sessions, customs), [state.sessions, customs])

  // A folder a terminal opened in becomes a project of its own in the sidebar.
  const addProject = useCallback(
    async (cwd: string) => {
      // A folder taken off the list comes back when it is added again.
      const name = nameForFolder(allProjects, cwd)
      if (hidden.includes(name)) await updateSetting(HIDDEN_KEY, current => hiddenProjects(current).filter(h => h !== name))
      if (removed.has(name)) await updateSetting(REMOVED_KEY, current => Object.fromEntries(Object.entries(removedProjects(current)).filter(([n]) => n !== name)))
      if (saved.some(p => p.cwd === cwd)) return
      await updateSetting('projects', current => {
        const list = savedProjects(current)
        return list.some(p => p.cwd === cwd) ? list : [...list, { name, cwd }]
      })
    },
    [saved, allProjects, hidden, removed, updateSetting],
  )
  const pickProject = async () => {
    const cwd = await window.ide.pickFolder()
    if (cwd) await addProject(cwd)
    return cwd
  }

  // The app's terminals. One just opened (+, resume, a ccr slot) shows at once.
  const routeRef = useRef(route)
  routeRef.current = route
  const rowsRef = useRef<SessionRow[]>([])
  const terminals = useTerminals({
    onFolder: cwd => void addProject(homeOf(apartRef.current, cwd)),
    onOpened: (term: TermInfo) => setRoute({ kind: 'session', key: termKey(term.id) }),
    slotFolder: () => {
      const current = routeRef.current
      return current.kind === 'session' ? (rowsRef.current.find(r => r.key === current.key)?.cwd ?? null) : null
    },
  })
  useEffect(() => {
    if (terminals.error) toast(terminals.error, 'bad')
  }, [terminals.error, toast])
  // The task view's "go to terminal" shows that terminal's session.
  useEffect(() => {
    const show = (event: Event) => setRoute({ kind: 'session', key: termKey(String((event as CustomEvent<string>).detail)) })
    window.addEventListener(SHOW_TERMINAL, show)
    return () => window.removeEventListener(SHOW_TERMINAL, show)
  }, [])

  // The command that installs a CLI, left at a terminal's prompt in the home folder: the person
  // reads it and presses Enter.
  const openIn = terminals.openIn
  useEffect(() => {
    const install = (event: Event) => {
      const { label, command } = (event as CustomEvent<{ label: string; command: string }>).detail
      void openIn('~', 'shell', { title: t('start.installing', { label }), prompt: command })
    }
    window.addEventListener(INSTALL_AGENT, install)
    return () => window.removeEventListener(INSTALL_AGENT, install)
  }, [openIn])

  // A stall is time passing without events, so the check runs on a clock as well.
  const [clockNow, setClockNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const stalled = useMemo(
    () => new Set(stalledSessions(state.activity ?? {}, state.live ?? [], clockNow)),
    [state.activity, state.live, clockNow],
  )
  const limited = useMemo(
    () => new Set(state.sessions.filter(s => limitedUntil(s.usage, s.last_seen, clockNow) !== null).map(s => s.id)),
    [state.sessions, clockNow],
  )
  // Counted once per bridge state, not once per task on every render (model.ts taskFacts).
  const facts = useMemo(
    () => taskFacts({ tasks: state.tasks, questions: state.questions, nodes: state.nodes, sessions: state.sessions, live: state.live }, stalled, limited, isRunning),
    [state.tasks, state.questions, state.nodes, state.sessions, state.live, stalled, limited],
  )
  const attentionOfTask = (task: BridgeState['tasks'][number]): Attention | null => facts.get(task.id)?.attention ?? null
  const { seen, look } = useSeen()
  // The sidebar's rows (sessions.ts): every app terminal and every session that still matters.
  const rows = useMemo(
    () =>
      sessionRows({
        sessions: state.sessions,
        live: state.live ?? [],
        tasks: state.tasks,
        questions: state.questions,
        approvals: state.approvals ?? [],
        terms: terminals.terms,
        stalled,
        limited,
        projectOf: (cwd, fallback) => projectOfCwd(allProjects, homeOf(apart, cwd)) ?? fallback,
        folders: apart,
        delegations: state.delegations ?? [],
        activity: state.activity,
        finished: state.finished,
        goesOn: state.goesOn,
        seen,
      }),
    [state.sessions, state.live, state.tasks, state.questions, state.approvals, terminals.terms, stalled, limited, allProjects, apart, state.delegations, state.activity, state.finished, state.goesOn, seen],
  )
  rowsRef.current = rows
  // The one count of what waits for the person (waiting.ts): the sidebar's lamp and the palette.
  const wait = waitCount(state, attentionOfTask, rows.filter(r => r.state === 'asking').length)
  const reachOfQuestion = (q: Question) => reachOf(state.sessions.find(s => s.id === q.session_id), state.live ?? [])
  // A gone Claude session to open again; none while the bridge is away, as every session looks gone then.
  const resumeOf = (sessionId: string) => {
    const session = state.sessions.find(s => s.id === sessionId)
    return connected && resumable(session, state.live ?? []) ? session : undefined
  }
  const rowOfSession = (sessionId: string) => rows.find(r => r.session?.id === sessionId)
  const openRow = (row: SessionRow) => setRoute({ kind: 'session', key: row.key })
  // A question opens in its session when the sidebar has one, else on its own.
  const openQuestion = (id: number) => {
    const q = state.questions.find(one => one.id === id)
    const row = q ? rowOfSession(q.session_id) : undefined
    setRoute(row ? { kind: 'session', key: row.key } : { kind: 'question', id })
  }
  openQuestionRef.current = openQuestion
  openSessionRef.current = id => {
    const row = rowOfSession(id)
    if (row) openRow(row)
  }
  const openTask = (id: number) => open({ kind: 'task', id })
  // Reports, syncs and Linear sends go to the session in view, else the newest one.
  const viewRow = route.kind === 'session' ? rows.find(r => r.key === route.key) : undefined
  // What is on screen while the window has focus has been seen: marked before it is drawn, so a turn
  // that ends under the person's eyes never lights as something new.
  const viewId = viewRow?.session?.id
  const viewSince = viewRow?.since
  useLayoutEffect(() => {
    if (!viewId) return
    const mark = () => document.hasFocus() && look(viewId, Date.now())
    mark()
    window.addEventListener('focus', mark)
    return () => window.removeEventListener('focus', mark)
  }, [viewId, viewSince, look])
  const latestSession = useMemo(() => viewRow?.session ?? pickSession(state.sessions, null), [viewRow, state.sessions])
  // What the person knows it by.
  const sessionHint = latestSession ? sessionName(latestSession) || latestSession.project : undefined
  const showDev = devMenuShown(state.settings)
  // Linear comes through Orca's CLI; without Orca the screen could only show an error.
  const [linearOk, setLinearOk] = useState(false)
  useEffect(() => {
    void window.ide.linearAvailable?.().then(setLinearOk, () => setLinearOk(false))
  }, [])

  const command = useCallback(
    async (kind: CommandKind, payload: Record<string, unknown> = {}, sessionId = latestSession?.id) => {
      if (!sessionId) return toast(NO_SESSION, 'bad')
      const reply = await window.ide.command(sessionId, kind, payload)
      if (!reply.ok) toast(t('app.requestFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
      return reply.ok
    },
    [latestSession, toast, NO_SESSION],
  )
  const ask = async (kind: 'report' | 'sync') => {
    if ((await command(kind)) && sessionHint) toast(t(kind === 'report' ? 'app.askedReport' : 'app.askedSync', { name: sessionHint }))
  }
  const answerApproval = async (a: Approval, decision: 'allow' | 'deny' | 'terminal', note?: string) => {
    const reply = await window.ide.approve(a.id, decision, note)
    if (!reply.ok) toast(t('approval.answerFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
  }
  const startSession = async ({ cwd, choice, text, apart: alone }: StartAnswer) => {
    if (choice.warn) toast(choice.warn, 'info')
    if (choice.kind !== state.settings.defaultAgent) void saveSetting('defaultAgent', choice.kind)
    const own = alone ? await window.ide.workMake(cwd, text) : null
    if (own && 'error' in own) {
      toast(own.error, 'bad')
      return false
    }
    if (own) {
      setJustMade(own.folder)
      apartRef.current = [...apartRef.current, own.folder]
    }
    const made = await terminals.openIn(own ? own.at : cwd, choice.kind, text ? { prompt: text } : {})
    if (made) setStarting(null)
    else if (own) void window.ide.workRemove(own.folder.path, false)
    return made !== null
  }
  const openShell = (cwd: string) => {
    setStarting(null)
    void terminals.openIn(cwd, 'shell')
  }
  // The next session that waits, from the one in view on (⌘J and the sidebar's lamp).
  const goNext = () => {
    const next = nextWaiting(rows, route.kind === 'session' ? route.key : null)
    if (next) openRow(next)
    else if (wait.answers > 0) open(HOME)
    else toast(t('side.nothingWaits'), 'info')
  }
  goNextRef.current = goNext
  const [renaming, setRenaming] = useState<SessionRow | null>(null)
  const [looping, setLooping] = useState<{ sessionId: string; cwd: string } | null>(null)
  const renameSession = async (row: SessionRow, name: string) => {
    if (!row.session) return
    const reply = await window.ide.renameSession(row.session.id, name)
    if (!reply.ok) toast(t('session.renameFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
  }
  // Closing a terminal ends what runs in it: a running agent's asks first, by the session's name.
  const [closing, setClosing] = useState<SessionRow | null>(null)
  const closeTerm = (id: string) => void terminals.close(id).then(() => setRoute(current => (current.kind === 'session' && current.key === termKey(id) ? HOME : current)))
  // The work folder of its own a session leaves behind, unless another session is in it too.
  const folderToAsk = (row: SessionRow) => (row.apart && !rows.some(r => r.key !== row.key && r.apart?.path === row.apart!.path) ? row.apart : undefined)
  const askClose = (row: SessionRow) => {
    if (!row.term) return
    // An agent that still asks whether to trust the folder has done nothing yet.
    const runs = row.term.alive && row.agent !== 'shell' && row.term.asking !== 'trust'
    if (runs || folderToAsk(row)) setClosing(row)
    else closeTerm(row.term.id)
  }

  // Only the done tasks; the label counts the same tasks.
  const archiveDone = useCallback(async () => {
    const reply = await window.ide.bridge('POST', '/tasks/archive-done', {})
    if (!reply.ok) return toast(t('app.archiveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    toast(t('app.archivedDone', { n: Number(reply.json.count ?? 0) }))
  }, [toast])
  const restore = async (id: number) => {
    const reply = await window.ide.bridge('POST', `/tasks/${id}/restore`)
    toast(reply.ok ? t('app.restored') : t('app.restoreFailed', { error: String(reply.json.error ?? reply.status) }), reply.ok ? 'good' : 'bad')
  }

  const doneCount = state.tasks.filter(task => task.stage === '완료').length
  // Never connected yet: the empty lists say nothing about the data, so they say so.
  const offline = connected === false && !loaded
  const choices = agentChoices(terminals.found, customs, showOtherAgents(state.settings[SHOW_OTHER_AGENTS_KEY]), typeof state.settings.defaultAgent === 'string' ? state.settings.defaultAgent : undefined)
  // Where a new session can open: every project on the list, the one worked in last first.
  const start = {
    folders: projects.filter(p => p.cwd).sort((a, b) => b.active - a.active).map(p => ({ name: p.name, cwd: p.cwd, busy: rows.some(r => r.cwd === p.cwd && r.state === 'working') })),
    choices,
    onPickFolder: pickProject,
    onStart: startSession,
    onShell: openShell,
  }
  const flip = () => {
    let lastDark: string | undefined
    try {
      lastDark = localStorage.getItem(LAST_DARK_KEY) ?? undefined
      const next = flipTheme(theme, lastDark, DEFAULT_THEME)
      localStorage.setItem(LAST_DARK_KEY, next.lastDark)
    } catch {
      // per-viewer convenience only
    }
    void saveSetting('theme', flipTheme(theme, lastDark, DEFAULT_THEME).theme)
  }

  // The other screens, at the bottom of the sidebar and in the palette.
  const nav: NavItem[] = [
    { icon: 'browser' as const, label: t('rail.debug'), key: 'debug', on: route.kind === 'debug', onOpen: () => open({ kind: 'debug' }) },
    { icon: 'clock' as const, label: t('rail.routines'), key: 'routines', on: route.kind === 'routines', onOpen: () => open({ kind: 'routines' }) },
    { icon: 'history' as const, label: t('rail.records'), key: 'records', on: isRecord(route.kind), onOpen: () => open({ kind: 'sessions' }) },
    ...(linearOk ? [{ icon: 'linear' as const, label: 'Linear', key: 'linear', on: route.kind === 'linear', onOpen: () => open({ kind: 'linear' }) }] : []),
    ...(showDev ? [{ icon: 'gallery' as const, label: t('rail.gallery'), key: 'gallery', on: route.kind === 'gallery', onOpen: () => open({ kind: 'gallery' }) }] : []),
    { icon: 'settings' as const, label: t('rail.settings'), key: 'settings', on: false, onOpen: () => open({ kind: 'settings' }) },
  ]

  // Built only while the palette is open; a busy bridge redraws the app many times a second.
  const paletteItems = (): PaletteItem[] => [
    { id: 'n-new', group: t('palette.groupAction'), label: t('side.new'), hint: chord('N'), run: () => setStarting({}) },
    { id: 'n-next', group: t('palette.groupAction'), label: t('palette.next'), hint: chord('J'), disabled: wait.answers === 0 ? t('side.nothingWaits') : undefined, run: goNext },
    ...rows.map(row => ({ id: `s${row.key}`, group: t('palette.groupSession'), label: row.title, hint: listed([rowStateText(row), row.project, rowAgent(row, customs)]), run: () => openRow(row) })),
    ...state.questions
      .filter(q => q.status !== 'answered')
      .map(q => ({ id: `q${q.id}`, group: t('palette.groupQuestion'), label: q.question, hint: t(q.status === 'pending' ? 'palette.qPending' : 'palette.qHeld'), run: () => openQuestion(q.id) })),
    ...projects.filter(p => p.cwd).map(p => ({ id: `n${p.name}`, group: t('palette.groupProject'), label: t('palette.newIn', { name: p.name }), hint: homeShort(p.cwd), run: () => setStarting({ cwd: p.cwd }) })),
    { id: 'p-home', group: t('palette.groupScreen'), label: t('rail.home'), hint: waitParts(wait), run: () => open(HOME) },
    ...nav.map(item => ({ id: `p${item.key}`, group: t('palette.groupScreen'), label: item.label, run: item.onOpen })),
    { id: 'p-keys', group: t('palette.groupScreen'), label: t('keys.title'), hint: '?', run: () => setHelp(true) },
    ...state.tasks.map(task => ({ id: `t${task.id}`, group: t('palette.groupTask'), label: task.title, hint: `${task.project}, ${stageLabel(task.stage)}`, run: () => openTask(task.id) })),
    ...state.questions
      .filter(q => q.status === 'answered')
      .map(q => ({ id: `q${q.id}`, group: t('palette.groupQuestion'), label: q.question, hint: t('palette.qAnswered'), run: () => openQuestion(q.id) })),
    { id: 'a-folder', group: t('palette.groupAction'), label: t('palette.addFolder'), run: () => void pickProject() },
    { id: 'a-light', group: t('palette.groupAction'), label: t(isLight(theme) ? 'top.toDark' : 'top.toLight'), run: flip },
    {
      id: 'a-archive',
      group: t('palette.groupAction'),
      label: t('palette.archiveDone'),
      hint: t('common.count', { n: doneCount }),
      disabled: doneCount === 0 ? t('palette.noDone') : undefined,
      run: () => void archiveDone(),
    },
    { id: 'a-live', group: t('palette.groupAction'), label: live ? t('palette.pauseLive') : t('palette.resumeLive'), run: toggleLive },
    { id: 'a-report', group: t('palette.groupAction'), label: t('palette.report'), hint: sessionHint, disabled: latestSession ? undefined : NO_SESSION, run: () => void ask('report') },
    {
      id: 'a-sync',
      group: t('palette.groupAction'),
      label: t('palette.sync'),
      hint: latestSession ? t('palette.syncHint', { session: sessionHint ?? '' }) : undefined,
      disabled: latestSession ? undefined : NO_SESSION,
      run: () => void ask('sync'),
    },
  ]

  const logTasks = useMemo(() => [...state.tasks, ...state.archived], [state.tasks, state.archived])
  const peersOf = (sessionId: string) =>
    state.sessions
      .filter(s => s.id !== sessionId && (state.live ?? []).includes(s.id))
      .map(s => {
        const task = state.tasks.find(one => one.session_id === s.id && isRunning(one))
        return { id: s.id, name: s.project, label: `${s.project}${s.agent && s.agent !== 'claude' ? ` (${s.agent})` : ''}${task ? `: ${task.title}` : ''}` }
      })
  // What waits first, for the sidebar's lamp: the oldest question, else permission ask, else a
  // terminal that asks something of its own.
  const firstWaiting = (): { where: string; what: string } | null => {
    const sending = waitingIds()
    const q = queueOf(state.questions).pending.find(one => !sending.has(one.id))
    if (q) return { where: rowOfSession(q.session_id)?.title ?? q.project, what: q.question }
    const a = (state.approvals ?? []).find(one => one.status === 'pending')
    if (a) return { where: rowOfSession(a.session_id)?.title ?? a.project, what: `${approvalQuestion(a.tool)} ${a.summary}` }
    const asking = rows.find(r => r.state === 'asking')
    return asking ? { where: asking.title, what: rowNote(asking) } : null
  }

  const renderPage = (page: Route) => {
    if (page.kind === 'session') {
      if (!viewRow) return null
      return (
        <SessionView
          key={viewRow.key}
          row={viewRow}
          customs={customs}
          nodes={viewRow.task ? state.nodes.filter(n => n.task_id === viewRow.task!.id) : []}
          events={state.events}
          reach={viewRow.session ? reachOf(viewRow.session, state.live ?? []) : 'unknown'}
          resume={viewRow.session && !viewRow.term ? resumeOf(viewRow.session.id) : undefined}
          peers={viewRow.session ? peersOf(viewRow.session.id) : []}
          left={viewRow.term ? terminals.left[viewRow.term.id] : undefined}
          keysAnywhere={state.settings[DECISION_KEYS_KEY] === true}
          onOpenTask={openTask}
          loop={viewRow.session ? state.loops?.[viewRow.session.id] : undefined}
          onLoop={() => viewRow.session && setLooping({ sessionId: viewRow.session.id, cwd: viewRow.session.cwd })}
          onRename={() => setRenaming(viewRow)}
          onClose={() => askClose(viewRow)}
          onLeftDone={() => viewRow.term && terminals.forget(viewRow.term.id)}
          onAnswerApproval={(a, decision, note) => void answerApproval(a, decision, note)}
        />
      )
    }
    if (page.kind === 'home')
      return (
        <HomePage
          state={state}
          rows={rows}
          customs={customs}
          start={start}
          resumeOf={resumeOf}
          peersOf={peersOf}
          onOpenRow={openRow}
          onCloseRow={askClose}
          onOpenQuestion={openQuestion}
          onOpenTask={openTask}
          onOpenRecords={() => open({ kind: 'sessions' })}
          onAnswerApproval={(a, decision, note) => void answerApproval(a, decision, note)}
        />
      )
    if (page.kind === 'task') {
      const task = state.tasks.find(one => one.id === page.id)
      if (!task) return null
      return (
        <TaskView
          key={task.id}
          task={task}
          agent={tags[task.session_id]}
          nodes={state.nodes.filter(n => n.task_id === task.id)}
          questions={state.questions}
          events={state.events}
          agents={state.agents.filter(a => a.session_id === task.session_id && a.task_title === task.title)}
          session={(state.live ?? []).includes(task.session_id) ? state.sessions.find(s => s.id === task.session_id) : undefined}
          resume={resumeOf(task.session_id)}
          onQuestion={openQuestion}
          onOpenSession={rowOfSession(task.session_id) ? () => openRow(rowOfSession(task.session_id)!) : undefined}
        />
      )
    }
    if (page.kind === 'question') {
      const q = state.questions.find(one => one.id === page.id)
      if (!q) return null
      const task = state.tasks.find(one => one.session_id === q.session_id && one.title === q.task_title)
      return (
        <Page title={t(q.status === 'answered' ? 'question.pageAnswered' : 'question.page')}>
          <QuestionCard
            key={q.id}
            q={q}
            from={listed([q.task_title, state.sessions.find(s => s.id === q.session_id)?.project ?? q.project, tags[q.session_id]?.label])}
            reach={reachOfQuestion(q)}
            resume={resumeOf(q.session_id)}
            peers={peersOf(q.session_id)}
            onDone={() => open(HOME)}
            onReopen={() => openQuestion(q.id)}
            onOpenTask={task ? () => openTask(task.id) : null}
            keysAnywhere={state.settings[DECISION_KEYS_KEY] === true}
          />
        </Page>
      )
    }
    if (page.kind === 'sessions' || page.kind === 'history' || page.kind === 'archive' || page.kind === 'log')
      return <RecordsPage kind={page.kind} state={state} tasks={logTasks} agents={tags} onPick={kind => open({ kind })} onOpenQuestion={openQuestion} onRestore={id => void restore(id)} />
    if (page.kind === 'routines') return <RoutinesPage routines={state.routines} runs={state.routineRuns} projects={allProjects} customs={customs} connected={connected === true} />
    if (page.kind === 'linear') return <LinearPage sessions={state.sessions} />
    if (page.kind === 'settings') return <SettingsPage section={settingsAt} settings={state.settings} theme={theme} />
    if (page.kind === 'gallery') return showDev ? <GalleryPage /> : null
    return null
  }

  // The task view lights the row of the session the task belongs to.
  const taskRow = route.kind === 'task' ? rowOfSession(state.tasks.find(one => one.id === route.id)?.session_id ?? '') : undefined
  const activeKey = route.kind === 'session' && !viewRow ? 'home' : (taskRow?.key ?? routeKey(route))
  const sessionMode = route.kind === 'session' && !!viewRow
  const watching = viewRow?.session?.id ?? null
  // Home lists every question, so nothing pops up there.
  const pendingAll = useMemo(() => queueOf(state.questions).pending, [state.questions])

  return (
    <ToastProvider value={toast}>
      <div className="shell">
        {route.kind === 'settings' && <SettingsNav current={settingsAt} onPick={setSettingsAt} onBack={() => open(beforeSettings.current)} />}
        <Sidebar
          hiddenForSettings={route.kind === 'settings'}
          rows={rows}
          projects={projects}
          hidden={hidden}
          hiddenPending={hiddenPending}
          folders={folders}
          customs={customs}
          active={activeKey}
          waiting={{ count: wait.answers, first: firstWaiting() }}
          loaded={loaded}
          connected={connected}
          nav={nav}
          onNew={cwd => setStarting({ cwd })}
          onHome={() => open(HOME)}
          onSearch={() => setPalette(true)}
          onNextWaiting={goNext}
          onOpenRow={openRow}
          onRenameRow={setRenaming}
          onCloseRow={askClose}
          onShell={openShell}
          onAddProject={() => void pickProject()}
          update={(key, change) => void updateSetting(key, change)}
          footer={
            <StatusFooter
              state={state}
              onReport={() => void ask('report')}
              onOpenUpdate={() => openSettingsAt('settings-update')}
            />
          }
        />

        <main className={`main ${sessionMode ? 'session-mode' : ''} ${route.kind === 'debug' ? 'browser-mode' : ''}`}>
          <div className="main-notices">
            {connected === true && !live && (
              <Notice
                tone="warn"
                bar
                action={
                  <Button size="sm" onClick={toggleLive}>
                    {t('app.resumeLive')}
                  </Button>
                }
              >
                {t('app.paused')}
              </Notice>
            )}
            {connected === false && !(offline && route.kind === 'home') && (
              <Notice tone="warn" bar title={t('app.disconnected')} action={problem && <ProblemLine problem={problem} />}>
                {t(problem ? 'app.offlineLong' : loaded ? 'app.disconnectedStale' : 'app.offline')}
              </Notice>
            )}
          </div>
          {/* The browser stays mounted so its page and comments survive switching screens. */}
          <DebugPage
            sessions={state.sessions}
            visible={route.kind === 'debug'}
            lan={state.settings[BROWSER_LAN_KEY] === true}
            onShow={() => open({ kind: 'debug' })}
            servers={<DebugPanel settings={state.settings} />}
            direct={<DirectInput sessions={state.sessions} />}
          />
          {/* Every terminal stays mounted too; the session view shows its own between its header and answers. */}
          <TerminalStage terms={terminals.terms} shown={sessionMode && viewRow?.term ? viewRow.term.id : null} themeKey={`${theme} ${lang}`} />
          {route.kind !== 'debug' && (offline && route.kind === 'home' ? <OfflinePage problem={problem} /> : renderPage(sessionMode || route.kind !== 'session' ? route : HOME))}
        </main>

        {palette && <Palette items={paletteItems()} onClose={() => setPalette(false)} />}
        {starting && <StartDialog {...start} folder={starting.cwd} onClose={() => setStarting(null)} />}
        {looping && (
          <LoopDialog
            cwd={looping.cwd}
            onStart={async (command, max) => {
              const reply = await window.ide.loopStart(looping.sessionId, command, max)
              return reply.ok ? null : (reply.error ?? '')
            }}
            onClose={() => setLooping(null)}
          />
        )}
        {renaming && <RenameDialog name={renaming.title} onRename={name => void renameSession(renaming, name)} onClose={() => setRenaming(null)} />}
        {closing && (
          <CloseDialog
            name={closing.title}
            working={closing.state === 'working'}
            ended={!closing.term?.alive}
            folder={folderToAsk(closing)}
            onClose={() => setClosing(null)}
            onConfirm={remove => {
              const folder = folderToAsk(closing)
              if (closing.term) closeTerm(closing.term.id)
              if (folder && remove !== 'no') void removeWorkFolder(folder.path, remove === 'force', toast)
            }}
          />
        )}
        {help && <ShortcutHelp keysAnywhere={state.settings[DECISION_KEYS_KEY] === true} onClose={() => setHelp(false)} />}
        <Incoming
          pending={pendingAll}
          ready={loaded}
          watching={watching}
          quiet={route.kind === 'home'}
          where={q => {
            const row = rowOfSession(q.session_id)
            return row ? `${row.title}, ${row.project}` : q.project
          }}
          onOpen={q => openQuestion(q.id)}
        />
        <Toast toasts={toasts} onDismiss={dismiss} />
      </div>
    </ToastProvider>
  )
}

