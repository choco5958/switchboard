import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// The engine beneath the mod, as far as a session's start and end reach: a store in memory
// whose deletions the test reads, and a bridge the mod never manages to start.
function world(on: On) {
  const store = new Map<string, unknown>([
    ['sent:s1', ['q1']],
    ['commands:s1', [3]],
    ['agents:s1', { paused: [], stopped: [] }],
    ['queued:s1', []],
  ])
  const deleted: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    deleted.push(e.key)
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.run', (_, e) => ({
    value: {
      exitCode: e.argv[0] === 'printenv' ? 0 : 1,
      stdout: e.argv[0] === 'printenv' ? '/home/t\n' : '',
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  on('http.fetch', () => {
    throw new Error('ECONNREFUSED')
  })
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.log', () => ({ value: undefined }))
  return { store, deleted }
}

const KEYS = ['sent:s1', 'commands:s1', 'agents:s1', 'queued:s1']

test('a /clear or a resume keeps the session\'s store keys, which the mod goes on using', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const w = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  for (const reason of ['clear', 'resume'] as const) await $.session.end({ reason, sessionId: 's1', resume: { id: 's1' } })
  expect(w.deleted.filter(key => KEYS.includes(key))).toEqual([])
  expect(w.store.get('sent:s1')).toEqual(['q1'])
})

test('an exit removes them', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const w = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } })
  expect(w.deleted.filter(key => KEYS.includes(key)).sort()).toEqual([...KEYS].sort())
})

// A bridge that starts and gives the session a token at its first registration; `saved`: the
// token this session kept from before; `routes`: what the bridge answers a call it is asked about.
function bridged(on: On, saved?: string, routes: (path: string, body: string) => unknown = () => undefined) {
  const store = new Map<string, unknown>(saved ? [['token:s1', saved]] : [])
  const w = { store, registrations: [] as { body: string; header: string }[], spawns: [] as { argv: readonly string[]; input?: string }[] }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('process.run', (_, e) => ({
    value: { exitCode: 0, stdout: e.argv[0] === 'printenv' ? '/home/t\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('process.spawn', async function* (_, e) {
    w.spawns.push({ argv: e.argv, input: e.input })
    return { value: { code: 0, signal: null } }
  })
  on('http.fetch', (_, e) => {
    if (e.url === 'http://bridge/sessions') {
      w.registrations.push({ body: e.init?.body ?? '', header: e.init?.headers?.['x-switchboard-session'] ?? '' })
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(saved ? { id: 's1' } : { id: 's1', token: 'tk-1' }) } }
    }
    const json = routes(e.url.replace('http://bridge', ''), e.init?.body ?? '{}')
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(json ?? {}) } }
  })
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.log', () => ({ value: undefined }))
  return w
}

test('the token from registration is kept and handed to curl on stdin, never on its command line', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const w = bridged(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(JSON.parse(w.registrations[0]!.body).token).toBe(true)
  expect(w.store.get('token:s1')).toBe('tk-1')
  const spawn = w.spawns[0]!
  expect(spawn.argv.join(' ')).not.toContain('tk-1')
  expect(spawn.argv.slice(0, 4)).toEqual(['curl', '-sN', '-H', '@-'])
  expect(spawn.input).toBe('x-switchboard-session: tk-1\n')
  // An exit keeps it: a session resumed under the same id registers again with it.
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } })
  expect(w.store.get('token:s1')).toBe('tk-1')
})

test('a session that kept its token registers again with it', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const w = bridged(on, 'tk-old')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(w.registrations[0]!.header).toBe('tk-old')
  expect(w.spawns[0]!.input).toBe('x-switchboard-session: tk-old\n')
})

// A bridge with the setting on (or off), and a model that finds one question.
function asking(on: On, findQuestions: boolean, reply: () => Promise<string> = async () => JSON.stringify({ items: [{ quote: 'Deploy it now?', about: '', yes_no: true, options: [], recommend: '', why: '' }] })) {
  const seen = { calls: 0, posted: [] as Record<string, unknown>[], withdrawn: 0 }
  bridged(on, undefined, (path, body) => {
    if (path === '/state') return { settings: { lang: 'en', findQuestions }, questions: [] }
    if (path === '/questions/withdraw') seen.withdrawn++
    if (path === '/questions') seen.posted.push(JSON.parse(body))
  })
  on('model.complete', async () => {
    seen.calls++
    return { value: { isAnswered: true, text: await reply(), usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  return seen
}

const ended = { answer: 'Tests pass. Deploy it now?', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' as const }
const typed = { text: 'go on', origin: { kind: 'composer' as const } }

test('a question asked in the answer goes to the queue when the setting is on', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const seen = asking(on, true)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.turn.complete({ ...ended, answer: 'All 12 tests pass.' })
  await clock.settle()
  expect(seen.calls).toBe(0)
  await $.turn.complete({ ...ended, isAborted: true })
  await clock.settle()
  expect(seen.calls).toBe(0)
  await $.turn.complete(ended)
  await clock.settle()
  expect(seen.calls).toBe(1)
  expect(seen.posted.map(q => [q.question, q.found, q.requestKey])).toEqual([['Tests pass. Deploy it now?', true, 'found:t1:0']])
  // The person goes on in the terminal: the bridge closes what was found.
  await $.prompt.submit(typed)
  expect(seen.withdrawn).toBe(1)
})

test('with the setting off no model is called', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const seen = asking(on, false)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.turn.complete(ended)
  await clock.settle()
  expect([seen.calls, seen.posted.length]).toEqual([0, 0])
})

test('a question the person replied to while the model read it is not posted', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  let answer = (_: string) => {}
  const seen = asking(on, true, () => new Promise(resolve => (answer = resolve)))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.turn.complete(ended)
  await clock.settle()
  expect(seen.calls).toBe(1)
  await $.prompt.submit(typed)
  answer(JSON.stringify({ items: [{ quote: 'Deploy it now?', about: '', yes_no: true, options: [], recommend: '', why: '' }] }))
  await clock.settle()
  expect(seen.posted).toEqual([])
})

test('the report that a turn is over says how it ended', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const reports: Record<string, unknown>[] = []
  bridged(on, undefined, (path, body) => {
    if (path === '/sessions/activity') reports.push(JSON.parse(body))
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.turn.start({ text: 'fix it', turnId: 't1' })
  await clock.settle()
  await $.turn.complete({ ...ended, answer: `Fixed. ${'x'.repeat(9000)}` })
  await clock.settle()
  expect(reports.map(r => [r.state, typeof r.said === 'string' ? r.said.slice(0, 6) : undefined, r.aborted])).toEqual([['working', undefined, undefined], ['idle', 'Fixed.', false]])
  expect(String(reports[1]!.said).length).toBe(4000)
})
