import { describe, expect, test } from 'vitest'
import type { Approval, Question, Session, Task, TermInfo } from '../../shared/types'
import type { Activity } from '../../shared/stall'
import { nextWaiting, rowsByProject, sessionRows, type RowInput } from './sessions'
import { parseSeen, withSeen } from './seen'

const session = (id: string, over: Partial<Session> = {}): Session => ({ id, project: 'p', cwd: '/w/p', started_at: 1, last_seen: 1, usage: '', agent: 'claude', ...over })
const term = (id: string, over: Partial<TermInfo> = {}): TermInfo => ({ id, project: 'p', cwd: '/w/p', title: 'claude', claude: true, alive: true, exitCode: null, ...over })
const task = (id: number, session_id: string, over: Partial<Task> = {}): Task => ({ id, session_id, project: 'p', title: `작업 ${id}`, stage: '작업', status: '하는 중', updated_at: id, ...over }) as Task
const question = (id: number, session_id: string): Question => ({ id, session_id, project: 'p', task_title: '', question: `Q${id}`, status: 'pending' }) as Question
const ask = (id: number, session_id: string): Approval => ({ id, session_id, project: 'p', status: 'pending' }) as Approval

const input = (over: Partial<RowInput>): RowInput => ({
  sessions: [],
  live: [],
  tasks: [],
  questions: [],
  approvals: [],
  terms: [],
  stalled: new Set(),
  limited: new Set(),
  projectOf: (_cwd, fallback) => fallback,
  ...over,
})

describe('sidebar session rows', () => {
  test('a session that took delegated work names the project of the session that gave it', () => {
    const from = session('lead', { project: 'shop' })
    const took = session('s2', { terminal: 't2', agent: 'codex' })
    const work = { id: 1, from_session: 'lead', agent: 'codex', project: 'shop', cwd: '/w/p', status: 'sent' as const, session_id: 's2', failure: '', created_at: 1 }
    const rows = sessionRows(input({ sessions: [from, took], live: ['s2'], terms: [term('t2', { claude: false, agent: 'codex' })], delegations: [work] }))
    expect(rows.find(r => r.session?.id === 's2')?.delegatedBy).toBe('shop')
    expect(rows.find(r => r.session?.id === 'lead')?.delegatedBy).toBeUndefined()
  })

  test('a terminal shows the session in it, named by its running task', () => {
    const rows = sessionRows(input({ sessions: [session('s1', { terminal: 't1' })], live: ['s1'], tasks: [task(1, 's1')], terms: [term('t1')] }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: 'term:t1', title: '작업 1', state: 'working', agent: 'claude' })
  })

  test('two Claude terminals in one folder each get their own session by terminal', () => {
    const rows = sessionRows(
      input({
        sessions: [session('s1', { terminal: 't1' }), session('s2', { terminal: 't2' })],
        live: ['s1', 's2'],
        questions: [question(7, 's2')],
        terms: [term('t1'), term('t2', { title: 'claude 2' })],
      }),
    )
    expect(rows.map(r => [r.key, r.session?.id, r.state])).toEqual([
      ['term:t1', 's1', 'idle'],
      ['term:t2', 's2', 'question'],
    ])
  })

  test('the strongest need wins: a question, then a permission ask, then a stall', () => {
    const base = { sessions: [session('s1', { terminal: 't1' })], live: ['s1'], terms: [term('t1')], tasks: [task(1, 's1')] }
    expect(sessionRows(input({ ...base, questions: [question(1, 's1')], approvals: [ask(1, 's1')] }))[0]!.state).toBe('question')
    expect(sessionRows(input({ ...base, approvals: [ask(1, 's1')], stalled: new Set(['s1']) }))[0]!.state).toBe('approval')
    expect(sessionRows(input({ ...base, stalled: new Set(['s1']) }))[0]!.state).toBe('stalled')
    expect(sessionRows(input({ ...base, limited: new Set(['s1']) }))[0]!.state).toBe('limited')
  })

  const doing = (over: Partial<Activity>): Activity => ({ state: 'idle', openTools: 0, at: 50, since: 0, ...over })
  const one = { sessions: [session('s1', { terminal: 't1' })], live: ['s1'], terms: [term('t1')] }

  test('a session works while its turn runs, with or without a task on the board', () => {
    const row = sessionRows(input({ ...one, activity: { s1: doing({ state: 'working', since: 40 }) } }))[0]!
    expect([row.state, row.since]).toEqual(['working', 40])
    // A task left as running does not make a session that rests look busy.
    expect(sessionRows(input({ ...one, tasks: [task(1, 's1')], activity: { s1: doing({}) } }))[0]!.state).toBe('idle')
  })

  test('a turn that ended shows as done until the session is looked at', () => {
    const activity = { s1: doing({ since: 40 }) }
    expect(sessionRows(input({ ...one, activity }))[0]!.state).toBe('done')
    expect(sessionRows(input({ ...one, activity, seen: { s1: 30 } }))[0]!.state).toBe('done')
    expect(sessionRows(input({ ...one, activity, seen: { s1: 41 } }))[0]!.state).toBe('idle')
  })

  test("a prompt of the CLI's own waits for the person, before anything that went wrong", () => {
    expect(sessionRows(input({ ...one, activity: { s1: doing({ state: 'working', waiting: 'permission' }) }, stalled: new Set(['s1']) }))[0]!.state).toBe('asking')
    // The trust prompt of a folder comes before there is any session.
    expect(sessionRows(input({ terms: [term('t1', { asking: 'menu' })] }))[0]!.state).toBe('asking')
    expect(sessionRows(input({ terms: [term('t1', { asking: 'menu', alive: false })] }))[0]!.state).toBe('ended')
  })

  test("names: the person's own, the task, the conversation's, the first instruction, the terminal's", () => {
    const named = (over: Partial<Session>, tasks: Task[] = []) => sessionRows(input({ ...one, sessions: [session('s1', { terminal: 't1', ...over })], tasks }))[0]!.title
    expect(named({ name: '내 이름', topic: 'Fix login', asked: '로그인 고쳐 줘' }, [task(1, 's1')])).toBe('내 이름')
    expect(named({ topic: 'Fix login', asked: '로그인 고쳐 줘' }, [task(1, 's1')])).toBe('작업 1')
    expect(named({ topic: 'Fix login', asked: '로그인 고쳐 줘' })).toBe('Fix login')
    expect(named({ asked: '로그인 고쳐 줘' })).toBe('로그인 고쳐 줘')
    expect(named({})).toBe('claude')
  })

  test('the next session that waits comes round after the one in view, an answer before a finished turn', () => {
    const rows = sessionRows(
      input({
        sessions: ['s1', 's2', 's3'].map((id, i) => session(id, { terminal: `t${i + 1}` })),
        live: ['s1', 's2', 's3'],
        terms: [term('t1'), term('t2'), term('t3')],
        questions: [question(1, 's1')],
        activity: { s2: doing({ since: 40 }) },
      }),
    )
    expect(nextWaiting(rows, 'term:t2')?.key).toBe('term:t1')
    expect(nextWaiting(rows, 'term:t1')?.key).toBe('term:t2')
    expect(nextWaiting(rows, null)?.key).toBe('term:t1')
    expect(nextWaiting(rows.slice(2), 'term:t3')).toBeNull()
  })

  test('sessions outside the app show while connected or still needing the person', () => {
    const rows = sessionRows(
      input({
        sessions: [session('out', { started_at: 2 }), session('old'), session('gone', { started_at: 3 }), session('asks', { started_at: 4 })],
        live: ['out'],
        tasks: [task(1, 'gone')],
        questions: [question(1, 'asks')],
      }),
    )
    expect(rows.map(r => [r.key, r.state])).toEqual([
      ['session:out', 'idle'],
      ['session:gone', 'offline'],
      ['session:asks', 'question'],
    ])
  })

  test('a closed terminal and a plain shell', () => {
    const rows = sessionRows(input({ terms: [term('t1', { alive: false, exitCode: 0 }), term('t2', { claude: false, title: 'zsh' })] }))
    expect(rows.map(r => [r.title, r.agent, r.state])).toEqual([
      ['claude', 'claude', 'ended'],
      ['zsh', 'shell', 'idle'],
    ])
  })

  test('rows group under their project', () => {
    const rows = sessionRows(input({ terms: [term('t1', { cwd: '/w/a' }), term('t2', { cwd: '/w/b' }), term('t3', { cwd: '/w/a' })], projectOf: cwd => cwd.slice(3) }))
    expect([...rowsByProject(rows)].map(([p, list]) => [p, list.map(r => r.key)])).toEqual([
      ['a', ['term:t1', 'term:t3']],
      ['b', ['term:t2']],
    ])
  })
})

describe('when a session was last looked at', () => {
  test('only a later look counts, and the oldest marks are dropped', () => {
    const seen = withSeen({ a: 10 }, 'a', 5)
    expect(seen).toEqual({ a: 10 })
    expect(withSeen(seen, 'a', 20)).toEqual({ a: 20 })
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`s${i}`, i + 1]))
    const next = withSeen(many, 'new', 999)
    expect(Object.keys(next)).toHaveLength(200)
    expect(next.s0).toBeUndefined()
    expect(next.new).toBe(999)
  })

  test('a broken value on disk is no marks at all', () => {
    expect(parseSeen('nope')).toEqual({})
    expect(parseSeen('[1]')).toEqual({})
    expect(parseSeen('{"a":1,"b":"x"}')).toEqual({ a: 1 })
  })
})
