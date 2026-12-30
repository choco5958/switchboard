// Rows as the bridge's GET /state returns them.
import type { DevTarget } from './devtargets'
import type { Activity } from './stall'
import type { WorkFolder } from './workFolders'

export type Option = { key: string; label: string }

export type Session = {
  id: string
  project: string
  cwd: string
  started_at: number
  last_seen: number
  usage: string // JSON of SessionUsage below
  agent?: string // the agent CLI: 'claude', 'codex', 'custom-...' (src/shared/agents.ts)
  terminal?: string // the app terminal it runs in, '' when outside the app (in the renderer: its dock id, or 'closed')
  abilities?: string // what its client does beyond the tools, comma separated (bridge/server.ts ABILITIES); '' from before
  // What it is called (src/shared/sessionName.ts): by the person, by its CLI, by its first instruction.
  name?: string
  topic?: string
  asked?: string
  tracked?: number // 1: its folder was kept at the start, so what changed since can be shown
}

export type SessionUsage = {
  rateLimits?: { kind: string; percentUsed: number; resetsAt?: string }[]
  cost?: { totalUsd?: number }
  contextPercent?: number
  model?: string
  agentsRunning?: number
  ccrSlot?: number // the ccr account slot the session runs on, when ccr started it
}

export type Task = {
  id: number
  session_id: string
  project: string
  title: string
  stage: '요구' | '설계' | '작업' | '완료'
  status: '하는 중' | '대기' | '보관'
  now: string
  created_at: number
  updated_at: number
  why: string
  what: string
  result: string
  artifact: string
  tests: string
  branch: string
  number: number
  archived_at: number | null
  restored_at: number | null
  tracked?: number // 1: what changed in its folder since it was registered can be shown
}

export type ChangedFile = { path: string; from?: string; how: 'added' | 'deleted' | 'changed' | 'renamed'; added: number; removed: number; binary: boolean }
// base and now are git trees kept by the bridge (bridge/changes.ts); until: when a finished task ended.
export type TaskChanges = { top: string; base: string; now: string; since: number | null; until: number | null; files: ChangedFile[] }

export type Agent = {
  id: string
  session_id: string
  task_title: string
  node_key: string
  description: string
  type: string
  status: 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed' | 'paused' | 'stopped'
  created_at: number
  updated_at: number
}

export type CommandKind = 'pause' | 'resume' | 'stop' | 'message' | 'transcript' | 'report' | 'sync'

export type Command = {
  id: number
  session_id: string
  kind: CommandKind
  payload: string
  created_at: number
  done_at: number | null
}

export type Question = {
  id: number
  session_id: string
  project: string
  task_title: string
  question: string
  body: string
  options: string
  recommend: string
  reason: string
  status: 'pending' | 'answered' | 'held'
  choice: string | null
  memo: string | null
  created_at: number
  answered_at: number | null
  delivered: number
  turn_id: string
  forwarded_to?: string // the session the person handed it to, '' when none
  found?: number // 1: asked in the session's answer, found there and not posted by it
}

export type LogEvent = {
  id: number
  ts: number
  session_id: string
  project: string
  task_title: string
  kind: string
  text: string
}

export type GraphNode = {
  id: number
  task_id: number
  key: string
  title: string
  kind: '시험' | '확인' | '구현' | '검토' | '기타'
  owner: '작업자' | '검토자' | '사용자' | '오케스트레이터'
  stage: '요구' | '설계' | '작업' | '완료' | null
  status: '대기' | '지금' | '끝' | '실패'
  after: string
  round: number
  note: string
  updated_at: number
  worktree: string | null
  branch: string | null
}

export type BridgeState = {
  sessions: Session[]
  live?: string[] // sessions whose delivery stream is open now
  activity?: Record<string, Activity> // what each session's turn is doing (src/shared/stall.ts)
  // Sessions that are done and wait for nothing, with the first part of their last answer (bridge/server.ts finish).
  finished?: Record<string, { at: number; said: string; stopped?: boolean }>
  loops?: Record<string, Loop>
  goesOn?: string[] // sessions a usage limit cut off that go on by themselves once it lifts
  routines?: Routine[]
  approvals?: Approval[] // the newest 30 permission asks (bridge: POST /approvals)
  routineRuns?: RoutineRun[] // the newest 100
  delegations?: Delegation[] // the newest 50 (bridge/server.ts, the delegate tool)
  tasks: Task[]
  questions: Question[]
  answeredCount: number
  events: LogEvent[]
  nodes: GraphNode[]
  archived: Task[]
  agents: Agent[]
  commands: Command[]
  settings: Record<string, unknown>
}

export type LinearIssue = {
  id?: string
  identifier?: string
  title?: string
  url?: string
  description?: string
  state?: { name?: string } | string
  priority?: number
  assignee?: { name?: string } | string | null
  team?: { key?: string; name?: string } | string
}

export type WorktreeCheck = {
  exists: boolean
  changed: string[] // uncommitted paths
  unpushed: number // commits not on the upstream (or on the base when there is none)
  merged: boolean // branch reachable from the base branch
  base: string
  kept: string[] // ignored files that are only here (an .env of its own)
  loose: number // commits on a detached HEAD that no branch or tag holds
  users: string[] | null // programs whose current folder is in it; null when that could not be read
  unread: boolean // something above could not be read whole
}

export type Reply = { ok: boolean; status: number; json: Record<string, unknown> }

export type { DevTarget }

// A dev server as the main process sees it.
export type DevStatus = {
  id: string
  running: boolean // a process this app started is alive
  pid: number | null
  startedAt: number | null
  exitCode: number | null // of the last run, when it ended
  listening: boolean // something accepts connections on the port
  responding: boolean // an HTTP GET to the url answered
}

export type DevGit = { ok: boolean; branch: string; commit: string; subject: string; error: string }

export type DevResult = { ok: boolean; out: string }

// What a CLI's own menu asks (src/main/agentInput.ts menuAsks).
export type TermAsking = 'trust' | 'menu'

export type TermInfo = {
  id: string
  project: string
  cwd: string
  title: string
  claude: boolean
  alive: boolean
  exitCode: number | null
  agent?: string // an agent CLI other than Claude Code (src/shared/agents.ts)
  asking?: TermAsking // its screen shows a menu of the CLI's own that waits for the person
}

// How a terminal starts its agent: a past conversation to go on with, the account to run on, the
// ccr slot, the person's first instruction, and a name for it.
export type AgentStart = { slot?: number; resume?: string; account?: number; prompt?: string; title?: string }

// An agent's terminal that was open when the app last went down (src/main/lastTerminals.ts).
// `resume`: its conversation's id, or CONTINUE_LAST; `working`: it was in the middle of something.
export type LastTerminal = { id: string; cwd: string; agent: string; title: string; resume: string; working: boolean; at: number }

// A page some server on this computer shows (src/main/localPages.ts).
export type LocalPage = { url: string; title: string }

// "Until it passes" (src/main/untilPass.ts): the command a session is kept at until it passes.
// `tries`: how often its failure went to the session so far. `why` it gave up: after `max` tries, a
// try that changed nothing, or a session that is gone.
export type Loop = { command: string; max: number; tries: number; state: 'working' | 'checking' | 'passed' | 'gaveUp'; why?: 'max' | 'same' | 'gone' }

// What a session's own work folder holds (src/main/workFolders.ts), before it is removed.
export type WorkCheck = WorktreeCheck & { safe: boolean; ahead: number }

export type IdeApi = {
  state: () => Promise<BridgeState | null>
  answer: (id: number, choice: string, memo: string) => Promise<Reply>
  hold: (id: number) => Promise<Reply>
  forward: (id: number, to: string) => Promise<Reply> // hand a question to another session to answer
  approve: (id: number, decision: 'allow' | 'deny' | 'terminal', note?: string) => Promise<Reply> // note: words for the session with a deny
  connected: () => Promise<boolean>
  // Why the bridge is not up: the log's path and its last line (src/main/index.ts).
  bridgeProblem: () => Promise<{ log: string; last: string }>
  openBridgeLog: () => Promise<string>
  send: (sessionId: string, text: string, kind: string, taskTitle: string) => Promise<Reply>
  saveShot: (dataUrl: string) => Promise<string | null>
  command: (sessionId: string, kind: CommandKind, payload: Record<string, unknown>) => Promise<Reply>
  commandResult: (id: number) => Promise<Reply>
  bridge: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<Reply>
  linearList: (filter: string) => Promise<{ issues: LinearIssue[]; error?: string }>
  // Whether Orca's CLI, which carries the Linear connection, is on this computer.
  linearAvailable: () => Promise<boolean>
  checkWorktree: (path: string, branch: string) => Promise<WorktreeCheck>
  removeWorktree: (nodeId: number, path: string, force: boolean) => Promise<Reply>
  devStop: (id: string) => Promise<DevResult>
  devRestart: (target: DevTarget) => Promise<DevResult>
  devPull: (repo: string) => Promise<DevResult>
  devGit: (repo: string) => Promise<DevGit>
  devStatus: (target: DevTarget) => Promise<DevStatus>
  devLog: (id: string) => Promise<string[]>
  // The pages running on this computer now; `ports`: some to look at besides the usual ones.
  localPages: (ports: number[]) => Promise<LocalPage[]>
  onDevChange: (listener: (event: { id: string }) => void) => () => void
  onChange: (listener: (event: { type: string }) => void) => () => void
  onConnection: (listener: (connected: boolean) => void) => () => void
  onNotifyOpen: (listener: (questionId: number) => void) => () => void
  onNotifySession: (listener: (sessionId: string) => void) => () => void
  testNotice: () => Promise<boolean>
  // "Until it passes" for a session, and the commands its folder has to check itself with.
  loopStart: (sessionId: string, command: string, max: number) => Promise<{ ok: boolean; error?: string }>
  loopStop: (sessionId: string) => Promise<void>
  loopCommands: (cwd: string) => Promise<string[]>
  // The terminals open when the app last went down: the list, opening some again, putting it away.
  lastList: () => Promise<LastTerminal[]>
  lastOpen: (ids: string[]) => Promise<{ failed: string[] }>
  lastDrop: () => Promise<void>
  // A work folder of its own for a session: whether a folder can give one, making it (`at`: where
  // the session starts in it), what it holds, and removing it.
  workCan: (cwd: string) => Promise<{ ok: boolean; changed: number }>
  workMake: (cwd: string, text: string) => Promise<{ folder: WorkFolder; at: string } | { error: string }>
  workCheck: (path: string) => Promise<WorkCheck | null>
  workRemove: (path: string, force: boolean) => Promise<{ ok: boolean; error?: string; kept?: string }>
  termList: () => Promise<TermInfo[]>
  // account: the account to run on (src/shared/accounts.ts); left out, the first free one.
  termOpen: (cwd: string, claude: boolean, cols: number, rows: number, more?: AgentStart) => Promise<TermInfo | { error: string }>
  // Agent CLIs other than Claude Code: a terminal running one, and which ones are installed.
  termOpenAgent: (cwd: string, agentId: string, cols: number, rows: number, more?: AgentStart) => Promise<TermInfo | { error: string }>
  detectAgents: (force?: boolean) => Promise<AgentDetect>
  termBuffer: (id: string) => Promise<{ data: string; seq: number }>
  termWrite: (id: string, data: string) => void
  // Answers a CLI's "trust this folder" menu with yes; false when it has to be picked by hand.
  termTrust: (id: string) => Promise<boolean>
  termResize: (id: string, cols: number, rows: number) => void
  termClose: (id: string) => Promise<boolean>
  pickFolder: () => Promise<string | null>
  openFolder: (path: string) => Promise<string>
  // Whether the terminals keep running after the app quits (a terminal host runs them).
  termKeeps: () => Promise<boolean>
  onTermData: (listener: (event: { id: string; data: string; seq: number }) => void) => () => void
  onTermExit: (listener: (event: { id: string; exitCode: number }) => void) => () => void
  onTermAsking: (listener: (event: { id: string; asking: TermAsking | null }) => void) => () => void
  onTermPromptLeft: (listener: (event: { id?: string; text: string }) => void) => () => void
  onTermOpened: (listener: (term: TermInfo) => void) => () => void
  accountInfo: () => Promise<AccountInfo | null>
  measureAccounts: () => Promise<AccountInfo | null>
  // Feature area: several accounts per agent CLI (src/main/accounts.ts). add and login open a
  // terminal that signs in on the account.
  accountsList: () => Promise<AccountRow[]>
  accountsAdd: (agent: string) => Promise<TermInfo | { error: string }>
  accountsLogin: (agent: string, id: number) => Promise<TermInfo | { error: string }>
  accountsRename: (agent: string, id: number, name: string) => Promise<boolean>
  accountsRemove: (agent: string, id: number) => Promise<boolean>
  accountsSelect: (agent: string, id: number) => Promise<boolean>
  // Feature area: the app's own updates (src/main/updater.ts), for the settings page.
  updateStatus: () => Promise<UpdateStatus>
  updateCheck: () => Promise<UpdateStatus>
  updateInstall: () => Promise<void>
  onUpdateStatus: (listener: (status: UpdateStatus) => void) => () => void
  // Feature area: past Claude Code conversations on this computer (src/main/sessionHistory.ts).
  sessionHistory: (query: string) => Promise<PastSessions>
  renameSession: (sessionId: string, name: string) => Promise<Reply>
}

// One past Claude Code conversation, from its transcript. folder: the project folder name
// Claude Code made from the working directory; project: the working directory's own name.
// messages counts prompts and replies; approximate when only the ends of a long file were read.
// Work a session handed to another agent: who gave it, what runs it (session_id once it started).
export type Delegation = {
  id: number
  from_session: string
  agent: string
  project: string
  cwd: string
  status: 'waiting' | 'opened' | 'sent' | 'failed'
  session_id: string
  failure: string
  created_at: number
}

export type PastSession = {
  id: string
  agent: string // the CLI it was: 'claude', or a preset's id (agents.ts) that resumes by id
  cwd: string
  project: string
  folder: string
  branch: string
  title: string
  snippet: string
  messages: number
  approximate: boolean
  updatedAt: number // epoch ms, the transcript's last change
}

// total: how many transcripts there are, matched or not (0: Claude Code has kept none here).
export type PastSessions = { total: number; sessions: PastSession[] }

// Where the app's own update stands. `off`: this copy does not update itself (a run from the
// repo, a capture). `manual`: a newer version is out that the person downloads themselves (a
// .deb, a Mac app in a folder it cannot write). `refused`: its signature did not hold.
export type UpdateStatus = {
  version: string
  state: 'off' | 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'manual' | 'refused' | 'error'
  latest?: string
  checkedAt?: number
  error?: string
}

// Feature area: the signed-in Claude account for the top bar (masked email, readable plan).
export type AccountInfo = { email: string; plan: string; ccr?: { current: number; slots: CcrSlot[] } }

// One agent's accounts, account 1 (the CLI's own login) first. until: epoch ms its limit lifts.
// active: the account new sessions start on. usage: the latest percents its live sessions reported
// (spend: of a Codex seat's own spending cap, mcp/codexUsage.ts). sameAs: the earlier account
// signed in as the same login, whose limit this one shares.
export type AccountRow = {
  agent: string
  active: number
  accounts: { id: number; name: string; email: string; signedIn: boolean; sameAs?: number; until?: number; usage?: { five?: number; week?: number; spend?: number } }[]
}

// One ccr slot. until: epoch seconds its limit lifts (0: not marked spent); usage as ccr measured it at measuredAt.
export type CcrSlot = {
  slot: number
  email: string
  plan: string
  until: number
  fiveHour?: number
  week?: number
  weekResetsAt?: string
  measuredAt?: number
  measureError?: string
  token?: boolean // a one year token sits in the keychain for this slot
  refreshExpiresAt?: number // epoch ms the login's refresh token stops working, from ccr's last measurement
}

// Feature area: agent CLIs other than Claude Code. found maps a command to its path
// on the login-shell PATH; a command missing from it is not installed.
// claudeVersion: what `claude --version` says, when claude is found (Dock.tsx warns below CLAUDE_MIN).
export type AgentDetect = { found: Record<string, string>; node: string | null; at: number; claudeVersion?: string | null }

// A scheduled prompt (bridge/schedule.ts) and one of its runs, as GET /state returns them.
export type RoutineSchedule =
  | { kind: 'daily'; time: string }
  | { kind: 'weekdays'; time: string }
  | { kind: 'interval'; every: number; anchor: number }
  | { kind: 'once'; at: string }

export type Routine = {
  id: number
  project: string
  cwd: string
  name: string
  prompt: string
  schedule: string // JSON of RoutineSchedule
  missed: 'skip' | 'run-once'
  enabled: number
  next_at: number | null
  created_at: number
  updated_at: number
  failed_off?: number // 1 when it switched itself off after ROUTINE_FAIL_LIMIT failed runs (bridge/schedule.ts)
  agent?: string // the agent CLI it goes to (agents.ts id); 'claude' when left out
}

export type RoutineRun = {
  id: number
  routine_id: number
  scheduled_for: number
  created_at: number
  session_id: string
  status: 'waiting' | 'sent' | 'done' | 'quiet' | 'failed' | 'skipped' | 'missed'
  failure: string
  result: string
  finished_at: number | null
}

// A Claude Code permission ask put to the person while away from the desk (mod tool.check).
export type Approval = {
  id: number
  session_id: string
  project: string
  tool: string
  summary: string
  cwd: string
  reason: string
  status: 'pending' | 'allow' | 'deny' | 'terminal' | 'expired'
  via: string
  created_at: number
  answered_at: number | null
}
