import { platform, type Ipc } from './platform'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import * as pty from 'node-pty'
import type { TermAsking, TermInfo } from '../shared/types'
import { projectName, shellQuote, terminalEnv } from '../shared/projects'
import { accountDir, ccrPath, claudeLauncher, claudeLine } from './termAccount'
import { accountPaths, accountRuns, keptRun, runAccount } from './accounts'
import { ccrPaths } from './account'
import { menuAsks, pasteModeAfter, type TypingTarget } from './agentInput'
import { createScreen, type Screen } from './termScreen'
import { t } from '../shared/i18n'
import { writeOpenUrl } from './openUrl'
import { answerTrust } from './trustAnswer'
import { nodeExecutable, nodeRoot } from './appRoot'
import { nodeEntry } from './runtime'
import { loginShell } from './shell'
import { CLAUDE, CONTINUE_LAST, firstPromptArgs, resumableId, shellWord } from '../shared/agents'
import { nameOfPrompt, topicOfTitle } from '../shared/sessionName'
import { HOST_DOWN, hostSupported, localBackend, terminalHosts, type HostEvents, type Hosts, type TermBackend } from './termClient'
import { hostDir, type Snapshot } from './termProtocol'
import type { SpawnPty } from './termCore'
import type { RemoteTerm } from './remote'

// Terminals in the IDE's bottom dock. Each is a login shell in a project folder;
// a Claude terminal types `claude --plugin-dir <this app's mod>` into it first,
// so the session reports to the IDE without installing the plugin. The shell
// stays after claude exits, as in any terminal. Other agent CLIs open the same
// way (src/main/agentTerms.ts).
// The shells run in the terminal host (termHost.ts), which keeps them running when the app
// quits, restarts or updates; the next start shows them again. Where no host runs (Windows,
// termClient.ts hostSupported) they run in this process and end with it.

// seq numbers every output chunk, so a view that replays the buffer can skip live chunks it already holds.
// key names the terminal to the session in it (SWITCHBOARD_TERMINAL, read by the mod and the MCP server): 128 random bits
// (newKey), so a session left from an earlier run never maps onto a new terminal and no other
// process can guess one to have answers typed into it. A terminal the host kept keeps its key.
// lastOutput and paste tell the answer typing whether the CLI waits for input and takes bracketed paste.
// screen: what the terminal shows now (termScreen.ts), for the typing check's menu test.
// fg: the program in front, as the backend last read it. backend: where the shell runs.
// asking: the screen shows a menu of the CLI's own that waits for the person (askingTimer looks once
// the output rests). topic: what Claude Code calls its conversation, from the terminal's title.
type Live = TermInfo & {
  buffer: string; seq: number; key: string; shell: string; lastOutput: number; paste: boolean; fg: string; bins: string[]; screen: Screen; backend: TermBackend
  topic: string; askingTimer: ReturnType<typeof setTimeout> | null
}

const BUFFER_MAX = 256 * 1024
const terms = new Map<string, Live>()
let seq = 0
const changeListeners = new Set<() => void>()
// Close the terminals with the app (the closeTerminalsOnQuit setting); off, the host keeps them.
let closeOnQuit = false

const newKey = (): string => randomBytes(16).toString('hex')

const byKey = (key: string) => [...terms.values()].find(one => one.key === key)

// The dock id of the terminal with this key, for the renderer, which never sees the keys.
export const dockIdOf = (key: string): string | undefined => byKey(key)?.id
// The key of a dock terminal, for the bridge to find the session that comes up in it (delegate).
export const keyOfDock = (id: string): string | undefined => terms.get(id)?.key

// What the answer typing (agentDelivery.ts) sees of the terminal with this key.
export function typingTarget(key: string): TypingTarget | undefined {
  const term = byKey(key)
  if (!term) return undefined
  return {
    agent: term.agent,
    alive: term.alive,
    shell: term.shell,
    lastOutput: term.lastOutput,
    paste: term.paste,
    // On Windows this is the terminal name, not a program: typingBlock goes by the screen there.
    foreground: term.alive ? term.fg : '',
    expect: term.bins,
    screen: term.screen.rows(),
    platform: process.platform,
    write: data => {
      if (term.alive) term.backend.write(term.key, data)
    },
  }
}

// The agents' terminals that run now (lastTerminals.ts), without the plain shells.
export const agentTerminals = (): { key: string; cwd: string; agent: string; title: string }[] =>
  [...terms.values()].filter(one => one.alive && (one.claude || one.agent)).map(one => ({ key: one.key, cwd: one.cwd, agent: one.agent || 'claude', title: one.title }))

// The dock's terminals for a phone the person works from (remote.ts), in the dock's order.
export const remoteTerminals = (): RemoteTerm[] =>
  [...terms.values()].map(term => ({
    ...info(term),
    key: term.key,
    seq: term.seq,
    paste: term.paste,
    lines: () => term.screen.lines(),
    cursor: () => term.screen.cursor(),
    write: data => {
      if (term.alive) term.backend.write(term.key, data)
    },
  }))

let onClosed: (key: string) => void = () => undefined
// The person closed a terminal: it did not just end.
export function onTerminalClosed(listener: (key: string) => void): void {
  onClosed = listener
}

export function onTerminalsChange(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

// What a quit would end: each terminal's state, for the update's question (updater.ts). A
// terminal the host keeps running counts as not alive here, unless the setting closes it.
export function terminalStates(): { alive: boolean }[] {
  return [...terms.values()].map(one => ({ alive: one.alive && (!one.backend.keeps || closeOnQuit) }))
}

export function setCloseTerminalsOnQuit(on: boolean): void {
  closeOnQuit = on
}

const changed = () => {
  for (const listener of changeListeners) listener()
}

// What a terminal printed, wherever it runs: kept for a view opened later, and passed on.
function output(term: Live, data: string): void {
  term.buffer = (term.buffer + data).slice(-BUFFER_MAX)
  term.seq += 1
  term.lastOutput = Date.now()
  term.paste = pasteModeAfter(term.paste, data)
  term.screen.write(data)
  send('term:data', { id: term.id, data, seq: term.seq })
  lookForMenu(term)
}

// A menu of the CLI's own on the screen (whether the folder is trusted, a permission) waits for the
// person: told to the page when it comes up and when it goes, for the sidebar and the session's page.
const MENU_LOOK_MS = 400
function lookForMenu(term: Live): void {
  if (term.askingTimer || !(term.claude || term.agent)) return
  term.askingTimer = setTimeout(() => {
    term.askingTimer = null
    if (terms.get(term.id) !== term) return
    // A spinner over the menu's place keeps printing: looked at again once it rests.
    setAsking(term, term.alive ? menuAsks(term.screen.rows()) : null)
  }, MENU_LOOK_MS)
  term.askingTimer.unref?.()
}
function setAsking(term: Live, asking: TermAsking | null): void {
  if ((term.asking ?? null) === asking) return
  term.asking = asking ?? undefined
  send('term:asking', { id: term.id, asking })
}

// The name Claude Code gives its conversation, for the session in this terminal.
let onTopic: (key: string, topic: string) => void = () => undefined
export function onTerminalTopic(listener: (key: string, topic: string) => void): void {
  onTopic = listener
}
function titled(id: string, title: string): void {
  const term = terms.get(id)
  const topic = term?.claude ? topicOfTitle(title) : ''
  if (!term || !topic || topic === term.topic) return
  term.topic = topic
  onTopic(term.key, topic)
}

function ended(term: Live, exitCode: number | null): void {
  if (!term.alive) return
  term.alive = false
  term.exitCode = exitCode
  setAsking(term, null)
  send('term:exit', { id: term.id, exitCode })
  changed()
}

const events: HostEvents = {
  data: (key, data) => {
    const term = byKey(key)
    if (term) output(term, data)
  },
  exit: (key, code) => {
    const term = byKey(key)
    if (term) ended(term, code)
  },
  fg: (key, fg) => {
    const term = byKey(key)
    if (term) term.fg = fg
  },
  // The host went away (a crash, a kill): its terminals went with it.
  lost: key => {
    const term = byKey(key)
    if (!term?.alive) return
    output(term, `\r\n\x1b[2m[${t('term.hostLost')}]\x1b[0m\r\n`)
    ended(term, -1)
  },
}

// Terminals in this process: where no host runs, and the fallback while none is set up.
const local = localBackend(pty.spawn as unknown as SpawnPty, events)
let hosts: Hosts | null = null

// A renderer reload keeps every terminal. Quitting the app ends the ones in this process.
function killLocal(): void {
  void local.killAll()
}

function info(t: Live): TermInfo {
  return { id: t.id, project: t.project, cwd: t.cwd, title: t.title, claude: t.claude, alive: t.alive, exitCode: t.exitCode, agent: t.agent, ...(t.asking ? { asking: t.asking } : {}) }
}

let send: (channel: string, payload: unknown) => void = () => undefined
let configDir: string | undefined

// The Claude Code config folder the app's terminals use, when one was given (CLAUDE_CONFIG_DIR).
export const terminalConfigDir = (): string | undefined => configDir

export type TermStart = {
  cwd: string
  cols: number
  rows: number
  title: string // without the number a second terminal of the project gets
  claude?: boolean
  agent?: string
  // Already a name of its own (a first instruction, a past conversation): no number is added.
  named?: boolean
  // A first instruction its line could not carry (src/main/firstPrompt.ts).
  later?: string
  // A command left at a shell's prompt, not run: the person reads it and presses Enter.
  typed?: string
  // The program names that mean the terminal's CLI is in front, the only time answers are typed.
  bins?: string[]
  // Env vars for the shell and the command typed into it once it starts. They may name
  // the terminal's key, which exists only now.
  prepare?: (key: string) => { env?: Record<string, string>; line?: string }
}

let browserScript = ''

let holdPrompt: (key: string, claude: boolean, text: string) => void = () => undefined
export function onLaterPrompt(listener: (key: string, claude: boolean, text: string) => void): void {
  holdPrompt = listener
}

// A `+ Claude` terminal opened by the app itself (a scheduled prompt with no session to go
// to); set once the terminal handlers are registered.
// `more`: a conversation to go on with (an id, or CONTINUE_LAST), the account to run on, the ccr
// slot, the first instruction, and a name for the terminal.
export type ClaudeStart = { cols?: number; rows?: number; slot?: number; resume?: string; account?: number; prompt?: string; title?: string }
export let openClaudeIn: (cwd: string, more?: ClaudeStart) => TermInfo | { error: string } = () => ({ error: 'terminals not ready' })

// A login shell in the folder, the way every dock terminal starts.
export function openTerminal(start: TermStart): TermInfo | { error: string } {
  const folder = start.cwd === '~' || start.cwd.startsWith('~/') ? homedir() + start.cwd.slice(1) : start.cwd
  if (!folder || !existsSync(folder)) return { error: t('term.noFolder', { path: start.cwd }) }
  const shell = loginShell()
  const id = `t${++seq}`
  const key = newKey()
  const prepared = start.prepare?.(key) ?? {}
  const cols = Math.max(20, start.cols || 100)
  const rows = Math.max(5, start.rows || 30)
  const env = {
    ...terminalEnv(process.env, configDir),
    // Local links a CLI opens land in the in-app browser (openUrl.ts), unless the person set their own.
    // Not on Windows: a .js file there may open in Windows Script Host instead of Node.
    ...(browserScript && !process.env.BROWSER && process.platform !== 'win32' ? { BROWSER: browserScript } : {}),
    // Claude Code's mod and a shell's later CLI name this terminal with it too, so the sidebar
    // can tell which session runs in which terminal (agentDelivery.ts types only for other CLIs).
    SWITCHBOARD_TERMINAL: key,
    ...(start.agent ? { SWITCHBOARD_AGENT: start.agent } : {}),
    ...prepared.env,
  }
  const project = projectName(folder)
  // Numbered from the second of the same name in the project.
  const same = start.named ? 0 : [...terms.values()].filter(one => one.project === project && (one.title === start.title || one.title.startsWith(`${start.title} `))).length
  const title = `${start.title}${same > 0 ? ` ${same + 1}` : ''}`
  const backend = hosts ?? local
  const term: Live = {
    id, project, cwd: folder, title, claude: start.claude === true, agent: start.agent, alive: true, exitCode: null,
    buffer: '', seq: 0, key, shell: shell.file, lastOutput: Date.now(), paste: false, fg: '', bins: start.bins ?? [], screen: createScreen(cols, rows, one => titled(id, one)), backend,
    topic: '', askingTimer: null,
  }
  terms.set(id, term)
  const meta = { project, cwd: folder, title, claude: term.claude, agent: start.agent, shell: shell.file, bins: term.bins, account: accountRuns.get(key)?.account }
  void backend.spawn({ id: key, file: shell.file, args: shell.interactive, cwd: folder, env, cols, rows, meta }).then(result => {
    if (!('error' in result)) return
    const why = result.error === HOST_DOWN ? t('term.hostFailed', { log: HOST_LOG }) : result.error
    output(term, `\x1b[31m${why}\x1b[0m\r\n`)
    ended(term, -1)
  })
  // Sent after the spawn, which it follows to the host.
  if (prepared.line) backend.write(key, `${prepared.line}\r`)
  else if (start.typed) backend.write(key, start.typed.replace(/[\u0000-\u001f\u007f]+/g, ' '))
  if (start.later) holdPrompt(key, term.claude, start.later)
  changed()
  return info(term)
}

const HOST_LOG = join(homedir(), '.claude-ide', 'termhost.log')

// A terminal the host kept from an earlier run of the app: a dock tab again, its screen as it
// is now, and the typing target its session's answers go to (agentDelivery.ts).
function restored(snapshot: Snapshot, backend: TermBackend): void {
  const id = `t${++seq}`
  const screen = createScreen(snapshot.cols, snapshot.rows, one => titled(id, one))
  screen.write(snapshot.screen)
  const { meta } = snapshot
  terms.set(id, {
    id, project: meta.project, cwd: meta.cwd, title: meta.title, claude: meta.claude, agent: meta.agent, alive: snapshot.alive, exitCode: snapshot.exitCode,
    buffer: snapshot.screen, seq: 0, key: snapshot.id, shell: meta.shell, lastOutput: snapshot.lastOutput, paste: pasteModeAfter(false, snapshot.screen),
    fg: snapshot.fg, bins: meta.bins, screen, backend, topic: '', askingTimer: null,
  })
  lookForMenu(terms.get(id)!)
  const run = keptRun(meta, snapshot.alive, snapshot.fg)
  if (run) accountRuns.set(snapshot.id, run)
}

// Before the window opens: finds the hosts that run (this build's and older ones), shows
// their terminals again and starts this build's host if none runs. `lastingKey`: the app key
// is the same at the next start (appKey.ts), which the host asks for.
export async function startTerminalHost(key: string, build: string, lastingKey: boolean): Promise<void> {
  if (!hostSupported(process.platform, lastingKey, process.env)) return
  const made = terminalHosts({
    execPath: nodeExecutable().path,
    appImage: nodeExecutable().appImage,
    script: nodeEntry(nodeRoot(), 'src/main/termHost'),
    build,
    dir: hostDir(homedir()),
    key,
    log: HOST_LOG,
    // From the repo (pnpm dev) its node_modules; installed, what the shell says (platform.ts).
    modules: platform().modulesPath(),
    events,
  })
  hosts = made
  // A host that does not answer in time keeps its terminals for the next start.
  let late = false
  const timer = new Promise<void>(resolve => setTimeout(() => ((late = true), resolve()), 8000).unref())
  await Promise.race([made.restore(snapshot => !late && restored(snapshot, made)).catch(error => console.error('could not attach the terminal hosts:', error)), timer])
  if (terms.size > 0) changed()
  void made.ready()
}

export function registerTerminals(ipcMain: Ipc, sendTo: (channel: string, payload: unknown) => void): void {
  send = sendTo
  try {
    browserScript = writeOpenUrl(join(homedir(), '.claude-ide'))
  } catch {
    browserScript = ''
  }
  configDir = accountDir(process.env, join(homedir(), '.claude-ide', 'terminal.json'))
  // Read at each open: the installed app moves it to its runtime copy once it is ready.
  const modDir = () => join(nodeRoot(), 'mod')

  ipcMain.handle('term:list', () => [...terms.values()].map(info))

  // `resume`: a Claude Code session whose terminal is gone, opened again with `--resume`.
  // `account`: the Claude account to run on (accounts.ts), unless ccr picks them.
  const claudeAccount = (key: string, cwd: string, account?: number) => {
    const run = ccrPath() ? null : runAccount(accountPaths(configDir), 'claude', account)
    if (run) accountRuns.set(key, { agent: 'claude', account: run.id, cwd })
    return run?.env
  }
  // A login shell, or Claude Code in one. `more`: how Claude Code starts (ClaudeStart).
  ipcMain.handle('term:open', (_e, cwd: string, claude: boolean, cols: number, rows: number, more: ClaudeStart = {}): TermInfo | { error: string } => {
    if (more.resume !== undefined && (!claude || !resumableId(more.resume))) return { error: t('term.badResume') }
    if (!claude) return openTerminal({ cwd, cols, rows, title: more.title || t('term.shell'), typed: more.prompt })
    return openClaudeIn(cwd, { ...more, cols, rows })
  })
  openClaudeIn = (cwd, more = {}) => {
    const said = typeof more.prompt === 'string' ? more.prompt.trim() : ''
    const given = firstPromptArgs(CLAUDE, said, loginShell().file)
    const named = (typeof more.title === 'string' && more.title.trim()) || nameOfPrompt(said)
    const account = Number.isInteger(more.account) ? more.account : undefined
    return openTerminal({
      cwd,
      cols: more.cols ?? 100,
      rows: more.rows ?? 30,
      claude: true,
      title: named || t('term.newSession'),
      named: named !== '',
      later: given ? undefined : said,
      prepare: key => {
        const resume = more.resume === CONTINUE_LAST ? ' --continue' : more.resume && resumableId(more.resume) ? ` --resume ${more.resume}` : ''
        // The first instruction last: after -- everything is words of it.
        const words = given ? ` ${given.words}` : ''
        return {
          env: { ...claudeAccount(key, cwd, account), ...given?.env },
          line: `${claudeLine(claudeLauncher(), shellWord(modDir()), more.slot, ccrPaths().count)}${resume}${words}`,
        }
      },
    })
  }

  ipcMain.handle('term:buffer', (_e, id: string) => {
    const t = terms.get(id)
    return { data: t?.buffer ?? '', seq: t?.seq ?? 0 }
  })
  ipcMain.on('term:write', (_e, id: string, data: string) => {
    const t = terms.get(id)
    if (t?.alive) t.backend.write(t.key, data)
  })
  // The person trusts the folder the CLI asks about (trustAnswer.ts). false: it has to be picked by hand.
  ipcMain.handle('term:trust', (_e, id: string): boolean | Promise<boolean> => {
    const t = terms.get(id)
    if (!t?.alive) return false
    return answerTrust({ rows: () => (t.alive ? t.screen.rows() : []), write: data => t.alive && t.backend.write(t.key, data) })
  })
  ipcMain.on('term:resize', (_e, id: string, cols: number, rows: number) => {
    const t = terms.get(id)
    if (t?.alive && cols > 0 && rows > 0) {
      t.backend.resize(t.key, cols, rows)
      t.screen.resize(cols, rows)
    }
  })
  // Closing a tab ends its program even where the host would keep it.
  ipcMain.handle('term:close', (_e, id: string) => {
    const t = terms.get(id)
    if (!t) return false
    void t.backend.kill(t.key)
    t.alive = false
    if (t.askingTimer) clearTimeout(t.askingTimer)
    t.screen.dispose()
    terms.delete(id)
    onClosed(t.key)
    changed()
    return true
  })
  // Whether the terminals keep running after a quit, for the setting's screen.
  ipcMain.handle('term:keeps', () => hosts !== null)
  ipcMain.handle('term:pickFolder', async (): Promise<string | null> => {
    return platform().pickFolder(t('term.pickFolder'))
  })

  platform().onQuit('before', killLocal)
  platform().onQuit('will', killLocal)
  // A quit that skips the events above (a signal, a crash in main) still takes the shells.
  process.on('exit', killLocal)
  // With the setting on, the quit waits for the host to end its terminals; off, they keep running.
  let closed = false
  platform().onQuit('before', hold => {
    if (closed || !closeOnQuit || !hosts || ![...terms.values()].some(one => one.alive && one.backend === hosts)) return
    closed = true
    hold(hosts.killAll())
  })
}
