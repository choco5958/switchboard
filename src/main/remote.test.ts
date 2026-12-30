import { describe, expect, test } from 'vitest'
import { createRemote, typedText, type RemoteTerm } from './remote'
import { createScreen, settled } from './termScreen'

function world(proven = true) {
  const wrote: string[] = []
  const started: string[][] = []
  const answers: { path: string; body: any }[] = []
  const term: RemoteTerm = {
    id: 't1', key: 'k'.repeat(32), project: 'shop', cwd: '/w/shop', title: '결제', claude: true, alive: true, exitCode: null, seq: 3, paste: true,
    lines: () => ['a', 'b'], cursor: () => ({ x: 0, y: 1 }), write: data => void wrote.push(data),
  }
  let asks: unknown[] = []
  const remote = createRemote({
    call: async (method, path, body) => {
      if (method === 'POST') answers.push({ path, body })
      const session = (project: string, cwd: string) => ({ id: project, project, cwd, started_at: 1, last_seen: 1 })
      const json = path === '/state' ? { settings: { hiddenProjects: ['old'] }, sessions: [session('shop', '/w/shop'), session('old', '/w/old')], tasks: [], questions: [] } : { asks }
      return { ok: true, status: 200, proven, json }
    },
    terminals: () => [term],
    agents: async () => [{ id: 'claude', label: 'Claude Code' }],
    start: async (...given) => {
      started.push(given)
      return { id: 't2', project: 'shop', cwd: '/w/shop', title: '새 일', claude: true, alive: true, exitCode: null }
    },
    opened: () => undefined,
    waitMs: 60,
    lookMs: 5,
  })
  return { remote, wrote, started, answers, term, give: (list: unknown[]) => (asks = list) }
}
const idOf = async (w: ReturnType<typeof world>) => ((await w.remote.handle('terminals', {})).json as { terminals: { id: string }[] }).terminals[0]!.id

describe('what a phone asks of the terminals', () => {
  test('a session starts only in a listed folder with an installed agent', async () => {
    const w = world()
    expect((await w.remote.handle('offer', {})).json).toMatchObject({ folders: [{ name: 'shop', cwd: '/w/shop' }], agents: [{ id: 'claude' }] })
    expect((await w.remote.handle('start', { cwd: '/etc', agent: 'claude', text: 'x' })).status).toBe(400)
    expect((await w.remote.handle('start', { cwd: '/w/old', agent: 'claude', text: 'x' })).status).toBe(400)
    expect((await w.remote.handle('start', { cwd: '/w/shop', agent: 'sh', text: 'x' })).status).toBe(400)
    expect(w.started).toEqual([])
    expect((await w.remote.handle('start', { cwd: '/w/shop', agent: 'claude', text: '합계 고쳐 줘' })).status).toBe(200)
    expect(w.started).toEqual([['/w/shop', 'claude', '합계 고쳐 줘']])
  })

  test('words are typed as one line or a paste, Enter apart, and only known keys', async () => {
    const w = world()
    const id = await idOf(w)
    await w.remote.handle('type', { id, text: 'ls', enter: true })
    await w.remote.handle('type', { id, key: 'ctrlC' })
    expect((await w.remote.handle('type', { id, key: 'toString' })).status).toBe(400)
    expect(w.wrote).toEqual(['ls', '\r', '\x03'])
    expect(typedText('a\r\nb\x1b[201~c', true)).toBe('\x1b[200~a\nb [201~c\x1b[201~')
    expect(typedText('a\nb', false)).toBe('a b')
  })

  test('an id of an earlier run, a key as an id, or a closed terminal takes nothing', async () => {
    const w = world()
    const id = await idOf(w)
    for (const other of ['t1', `0000.t1`, w.term.key]) expect((await w.remote.handle('type', { id: other, text: 'x' })).status).toBe(404)
    expect((await w.remote.handle('type', { terminal: '', text: 'x' })).status).toBe(404)
    w.term.alive = false
    expect((await w.remote.handle('type', { id, text: 'x' })).status).toBe(404)
    expect(w.wrote).toEqual([])
  })

  test('a screen that has not changed is answered when it does', async () => {
    const w = world()
    const id = await idOf(w)
    const got = w.remote.handle('screen', { id, seq: 3 })
    setTimeout(() => (w.term.seq = 4), 15)
    expect((await got).json).toMatchObject({ id, seq: 4, lines: ['a', 'b'], cursor: { x: 0, y: 1 }, alive: true })
    expect((await w.remote.handle('screen', { terminal: w.term.key })).json).toMatchObject({ id })
  })

  test('asks are done only for a bridge that proved the key', async () => {
    const ask = { id: 'f'.repeat(32), kind: 'stop', body: { terminal: 'k'.repeat(32) } }
    const w = world()
    w.give([ask])
    await w.remote.onAsk()
    expect(w.wrote).toEqual(['\x1b'])
    expect(w.answers).toEqual([{ path: `/remote/asks/${ask.id}`, body: { status: 200, json: { ok: true } } }])
    const other = world(false)
    other.give([ask])
    await other.remote.onAsk()
    expect(other.wrote).toEqual([])
  })
})

test('a screen keeps the lines that scrolled away for the phone, and only what is on it for the checks', async () => {
  const screen = createScreen(20, 5)
  await settled(screen, Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\r\n'))
  expect(screen.rows()).toEqual(['line 7', 'line 8', 'line 9', 'line 10', 'line 11'])
  expect(screen.lines()[0]).toBe('line 0')
  expect(screen.lines()).toHaveLength(12)
  expect(screen.cursor()).toEqual({ x: 7, y: 11 })
})
