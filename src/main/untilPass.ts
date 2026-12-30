import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { t } from '../shared/i18n'
import { terminalEnv } from '../shared/projects'
import type { Loop, Reply } from '../shared/types'
import { loginShell } from './shell'

// "Until it passes": the person names a command for a session, such as its tests. Each time the
// session is done (bridge/server.ts finish) the app runs the command in the session's folder, and
// while it fails, gives the session the end of the output to go on with. It is over once the command
// passes, after `max` tries, when a try changed nothing in how it fails, or when the person says so.
//
// The command lives here, in the app the person typed it into, and nowhere a program could change it
// (the bridge only keeps what to show); so a loop ends with the app.

export const TRIES = [3, 5, 10] as const
const RUN_MS = 10 * 60_000
const KEEP = 200_000
// How much of the output's end goes to the session.
const TOLD = 6000

export type Ran = { code: number; out: string }

// One run in the person's login shell, as in a terminal of the app; all it started ends with it.
export function runCommand(command: string, cwd: string, ms = RUN_MS): { done: Promise<Ran>; stop: () => void } {
  const shell = loginShell()
  const child = spawn(shell.file, shell.command(command), { cwd, env: terminalEnv(process.env), detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let out = ''
  const take = (chunk: Buffer) => {
    out = (out + chunk.toString('utf8')).slice(-KEEP)
  }
  child.stdout.on('data', take)
  child.stderr.on('data', take)
  const stop = () => {
    if (!child.pid) return
    if (process.platform === 'win32') return void spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // Already over.
    }
  }
  const done = new Promise<Ran>(resolve => {
    let late = false
    const timer = setTimeout(() => {
      late = true
      stop()
    }, ms)
    const end = (code: number, more = '') => {
      clearTimeout(timer)
      resolve({ code, out: `${out}${more}` })
    }
    child.on('error', error => end(127, error.message))
    child.on('close', code => end(late ? 124 : (code ?? 1), late ? `\n${t('loop.tooLong', { minutes: ms / 60_000 })}` : ''))
  })
  return { done, stop }
}

// The colours and cursor moves of a terminal, which say nothing in a message.
const plain = (text: string): string => text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\r(?!\n)/g, '')

// What a run said, without what differs each time it is run: how long it took, when, addresses.
export const gist = (out: string): string => plain(out).replace(/0x[0-9a-f]+/gi, '').replace(/\d+(?:[.:]\d+)*/g, '').replace(/\s+/g, ' ').trim()

export function promptFor(command: string, ran: Ran): string {
  const said = plain(ran.out).trimEnd()
  const tail = said.length > TOLD ? said.slice(-TOLD).replace(/^[^\n]*\n/, '') : said
  // A fence longer than any in the output, so the output cannot end it.
  const fence = '`'.repeat(Math.max(3, ...[...tail.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return `${t('loop.prompt', { command, code: ran.code })}\n\n${fence}\n${tail}\n${fence}`
}

export type UntilPassDeps = {
  call: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<Reply & { proven?: boolean }>
  run?: typeof runCommand
}

type Held = Loop & { cwd: string; last: string; stop?: () => void }

export function createUntilPass(deps: UntilPassDeps) {
  const run = deps.run ?? runCommand
  const loops = new Map<string, Held>()
  const show = (sessionId: string, one: Held | null) =>
    deps
      .call('POST', '/sessions/loop', { sessionId, loop: one && { command: one.command, max: one.max, tries: one.tries, state: one.state, ...(one.why ? { why: one.why } : {}) } })
      .catch(() => undefined)

  const over = async (sessionId: string, one: Held, state: 'passed' | 'gaveUp', why?: Loop['why']) => {
    one.state = state
    one.why = why
    await show(sessionId, one)
  }

  const check = async (sessionId: string) => {
    const one = loops.get(sessionId)
    if (!one || one.state !== 'working') return
    one.state = 'checking'
    void show(sessionId, one)
    const started = run(one.command, one.cwd)
    one.stop = started.stop
    const ran = await started.done
    one.stop = undefined
    // Stopped by the person, or started anew, while it ran.
    if (loops.get(sessionId) !== one) return
    if (ran.code === 0) return over(sessionId, one, 'passed')
    const gone = one.last
    one.last = gist(ran.out)
    if (one.tries >= one.max) return over(sessionId, one, 'gaveUp', 'max')
    if (one.tries > 0 && gone === one.last) return over(sessionId, one, 'gaveUp', 'same')
    one.tries++
    one.state = 'working'
    await show(sessionId, one)
    const sent = await deps.call('POST', '/outbox', { sessionId, text: promptFor(one.command, ran), kind: '메시지', taskTitle: '' }).catch(() => null)
    if (!sent?.ok && loops.get(sessionId) === one) await over(sessionId, one, 'gaveUp', 'gone')
  }

  const stop = async (sessionId: string) => {
    const one = loops.get(sessionId)
    loops.delete(sessionId)
    one?.stop?.()
    await show(sessionId, null)
  }

  return {
    check,
    stop,
    // The person starts one: at once when the session rests, else after what it does now.
    start: async (sessionId: string, command: string, max: number): Promise<{ ok: boolean; error?: string }> => {
      const line = command.trim()
      if (!line) return { ok: false, error: t('loop.needCommand') }
      const reply = await deps.call('GET', '/state')
      const session = reply.proven ? ((reply.json.sessions ?? []) as { id: string; cwd: string }[]).find(s => s.id === sessionId) : undefined
      if (!session || !existsSync(session.cwd)) return { ok: false, error: t('loop.noSession') }
      loops.get(sessionId)?.stop?.()
      const one: Held = { command: line, cwd: session.cwd, max: Math.min(20, Math.max(1, Math.floor(max) || 5)), tries: 0, state: 'working', last: '' }
      loops.set(sessionId, one)
      await show(sessionId, one)
      if ((reply.json.activity as Record<string, { state: string }> | undefined)?.[sessionId]?.state !== 'working') void check(sessionId)
      return { ok: true }
    },
    // The bridge came back (it keeps loops in memory only).
    again: () => {
      for (const [id, one] of loops) void show(id, one)
    },
    stopAll: () => {
      for (const one of loops.values()) one.stop?.()
      loops.clear()
    },
  }
}

const read = (path: string): string => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

// The checks this folder has, as commands to start from: its package scripts, else its language's own.
export function checkCommands(cwd: string): string[] {
  const has = (name: string) => existsSync(join(cwd, name))
  const found: string[] = []
  const pack = read(join(cwd, 'package.json'))
  if (pack) {
    let scripts: Record<string, unknown> = {}
    try {
      scripts = (JSON.parse(pack) as { scripts?: Record<string, unknown> }).scripts ?? {}
    } catch {
      // Not a package file anyone can run from.
    }
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
    for (const name of ['test', 'typecheck', 'type-check', 'check', 'lint', 'build']) {
      const script = scripts[name]
      if (typeof script !== 'string' || /no test specified/.test(script)) continue
      found.push(name === 'test' && pm !== 'bun' ? `${pm} test` : pm === 'pnpm' || pm === 'yarn' ? `${pm} ${name}` : `${pm} run ${name}`)
    }
  }
  if (has('Cargo.toml')) found.push('cargo test')
  if (has('go.mod')) found.push('go test ./...')
  if (has('pyproject.toml') || has('pytest.ini') || has('setup.py')) found.push('pytest')
  if (has('mix.exs')) found.push('mix test')
  if (/^test\s*:/m.test(read(join(cwd, 'Makefile')))) found.push('make test')
  return found.slice(0, 4)
}
