import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { request } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBridge, deliveryText, listen, nodeEventText, projectName } from './server.ts'
import { ROUTINE_FAIL_LIMIT } from './schedule.ts'
import { OFFLINE_NOTE_MS } from './peer.ts'

const dir = mkdtempSync(join(tmpdir(), 'claude-ide-'))
const socketPath = join(dir, 'bridge.sock')
// The app's key: the person-only routes (appOnly) answer only it.
const APP_KEY = 'a'.repeat(64)
const bridge = createBridge(join(dir, 'ide.db'), 'ko-KR', { appKey: APP_KEY, settleMs: 40 })

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, method, path, headers: { 'content-type': 'application/json', 'x-switchboard-app': APP_KEY } }, res => {
      let text = ''
      res.on('data', chunk => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(text) }))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(JSON.stringify(body))
    req.end()
  })
}

// Every frame of one kind a delivery stream sends until `count` arrived.
function frames(sessionId: string, event: string, count: number): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path: `/deliveries?session=${sessionId}` }, res => {
      let buffer = ''
      res.on('data', chunk => {
        buffer += chunk
        const got = [...buffer.matchAll(new RegExp(`event: ${event}\ndata: (.*)\n\n`, 'g'))].map(m => JSON.parse(m[1] ?? '{}'))
        if (got.length >= count) {
          resolve(got)
          req.destroy()
        }
      })
    })
    req.on('error', error => (error.message.includes('aborted') ? undefined : reject(error)))
    req.end()
  })
}

function firstDelivery(sessionId: string): Promise<{ id: string; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path: `/deliveries?session=${sessionId}` }, res => {
      let buffer = ''
      res.on('data', chunk => {
        buffer += chunk
        const match = buffer.match(/event: delivery\ndata: (.*)\n\n/)
        if (match) {
          resolve(JSON.parse(match[1] ?? '{}'))
          req.destroy()
        }
      })
    })
    req.on('error', error => (error.message.includes('aborted') ? undefined : reject(error)))
    req.end()
  })
}

// The bridge hears a stream open or close a moment after the client acts, later on a busy
// machine: ask again for up to two seconds instead of one fixed wait.
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(await check())
}

before(() => listen(bridge.server, socketPath))
after(() => {
  bridge.close()
  rmSync(dir, { recursive: true, force: true })
})

test('a session registers under its folder name', async () => {
  const { json } = await call('POST', '/sessions', { id: 's1', cwd: '/work/music-app' })
  assert.equal(json.project, 'music-app')
})

test('a session is live while its delivery stream is open', async () => {
  await call('POST', '/sessions', { id: 'live-1', cwd: '/work/live' })
  assert.ok(!(await call('GET', '/state')).json.live.includes('live-1'))
  const req = request({ socketPath, path: '/deliveries?session=live-1' })
  req.on('error', () => undefined)
  req.end()
  await new Promise(resolve => req.on('response', resolve))
  assert.ok((await call('GET', '/state')).json.live.includes('live-1'))
  req.destroy()
  await eventually(async () => !(await call('GET', '/state')).json.live.includes('live-1'))
})

test('the same question is posted once: by its call id, or while the first still waits', async () => {
  await call('POST', '/sessions', { id: 'dup-1', cwd: '/work/dup' })
  const ask = (extra: object) =>
    call('POST', '/questions', { sessionId: 'dup-1', question: '캐시를 지울까', options: [{ key: 'a', label: '예' }], ...extra })
  const first = (await ask({ requestKey: 'toolu_1' })).json
  assert.equal(first.duplicate, undefined)
  assert.deepEqual((await ask({ requestKey: 'toolu_1' })).json, { id: first.id, duplicate: true })
  assert.deepEqual((await ask({ requestKey: 'toolu_2' })).json, { id: first.id, duplicate: true })
  const other = (await ask({ options: [{ key: 'b', label: '아니오' }] })).json
  assert.notEqual(other.id, first.id)
  await call('POST', `/questions/${first.id}/answer`, { choice: 'a' })
  assert.deepEqual((await ask({ requestKey: 'toolu_1' })).json, { id: first.id, duplicate: true })
  assert.notEqual((await ask({ requestKey: 'toolu_3' })).json.id, first.id)
})

test('questions found in an answer close when the person goes on in the terminal, others stay', async () => {
  await call('POST', '/sessions', { id: 'fnd-1', cwd: '/work/found' })
  const ask = async (question: string, found?: boolean) => (await call('POST', '/questions', { sessionId: 'fnd-1', question, options: [{ key: 'a', label: '예' }], found })).json.id as number
  const [posted, open, held] = [await ask('올린 질문'), await ask('찾은 질문', true), await ask('보류한 질문', true)]
  await call('POST', `/questions/${held}/hold`)
  assert.equal((await call('POST', '/questions/withdraw', { sessionId: 'fnd-1' })).json.withdrawn, 1)
  const rows = (await call('GET', '/state')).json.questions as { id: number; status: string; found: number; delivered: number }[]
  const row = (id: number) => rows.find(q => q.id === id)
  assert.deepEqual([posted, open, held].map(id => [row(id)?.status, row(id)?.found]), [['pending', 0], ['answered', 1], ['held', 1]])
  // Nothing goes into the session for it, and a late answer is refused.
  assert.deepEqual((await call('POST', '/deliveries/take', { sessionId: 'fnd-1' })).json.items, [])
  assert.equal((await call('POST', `/questions/${open}/answer`, { choice: 'a' })).status, 409)
  assert.equal((await call('POST', '/questions/withdraw', { sessionId: 'fnd-1' })).json.withdrawn, 0)
})

test('a task keeps its folder, and shows what changed until it ended', async () => {
  const repo = join(dir, 'changed-repo')
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git('add', '.')
  git('commit', '-qm', 'first')
  await call('POST', '/sessions', { id: 'chg-1', cwd: repo })
  const { json: task } = await call('POST', '/tasks', { sessionId: 'chg-1', title: '바꾸기', stage: '작업' })
  const tracked = async () => (await call('GET', '/state')).json.tasks.find((t: { id: number }) => t.id === task.id).tracked === 1
  await eventually(tracked)
  const files = async () => (await call('GET', `/tasks/${task.id}/changes`)).json.files.map((f: { path: string }) => f.path)
  assert.deepEqual(await files(), [])
  writeFileSync(join(repo, 'a.txt'), 'two\n')
  const { json } = await call('GET', `/tasks/${task.id}/changes`)
  assert.deepEqual(json.files.map((f: { path: string }) => f.path), ['a.txt'])
  assert.equal(json.until, null)
  const one = await call('GET', `/tasks/${task.id}/changes?base=${json.base}&now=${json.now}&path=a.txt`)
  assert.match(one.json.patch, /\n-one\n\+two\n/)
  assert.equal((await call('GET', `/tasks/${task.id}/changes?base=--output=x&now=${json.now}&path=a.txt`)).status, 404)
  // What comes after the end is not the task's, until it is taken up again.
  await call('POST', '/tasks', { sessionId: 'chg-1', title: '바꾸기', stage: '완료' })
  await call('GET', `/tasks/${task.id}/changes`)
  writeFileSync(join(repo, 'later.txt'), 'x\n')
  assert.deepEqual(await files(), ['a.txt'])
  await call('POST', '/tasks', { sessionId: 'chg-1', title: '바꾸기', stage: '작업' })
  assert.deepEqual(await files(), ['a.txt', 'later.txt'])
  // A task whose folder is no repository, and one that is not there.
  await call('POST', '/sessions', { id: 'chg-2', cwd: '/work/none' })
  const { json: plain } = await call('POST', '/tasks', { sessionId: 'chg-2', title: '저장소 아님' })
  assert.equal((await call('GET', `/tasks/${plain.id}/changes`)).status, 404)
  assert.equal((await call('GET', '/tasks/999999/changes')).status, 404)
})

test('a session reports what its turn is doing', async () => {
  assert.equal((await call('POST', '/sessions/activity', { sessionId: 's1', state: 'busy' })).status, 400)
  await call('POST', '/sessions/activity', { sessionId: 's1', state: 'working', openTools: 2 })
  const { json } = await call('GET', '/state')
  assert.equal(json.activity.s1.state, 'working')
  assert.equal(json.activity.s1.openTools, 2)
  assert.equal(typeof json.activity.s1.at, 'number')
  await call('POST', '/sessions/activity', { sessionId: 's1', state: 'idle', openTools: 0 })
  assert.equal((await call('GET', '/state')).json.activity.s1.state, 'idle')
})

test('activity says when the turn started, when it ended, and what the terminal waits for', async () => {
  const activity = async () => (await call('GET', '/state')).json.activity['act-1']
  await call('POST', '/sessions', { id: 'act-1', cwd: '/work/act' })
  // Idle from the start: no turn has ended.
  await call('POST', '/sessions/activity', { sessionId: 'act-1', state: 'idle', openTools: 0 })
  assert.equal((await activity()).since, 0)
  await call('POST', '/sessions/activity', { sessionId: 'act-1', state: 'working', openTools: 0 })
  const started = (await activity()).since
  assert.ok(started > 0)
  // The turn goes on: a tool, and Claude Code's own permission prompt in the terminal.
  await call('POST', '/sessions/activity', { sessionId: 'act-1', state: 'working', openTools: 1, waiting: 'permission' })
  assert.equal((await activity()).since, started)
  assert.equal((await activity()).waiting, 'permission')
  await call('POST', '/sessions/activity', { sessionId: 'act-1', state: 'working', openTools: 1, waiting: 'anything' })
  assert.equal((await activity()).waiting, undefined)
  await call('POST', '/sessions/activity', { sessionId: 'act-1', state: 'idle', openTools: 0, waiting: 'permission' })
  assert.ok((await activity()).since >= started)
  assert.equal((await activity()).waiting, undefined)
})

test('a session is named by the person, by its CLI, or by its first instruction', async () => {
  const named = async (id = 'name-1') => {
    const s = (await call('GET', '/state')).json.sessions.find((one: { id: string }) => one.id === id)
    return [s.name, s.topic, s.asked]
  }
  await call('POST', '/sessions', { id: 'name-1', cwd: '/work/names', terminal: 'k1' })
  await call('POST', '/sessions/prompt', { sessionId: 'name-1', text: '안녕' })
  assert.deepEqual(await named(), ['', '', '안녕'])
  // Too short to tell sessions apart: the next one names it, and later ones do not.
  await call('POST', '/sessions/prompt', { sessionId: 'name-1', text: '로그인 버튼을 고쳐 주세요\n자세한 내용' })
  await call('POST', '/sessions/prompt', { sessionId: 'name-1', text: '그리고 결제 화면도 다시 만들어 주세요' })
  assert.deepEqual(await named(), ['', '', '로그인 버튼을 고쳐 주세요'])
  await call('POST', '/sessions/topic', { terminal: 'k1', topic: '로그인 버튼 고치기' })
  // A resumed conversation has its name before its session registers.
  await call('POST', '/sessions/topic', { terminal: 'k3', topic: '이어 하던 일' })
  await call('POST', '/sessions', { id: 'name-3', cwd: '/work/names', terminal: 'k3' })
  assert.deepEqual(await named('name-3'), ['', '이어 하던 일', ''])
  await call('POST', '/sessions/name', { sessionId: 'name-1', name: '  내 이름\n ' })
  assert.deepEqual(await named(), ['내 이름', '로그인 버튼 고치기', '로그인 버튼을 고쳐 주세요'])
  await call('POST', '/sessions/name', { sessionId: 'name-1', name: '' })
  assert.deepEqual((await named())[0], '')
  assert.equal((await call('POST', '/sessions/name', { sessionId: 'nobody', name: 'x' })).status, 404)
  assert.equal((await call('POST', '/sessions/prompt', { text: 'x' })).status, 400)
  // What the app typed in for another session is no instruction of the person's.
  await call('POST', '/sessions', { id: 'name-2', cwd: '/work/names', agent: 'codex', terminal: 'k2' })
  await call('POST', '/messages', { sessionId: 'name-1', to: ['name-2'], text: '다른 세션의 부탁' })
  await call('POST', '/deliveries/take', { sessionId: 'name-2' })
  await call('POST', '/sessions/prompt', { sessionId: 'name-2', text: '[다른 세션] 다른 세션의 부탁' })
  assert.deepEqual(await named('name-2'), ['', '', ''])
})

test('the code changed in a session’s folder since its first instruction', async () => {
  const repo = join(dir, 'session-repo')
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo })
  git('init', '-q')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git('add', 'a.txt')
  git('commit', '-qm', 'one')
  const id = 'chg/3 x'
  const at = `/sessions/changes?session=${encodeURIComponent(id)}`
  await call('POST', '/sessions', { id, cwd: repo })
  assert.equal((await call('GET', at)).status, 404)
  // Changed before the first instruction: not the session's.
  writeFileSync(join(repo, 'before.txt'), 'mine\n')
  await call('POST', '/sessions/prompt', { sessionId: id, text: '두 줄로 바꿔 주세요' })
  assert.deepEqual((await call('GET', at)).json.files, [])
  assert.equal((await call('GET', '/state')).json.sessions.find((s: { id: string }) => s.id === id).tracked, 1)
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n')
  const { json } = await call('GET', at)
  assert.deepEqual(json.files.map((f: { path: string; added: number; removed: number }) => [f.path, f.added, f.removed]), [['a.txt', 1, 0]])
  assert.match((await call('GET', `${at}&base=${json.base}&now=${json.now}&path=a.txt`)).json.patch, /\n\+two\n/)
  // A later instruction keeps the first folder.
  await call('POST', '/sessions/prompt', { sessionId: id, text: '한 줄 더 넣어 주세요' })
  assert.equal((await call('GET', at)).json.files.length, 1)
})

test('a session at its usage limit gets nothing until the reset', async () => {
  await call('POST', '/sessions', { id: 'lim-1', cwd: '/work/lim' })
  const later = new Date(Date.now() + 3600_000).toISOString()
  await call('POST', '/sessions/usage', { sessionId: 'lim-1', usage: { rateLimits: [{ kind: 'five_hour', percentUsed: 100, resetsAt: later }] } })
  const { json: q } = await call('POST', '/questions', { sessionId: 'lim-1', question: '한도 중 질문', options: [{ key: 'a', label: '예' }] })
  await call('POST', `/questions/${q.id}/answer`, { choice: 'a' })
  assert.deepEqual((await call('POST', '/deliveries/take', { sessionId: 'lim-1' })).json.items, [])
  // The next report shows the window open again (the reset came, or the plan changed).
  await call('POST', '/sessions/usage', { sessionId: 'lim-1', usage: { rateLimits: [{ kind: 'five_hour', percentUsed: 3, resetsAt: later }] } })
  assert.equal((await call('POST', '/deliveries/take', { sessionId: 'lim-1' })).json.items[0].id, `q${q.id}`)
})

test('a browser action waits for the app to carry it out', async () => {
  assert.equal((await call('POST', '/browser/act', { sessionId: 's1', action: 'snapshot' })).status, 503)
  // The app: it hears browserAct on /stream and posts what it saw.
  const app = request({ socketPath, path: '/stream' }, res => {
    let buffer = ''
    res.on('data', chunk => {
      buffer += chunk
      const match = buffer.match(/"type":"browserAct","act":(\{.*?"args":\{.*?\}\})/)
      if (!match) return
      buffer = ''
      const act = JSON.parse(match[1]!)
      void call('POST', '/browser/result', act.action === 'snapshot' ? { id: act.id, text: `URL: ${act.args.note}` } : { id: act.id, error: 'nope' })
    })
  })
  app.on('error', () => undefined)
  app.end()
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual((await call('POST', '/browser/act', { sessionId: 's1', action: 'snapshot', args: { note: 'x' } })).json, { text: 'URL: x', path: '' })
  const refused = await call('POST', '/browser/act', { sessionId: 's1', action: 'click', args: {} })
  assert.deepEqual([refused.status, refused.json.error], [400, 'nope'])
  assert.equal((await call('POST', '/browser/result', { id: 'gone' })).status, 404)
  app.destroy()
})

test('a task upserts by title and keeps its stage when none is given', async () => {
  await call('POST', '/tasks', { sessionId: 's1', title: '예약 화면', stage: '설계' })
  const { json } = await call('POST', '/tasks', { sessionId: 's1', title: '예약 화면', now: '시안 비교' })
  assert.equal(json.stage, '설계')
  assert.equal(json.now, '시안 비교')
  assert.equal((await call('POST', '/tasks', { sessionId: 's1', title: 'x', stage: '모름' })).status, 400)
})

test('an answered question is delivered once, then acknowledged', async () => {
  const { json: q } = await call('POST', '/questions', {
    sessionId: 's1',
    taskTitle: '예약 화면',
    question: '취소 버튼을 어디에 둘까',
    options: [
      { key: 'a', label: '카드 안' },
      { key: 'b', label: '상단 바' },
    ],
    recommend: 'a',
  })
  assert.equal(typeof q.id, 'number')

  assert.equal((await call('POST', `/questions/${q.id}/answer`, { choice: 'z' })).status, 400)
  assert.equal((await call('POST', `/questions/${q.id}/answer`, {})).status, 400)

  const delivered = firstDelivery('s1')
  await call('POST', `/questions/${q.id}/answer`, { choice: 'a', memo: '모바일 우선' })
  const got = await delivered
  assert.equal(got.id, `q${q.id}`)
  assert.match(got.text, /고른 것: \(a\) 카드 안/)
  assert.match(got.text, /메모: 모바일 우선/)

  assert.equal((await call('POST', `/questions/${q.id}/answer`, { choice: 'b' })).status, 409)
  await call('POST', `/deliveries/${got.id}/ack`)
  const { json: state } = await call('GET', '/state')
  const row = state.questions.find((one: { id: number }) => one.id === q.id)
  assert.equal(row.delivered, 1)
  assert.ok(state.events.some((e: { kind: string }) => e.kind === '전달'))
})

test('a held question stays in the queue', async () => {
  const { json: q } = await call('POST', '/questions', { sessionId: 's1', question: '나중에 볼 것' })
  await call('POST', `/questions/${q.id}/hold`)
  const { json: state } = await call('GET', '/state')
  assert.equal(state.questions.find((one: { id: number }) => one.id === q.id).status, 'held')
})

test('a plan creates the task and its nodes, and checks what comes after what', async () => {
  const plan = {
    sessionId: 's1',
    taskTitle: '정산 화면',
    nodes: [
      { key: 'spec', title: '시험 기획', kind: '시험', stage: '설계' },
      { key: 'build', title: '화면 구현', after: ['spec'], stage: '작업' },
      { key: 'review', title: '독립 검토', kind: '검토', owner: '검토자', after: ['build'], stage: '작업' },
    ],
  }
  assert.equal((await call('POST', '/nodes', plan)).status, 200)
  const bad = { ...plan, nodes: [{ key: 'x', title: 'x', after: ['nope'] }] }
  assert.equal((await call('POST', '/nodes', bad)).status, 400)
  const { json: state } = await call('GET', '/state')
  assert.ok(state.tasks.some((t: { title: string }) => t.title === '정산 화면'))
  const review = state.nodes.find((n: { key: string }) => n.key === 'review')
  assert.equal(review.owner, '검토자')
  assert.deepEqual(JSON.parse(review.after), ['build'])
})

test('a node that starts again after ending counts a new round', async () => {
  const set = (status: string) => call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '정산 화면', key: 'build', status })
  assert.equal((await set('지금')).json.round, 1)
  assert.equal((await set('끝')).json.round, 1)
  assert.equal((await set('지금')).json.round, 2)
  assert.equal((await set('보류')).status, 400)
  assert.equal((await call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '정산 화면', key: 'zzz', status: '끝' })).status, 404)
})

test('a second bridge on a live socket refuses instead of taking it over', async () => {
  const other = createBridge(join(dir, 'other.db'), 'ko-KR')
  await assert.rejects(listen(other.server, socketPath), /이미|already|すでに|已在/)
  other.db.close()
  assert.equal((await call('GET', '/health')).status, 200)
})

test('time asleep does not run out a scheduled run or delegated work', async () => {
  let woke = 0
  const other = createBridge(join(dir, 'asleep.db'), 'ko-KR', { asleep: { check: () => woke } })
  const at = Date.now()
  const routine = Number(
    other.db
      .prepare("insert into routines (project, cwd, name, prompt, schedule, next_at, created_at, updated_at) values ('nap', '/w/nap', '밤 점검', 'p', ?, null, ?, ?)")
      .run(JSON.stringify({ kind: 'daily', time: '09:00' }), at - 9 * 3600_000, at - 9 * 3600_000).lastInsertRowid,
  )
  // Sent before the lid closed 8 hours ago; its turn goes on once the computer wakes.
  other.db.prepare("insert into routine_runs (routine_id, scheduled_for, created_at, session_id, status) values (?, ?, ?, 'nap-1', 'sent')").run(routine, at - 8 * 3600_000, at - 8 * 3600_000)
  other.db
    .prepare("insert into delegations (from_session, agent, project, cwd, task, created_at, status, terminal, opened_at) values ('nap-1', 'codex', 'nap', '/w/nap', 't', ?, 'opened', 'k-nap', ?)")
    .run(at - 8 * 3600_000, at - 8 * 3600_000)
  const statuses = () => [
    (other.db.prepare('select status from routine_runs').get() as { status: string }).status,
    (other.db.prepare('select status from delegations').get() as { status: string }).status,
  ]
  woke = at - 60_000
  other.tickRoutines(at)
  assert.deepEqual(statuses(), ['sent', 'opened'], 'woke a minute ago: both still have their time')
  woke = 0
  other.tickRoutines(at)
  assert.deepEqual(statuses(), ['failed', 'failed'], 'awake all along: both ran out')
  await other.close()
})

test('the task stage follows its first stage with unfinished nodes', async () => {
  const stageOf = async () =>
    (await call('GET', '/state')).json.tasks.find((t: { title: string }) => t.title === '단계 시험').stage
  await call('POST', '/nodes', {
    sessionId: 's1',
    taskTitle: '단계 시험',
    nodes: [
      { key: 'need', title: '요구 정리', stage: '요구' },
      { key: 'make', title: '구현', stage: '작업', after: ['need'] },
    ],
  })
  assert.equal(await stageOf(), '요구')
  const done = (key: string) => call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '단계 시험', key, status: '끝' })
  await done('need')
  assert.equal(await stageOf(), '작업')
  await done('make')
  assert.equal(await stageOf(), '완료')
})

test('a message from the IDE reaches its session and is acknowledged once', async () => {
  assert.equal((await call('POST', '/outbox', { sessionId: 'nobody', text: 'x' })).status, 404)
  const delivered = firstDelivery('s1')
  const { json } = await call('POST', '/outbox', { sessionId: 's1', kind: '화면 코멘트', text: '버튼 색을 바꿔 주세요' })
  const got = await delivered
  assert.equal(got.id, json.id)
  assert.equal(got.text, '버튼 색을 바꿔 주세요')
  await call('POST', `/deliveries/${got.id}/ack`)
  await call('POST', `/deliveries/${got.id}/ack`)
  const { json: state } = await call('GET', '/state')
  assert.equal(state.events.filter((e: { kind: string; text: string }) => e.kind === '전달' && e.text === '세션에 넣음: 화면 코멘트').length, 1)
})

test('an older mod acknowledging a bare number still marks the answer', async () => {
  const { json: q } = await call('POST', '/questions', { sessionId: 's1', question: '옛 방식', options: [{ key: 'a', label: '예' }] })
  await call('POST', `/questions/${q.id}/answer`, { choice: 'a' })
  await call('POST', `/deliveries/${q.id}/ack`)
  const { json: state } = await call('GET', '/state')
  assert.equal(state.questions.find((one: { id: number }) => one.id === q.id).delivered, 1)
})

test('a node keeps its worktree until it is cleared', async () => {
  const set = (body: Record<string, unknown>) => call('POST', '/nodes/worktree', { sessionId: 's1', taskTitle: '정산 화면', key: 'build', ...body })
  assert.equal((await set({ worktree: '/wt/build', branch: 'jung-build' })).status, 200)
  let node = (await call('GET', '/state')).json.nodes.find((n: { key: string }) => n.key === 'build')
  assert.equal(node.worktree, '/wt/build')
  assert.equal(node.branch, 'jung-build')
  assert.equal((await call('POST', '/nodes/worktree', { nodeId: node.id, worktree: null })).status, 200)
  node = (await call('GET', '/state')).json.nodes.find((n: { key: string }) => n.key === 'build')
  assert.equal(node.worktree, null)
  assert.equal((await set({ key: 'nope', worktree: '/x' })).status, 404)
})

test('a database from before the worktree columns gains them', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const old = join(dir, 'old.db')
  const legacy = new DatabaseSync(old)
  legacy.exec(`create table nodes (id integer primary key, task_id integer not null, key text not null, title text not null,
    kind text not null default '구현', owner text not null default '작업자', stage text, status text not null default '대기',
    after text not null default '[]', round integer not null default 1, note text not null default '', updated_at integer not null,
    unique (task_id, key))`)
  legacy.close()
  const migrated = createBridge(old, 'ko-KR')
  const columns = (migrated.db.prepare('pragma table_info(nodes)').all() as { name: string }[]).map(c => c.name)
  migrated.db.close()
  assert.ok(columns.includes('worktree') && columns.includes('branch'))
})

test('set_task fills the summary fields, numbers the task, and keeps fields it was not given', async () => {
  await call('POST', '/tasks', { sessionId: 's1', title: '요약 시험', why: '사용자 요청', artifact: 'PR #344', tests: '통과 304, 실패 0' })
  const { json } = await call('POST', '/tasks', { sessionId: 's1', title: '요약 시험', result: 'PR #366 머지해도 됨' })
  assert.equal(json.why, '사용자 요청')
  assert.equal(json.result, 'PR #366 머지해도 됨')
  assert.equal(typeof json.number, 'number')
})

test('archiving moves a task aside, and new activity brings it back', async () => {
  const id = (await call('POST', '/tasks', { sessionId: 's1', title: '보관 시험', stage: '완료' })).json.id
  assert.equal((await call('POST', '/tasks/archive-done')).json.count >= 1, true)
  let state = (await call('GET', '/state')).json
  assert.ok(state.archived.some((t: { id: number }) => t.id === id))
  assert.ok(!state.tasks.some((t: { id: number }) => t.id === id))
  await call('POST', '/questions', { sessionId: 's1', taskTitle: '보관 시험', question: '다시 볼까', options: [{ key: 'a', label: '예' }] })
  state = (await call('GET', '/state')).json
  const back = state.tasks.find((t: { id: number }) => t.id === id)
  assert.equal(back.status, '하는 중')
  assert.ok(back.restored_at)
})

test('agents tie to nodes by their description and log when they end', async () => {
  await call('POST', '/agents', { sessionId: 's1', agents: [{ id: 'ag1', description: '[정산 화면::build] 화면 구현', status: 'running' }] })
  await call('POST', '/agents', { sessionId: 's1', agents: [{ id: 'ag1', description: '[정산 화면::build] 화면 구현', status: 'completed' }] })
  const state = (await call('GET', '/state')).json
  const agent = state.agents.find((a: { id: string }) => a.id === 'ag1')
  assert.deepEqual([agent.task_title, agent.node_key, agent.status], ['정산 화면', 'build', 'completed'])
  assert.ok(state.events.some((e: { kind: string; text: string }) => e.kind === '작업자' && e.text.startsWith('완료')))
})

test('a command reaches the mod at once and records its result', async () => {
  const got = new Promise<{ id: number; kind: string; payload: { agentId: string } }>((resolve, reject) => {
    const req = request({ socketPath, path: '/deliveries?session=s1' }, res => {
      let buffer = ''
      res.on('data', chunk => {
        buffer += chunk
        const match = buffer.match(/event: command\ndata: (.*)\n\n/)
        if (match) {
          resolve(JSON.parse(match[1] ?? '{}'))
          req.destroy()
        }
      })
    })
    req.on('error', error => (error.message.includes('aborted') ? undefined : reject(error)))
    req.end()
  })
  assert.equal((await call('POST', '/commands', { sessionId: 's1', kind: 'explode' })).status, 400)
  const { json } = await call('POST', '/commands', { sessionId: 's1', kind: 'pause', payload: { agentId: 'ag1' } })
  const command = await got
  assert.deepEqual([command.id, command.kind, command.payload.agentId], [json.id, 'pause', 'ag1'])
  await call('POST', `/commands/${json.id}/done`, { result: { ok: true } })
  const row = (await call('GET', `/commands/${json.id}`)).json
  assert.ok(row.done_at)
  assert.deepEqual(row.result, { ok: true })
})

test('usage and settings are stored', async () => {
  await call('POST', '/sessions/usage', { sessionId: 's1', usage: { rateLimits: [{ kind: 'five_hour', percentUsed: 39 }] } })
  await call('POST', '/settings', { key: 'theme', value: 'crt' })
  const state = (await call('GET', '/state')).json
  assert.equal(JSON.parse(state.sessions.find((s: { id: string }) => s.id === 's1').usage).rateLimits[0].percentUsed, 39)
  assert.equal(state.settings.theme, 'crt')
  await call('POST', '/settings', { key: 'theme', value: null })
  assert.equal((await call('GET', '/state')).json.settings.theme, undefined)
})

test('errors read as Korean sentences and keep their status', async () => {
  const { json: q } = await call('POST', '/questions', { sessionId: 's1', question: '색', options: [{ key: 'a', label: '빨강' }, { key: 'b', label: '파랑' }] })
  const wrong = await call('POST', `/questions/${q.id}/answer`, { choice: 'z' })
  assert.equal(wrong.status, 400)
  assert.equal(wrong.json.error, '선택지는 a, b 중에서 골라야 합니다')
  await call('POST', `/questions/${q.id}/answer`, { choice: 'a' })
  assert.equal((await call('POST', `/questions/${q.id}/answer`, { choice: 'b' })).json.error, `Q${q.id}에는 이미 답했습니다`)
  assert.equal((await call('POST', '/outbox', { sessionId: 'nobody', text: 'x' })).json.error, '세션을 찾을 수 없습니다: nobody')
  assert.equal((await call('GET', '/nowhere')).json.error, '없는 경로입니다: GET /nowhere')
})

// Feature area: UI language. The `lang` setting decides how the bridge words errors,
// log lines and the text it sends to sessions; stored values stay Korean.
test('errors, log lines and answers follow the lang setting', async () => {
  await call('POST', '/settings', { key: 'lang', value: 'en' })
  try {
    assert.equal((await call('GET', '/nowhere')).json.error, 'No such route: GET /nowhere')
    const bad = await call('POST', '/tasks', { sessionId: 's1', title: 'x', stage: 'later' })
    assert.equal(bad.json.error, 'Stage must be one of 요구, 설계, 작업, 완료')
    await call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '정산 화면', key: 'review', status: '끝' })
    const last = (await call('GET', '/state')).json.events.at(-1)
    assert.equal(last.kind, '끝')
    assert.equal(last.text, 'Done, Reviewer: 독립 검토')
    const { json: q } = await call('POST', '/questions', { sessionId: 'en1', question: 'Where?', options: [{ key: 'a', label: 'Top' }] })
    const got = firstDelivery('en1')
    await call('POST', `/questions/${q.id}/answer`, { choice: 'a', memo: 'mobile first' })
    assert.equal(
      (await got).text,
      `[Switchboard] Q${q.id} has been answered.\nQuestion: Where?\nChoice: (a) Top\nMemo: mobile first\nContinue the work that was waiting on this answer.`,
    )
  } finally {
    await call('POST', '/settings', { key: 'lang', value: null })
  }
  assert.equal((await call('GET', '/nowhere')).json.error, '없는 경로입니다: GET /nowhere')
})

test('the answer text and node log lines in each language', () => {
  const q = { id: 7, question: '색', options: JSON.stringify([{ key: 'a', label: '빨강' }]), choice: null, memo: '알아서' } as never
  assert.match(deliveryText(q), /^\[Switchboard\] Q7 답이 왔습니다\.\n질문: 색\n고른 것: 없음 \(메모만 보냄\)\n메모: 알아서/)
  assert.match(deliveryText(q, 'ja'), /^\[Switchboard\] Q7 に回答がありました。/)
  assert.match(deliveryText(q, 'zh-CN'), /选择：无/)
  assert.equal(nodeEventText('지금', '사용자', 'Pick', 1, false, '', 'en'), 'Started, User: Pick')
  assert.equal(nodeEventText('지금', '검토자', 'Check', 3, true, 'PR #1', 'en'), 'Restarted, Reviewer: Check (round 3) / PR #1')
})

test('a later plan may put a node after one an earlier plan made', async () => {
  const plan = (nodes: unknown[]) => call('POST', '/nodes', { sessionId: 's1', taskTitle: '나눠 올리기', nodes })
  assert.equal((await plan([{ key: 'b', title: '첫 노드' }])).status, 200)
  assert.equal((await plan([{ key: 'c', title: '다음 노드', after: ['b'] }])).status, 200)
  const bad = await plan([{ key: 'd', title: '없는 선행', after: ['zz'] }])
  assert.equal(bad.status, 400)
  assert.equal(bad.json.error, '노드 d의 선행 노드를 찾을 수 없습니다: zz')
  // Keys of another task do not count.
  assert.equal((await call('POST', '/nodes', { sessionId: 's1', taskTitle: '다른 작업', nodes: [{ key: 'e', title: 'e', after: ['b'] }] })).status, 400)
})

test('node status events name the owner and mark a restart', async () => {
  assert.equal(nodeEventText('끝', '작업자', '화면 구현', 1, false), '완료, 서브에이전트: 화면 구현')
  assert.equal(nodeEventText('지금', '검토자', '독립 검토', 2, true), '다시 시작, 검토자: 독립 검토 (2회차)')
  await call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '정산 화면', key: 'review', status: '끝' })
  await call('POST', '/nodes/status', { sessionId: 's1', taskTitle: '정산 화면', key: 'review', status: '지금' })
  const texts = (await call('GET', '/state')).json.events.map((e: { text: string }) => e.text)
  assert.ok(texts.includes('완료, 검토자: 독립 검토'))
  assert.ok(texts.includes('다시 시작, 검토자: 독립 검토 (2회차)'))
})

test('a command goes once to an open stream, and every pending one to a new stream', async () => {
  await call('POST', '/sessions', { id: 's-cmd', cwd: '/work/cmd' })
  const open = frames('s-cmd', 'command', 2)
  await new Promise(resolve => setTimeout(resolve, 50))
  const first = (await call('POST', '/commands', { sessionId: 's-cmd', kind: 'report' })).json.id
  const second = (await call('POST', '/commands', { sessionId: 's-cmd', kind: 'sync' })).json.id
  const got = await open
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(got.map(c => c.id), [first, second])
  const fresh = await frames('s-cmd', 'command', 2)
  assert.deepEqual(fresh.map(c => c.id), [first, second])
})

test('archive-done can stay inside one project and leaves a restored task alone', async () => {
  await call('POST', '/sessions', { id: 's-p1', cwd: '/work/alpha' })
  await call('POST', '/sessions', { id: 's-p2', cwd: '/work/beta' })
  const a = (await call('POST', '/tasks', { sessionId: 's-p1', title: '알파 끝', stage: '완료' })).json.id
  const b = (await call('POST', '/tasks', { sessionId: 's-p2', title: '베타 끝', stage: '완료' })).json.id
  assert.equal((await call('POST', '/tasks/archive-done', { project: 'alpha' })).json.count, 1)
  let state = (await call('GET', '/state')).json
  assert.ok(state.archived.some((t: { id: number }) => t.id === a))
  assert.ok(state.tasks.some((t: { id: number }) => t.id === b))
  await call('POST', `/tasks/${a}/restore`)
  await call('POST', '/tasks/archive-done')
  state = (await call('GET', '/state')).json
  assert.ok(state.tasks.some((t: { id: number }) => t.id === a), 'restored task stays')
  assert.ok(state.archived.some((t: { id: number }) => t.id === b))
  await new Promise(resolve => setTimeout(resolve, 5))
  await call('POST', '/tasks', { sessionId: 's-p1', title: '알파 끝', now: '다시 손봄' })
  await call('POST', '/tasks/archive-done', { project: 'alpha' })
  assert.ok((await call('GET', '/state')).json.archived.some((t: { id: number }) => t.id === a), 'archived again after new activity')
})

test('two folders with the same name become two projects', async () => {
  assert.equal(projectName('/a/web', []), 'web')
  assert.equal(projectName('/b/web', [{ project: 'web', cwd: '/a/web' }]), 'b/web')
  assert.equal(projectName('/a/web', [{ project: 'web', cwd: '/a/web' }]), 'web')
  assert.equal((await call('POST', '/sessions', { id: 'w1', cwd: '/a/web' })).json.project, 'web')
  assert.equal((await call('POST', '/sessions', { id: 'w2', cwd: '/b/web' })).json.project, 'b/web')
  assert.equal((await call('POST', '/sessions', { id: 'w3', cwd: '/a/web' })).json.project, 'web')
  // Registering again on reconnect keeps the name.
  assert.equal((await call('POST', '/sessions', { id: 'w2', cwd: '/b/web' })).json.project, 'b/web')
})

test('state counts answers per project and lists every running task', async () => {
  const state = (await call('GET', '/state')).json
  const total = Object.values(state.answeredByProject as Record<string, number>).reduce((a, b) => a + b, 0)
  assert.equal(total, state.answeredCount)
  assert.ok(state.answeredByProject['music-app'] >= 1)
  const db = bridge.db
  const insert = db.prepare("insert into tasks (session_id, project, title, status, created_at, updated_at) values ('s-many', 'many', ?, ?, ?, ?)")
  for (let i = 0; i < 210; i++) insert.run(`대기 ${i}`, '대기', Date.now() + 1000, Date.now() + 1000)
  insert.run('오래 돈 작업', '하는 중', 1, 1)
  const after = (await call('GET', '/state')).json
  assert.ok(after.tasks.some((t: { title: string }) => t.title === '오래 돈 작업'))
  db.exec("delete from tasks where session_id = 's-many'")
})

test('pruning keeps questions and drops old delivered, done and stale rows', async () => {
  const db = bridge.db
  const later = Date.now() + 8 * 24 * 3600_000
  await call('POST', '/sessions', { id: 's-old', cwd: '/work/old' })
  db.prepare("insert into commands (session_id, kind, created_at) values ('s-old', 'report', 1)").run()
  db.prepare("insert into commands (session_id, kind, created_at, done_at) values ('s1', 'report', 1, 1)").run()
  db.prepare("insert into outbox (session_id, text, created_at, delivered) values ('s1', '오래된 것', 1, 1)").run()
  db.prepare("insert into agents (id, session_id, status, created_at, updated_at) values ('old-ag', 's1', 'completed', 1, 1)").run()
  const questions = (db.prepare('select count(*) n from questions').get() as { n: number }).n
  bridge.prune(later)
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  assert.equal(count("select count(*) n from commands where session_id = 's-old'"), 0)
  assert.equal(count('select count(*) n from commands where done_at = 1'), 0)
  assert.equal(count("select count(*) n from outbox where text = '오래된 것'"), 0)
  assert.equal(count("select count(*) n from agents where id = 'old-ag'"), 0)
  assert.equal(count('select count(*) n from questions'), questions)
})

test('the socket and the database are private to their owner', () => {
  assert.equal(statSync(socketPath).mode & 0o777, 0o600)
  assert.equal(statSync(join(dir, 'ide.db')).mode & 0o777, 0o600)
})

// Dynamic debugging routes (bridge/debug.ts).
describe('dynamic debugging', () => {
  test('a comment is kept per page, sending marks it 보냄, and it survives a new bridge on the same database', async () => {
    const page = 'http://127.0.0.1:8980/inspect'
    const added = await call('POST', '/comments', {
      url: `${page}#top`,
      place: '본문 › 현황판 쪽 › "미시작" 꼬리표',
      css: 'main > span.badge',
      element: 'span "미시작"',
      text: '색을 진하게',
      shot: '/tmp/shot.png',
    })
    assert.equal(added.status, 200)
    assert.deepEqual([added.json.url, added.json.status, added.json.sent_at], [page, '열림', null])
    await call('POST', '/comments', { url: 'http://127.0.0.1:8980/other', text: '다른 쪽' })
    assert.equal((await call('POST', '/comments', { url: page, text: ' ' })).status, 400)

    const listed = (await call('GET', `/comments?url=${encodeURIComponent(page)}`)).json.comments
    assert.deepEqual(listed.map((c: { text: string }) => c.text), ['색을 진하게'])

    const sent = await call('POST', '/comments/status', { ids: [added.json.id], status: '보냄', sessionId: 's1' })
    assert.equal(sent.json.count, 1)
    assert.equal((await call('POST', '/comments/status', { ids: [added.json.id], status: '지움' })).status, 400)
    const after = (await call('GET', `/comments?url=${encodeURIComponent(page)}&status=${encodeURIComponent('보냄')}`)).json.comments[0]
    assert.equal(after.session_id, 's1')
    assert.ok(after.sent_at)

    const again = createBridge(join(dir, 'ide.db'), 'ko-KR')
    const kept = again.db.prepare('select status, place from comments where id = ?').get(added.json.id) as { status: string; place: string }
    again.close()
    assert.deepEqual({ ...kept }, { status: '보냄', place: '본문 › 현황판 쪽 › "미시작" 꼬리표' })

    await call('POST', '/comments/status', { ids: [added.json.id], status: '해결' })
    const resolved = (await call('GET', `/comments?url=${encodeURIComponent(page)}`)).json.comments[0]
    assert.equal(resolved.status, '해결')
    assert.ok(resolved.resolved_at)
    assert.equal((await call('POST', `/comments/${added.json.id}`, { text: '색을 더 진하게' })).json.text, '색을 더 진하게')
    assert.equal((await call('POST', `/comments/${added.json.id}/delete`)).json.deleted, true)
    assert.equal((await call('GET', `/comments?url=${encodeURIComponent(page)}`)).json.comments.length, 0)
    assert.equal((await call('POST', `/comments/${added.json.id}/delete`)).status, 404)
  })

  test('open_in_ide registers the dev target and tells the IDE through its stream', async () => {
    const got = new Promise<{ type: string; open: { url: string; restart: boolean; target: { id: string; port: number } } }>((resolve, reject) => {
      const req = request({ socketPath, path: '/stream' }, res => {
        let buffer = ''
        res.on('data', chunk => {
          buffer += chunk
          const match = buffer.match(/data: (\{"type":"devOpen".*)\n\n/)
          if (match) {
            resolve(JSON.parse(match[1] ?? '{}'))
            req.destroy()
          }
        })
      })
      req.on('error', error => (error.message.includes('aborted') ? undefined : reject(error)))
      req.end()
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal((await call('POST', '/dev/open', { url: 'ftp://x' })).status, 400)
    const opened = await call('POST', '/dev/open', { url: '127.0.0.1:8951', name: '검수 앱', repo: '/tmp/app', command: 'pnpm dev', sessionId: 's1' })
    assert.equal(opened.status, 200)
    assert.deepEqual([opened.json.created, opened.json.restart, opened.json.ideWatching], [true, true, true])
    // Kept for an app that was still starting when the request came.
    assert.equal((await call('GET', '/dev/open')).json.open.id, opened.json.id)
    const event = await got
    assert.equal(event.open.url, 'http://127.0.0.1:8951')
    assert.equal(event.open.target.port, 8951)
    const targets = (await call('GET', '/state')).json.settings.devTargets
    assert.deepEqual(targets.map((t: { name: string }) => t.name), ['검수 앱'])

    const reopened = await call('POST', '/dev/open', { url: 'http://127.0.0.1:8951/list' })
    assert.deepEqual([reopened.json.created, reopened.json.restart, reopened.json.target.id], [false, false, event.open.target.id])
    assert.equal((await call('GET', '/state')).json.settings.devTargets.length, 1)
    assert.equal((await call('GET', '/dev/open')).json.open.id, reopened.json.id)
  })

  test('live sessions are the ones holding their delivery stream open', async () => {
    const req = request({ socketPath, path: '/deliveries?session=live-1' })
    req.on('error', () => undefined)
    req.end()
    await eventually(async () => (await call('GET', '/sessions/live')).json.ids.includes('live-1'))
    req.destroy()
    await eventually(async () => !(await call('GET', '/sessions/live')).json.ids.includes('live-1'))
  })
})

describe('agent CLIs other than Claude Code', () => {
  test('a database from before the agent columns gains them, and its sessions are Claude', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const old = join(dir, 'old-agents.db')
    const legacy = new DatabaseSync(old)
    legacy.exec(`create table sessions (id text primary key, project text not null, cwd text not null,
      started_at integer not null, last_seen integer not null)`)
    legacy.exec("insert into sessions values ('old-1', 'web', '/work/web', 1, 1)")
    legacy.close()
    const migrated = createBridge(old)
    const row = migrated.db.prepare('select agent, terminal from sessions where id = ?').get('old-1') as { agent: string; terminal: string }
    migrated.close()
    assert.deepEqual([row.agent, row.terminal], ['claude', ''])
  })

  test('a session names its agent and terminal, keeps them on a bare reconnect, and /state returns them', async () => {
    assert.equal((await call('POST', '/sessions', { id: 'cx1', cwd: '/work/cli-app', agent: 'Codex!' })).status, 400)
    assert.equal((await call('POST', '/sessions', { id: 'cx1', cwd: '/work/cli-app', terminal: 'a b' })).status, 400)
    await call('POST', '/sessions', { id: 'cx1', cwd: '/work/cli-app', agent: 'codex', terminal: 'r1-t2' })
    await call('POST', '/sessions', { id: 'cx1', cwd: '/work/cli-app' })
    await call('POST', '/sessions', { id: 'cl1', cwd: '/work/cli-app' })
    const sessions = (await call('GET', '/state')).json.sessions as { id: string; agent: string; terminal: string }[]
    const pick = (id: string) => sessions.find(s => s.id === id)
    assert.deepEqual([pick('cx1')?.agent, pick('cx1')?.terminal], ['codex', 'r1-t2'])
    assert.deepEqual([pick('cl1')?.agent, pick('cl1')?.terminal], ['claude', ''])
  })

  test('seen keeps a session fresh without a change event, and says when the bridge does not know it', async () => {
    await call('POST', '/sessions', { id: 'cx2', cwd: '/work/cli-app', agent: 'gemini' })
    bridge.db.prepare('update sessions set last_seen = 5 where id = ?').run('cx2')
    assert.equal((await call('POST', '/sessions/seen', { sessionId: 'cx2' })).status, 200)
    const row = bridge.db.prepare('select last_seen from sessions where id = ?').get('cx2') as { last_seen: number }
    assert.ok(row.last_seen > 5)
    assert.equal((await call('POST', '/sessions/seen', { sessionId: 'nobody' })).status, 404)
  })

  test('take hands over answers and messages once, oldest first, and turns only prompt commands back', async () => {
    await call('POST', '/sessions', { id: 'cx3', cwd: '/work/cli-app', agent: 'codex' })
    const { json: q } = await call('POST', '/questions', { sessionId: 'cx3', question: '어느 쪽으로', options: [{ key: 'a', label: '왼쪽' }] })
    await call('POST', `/questions/${q.id}/answer`, { choice: 'a' })
    await call('POST', '/outbox', { sessionId: 'cx3', text: '화면 코멘트 하나' })
    const report = (await call('POST', '/commands', { sessionId: 'cx3', kind: 'report' })).json.id
    const pause = (await call('POST', '/commands', { sessionId: 'cx3', kind: 'pause', payload: { agentId: 'x' } })).json.id

    const taken = (await call('POST', '/deliveries/take', { sessionId: 'cx3' })).json
    assert.deepEqual(taken.items.map((i: { id: string }) => i.id), [`q${q.id}`, taken.items[1].id])
    assert.match(taken.items[0].text, /\[Switchboard\] Q\d+ 답이 왔습니다/)
    assert.equal(taken.items[1].text, '화면 코멘트 하나')
    assert.deepEqual(taken.commands.map((c: { id: number; kind: string }) => [c.id, c.kind]), [[report, 'report']])
    assert.ok((await call('GET', `/commands/${pause}`)).json.result.error)

    const again = (await call('POST', '/deliveries/take', { sessionId: 'cx3' })).json
    assert.deepEqual([again.items.length, again.commands.length], [0, 0])
    const state = (await call('GET', '/state')).json
    assert.equal(state.questions.find((one: { id: number }) => one.id === q.id).delivered, 1)
    assert.equal((await call('POST', '/deliveries/take', { sessionId: 'nobody' })).status, 404)
  })

  test('the bridge goes by what a session says it can do, not by its agent', async () => {
    // A Claude Code session from before abilities, an MCP session with none, and one whose hooks send the turn's end.
    await call('POST', '/sessions', { id: 'ab-old', cwd: '/w/ab' })
    await call('POST', '/sessions', { id: 'ab-none', cwd: '/w/ab', agent: 'qwen', abilities: [] })
    await call('POST', '/sessions', { id: 'ab-turn', cwd: '/w/ab', agent: 'qwen', abilities: ['turnEnd', 'approvals', 'nonsense'] })
    const row = bridge.db.prepare('select abilities from sessions where id = ?').get('ab-turn') as { abilities: string }
    assert.equal(row.abilities, 'turnEnd,approvals')
    const textFor = async (to: string) => {
      await call('POST', '/messages', { sessionId: 'ab-old', to: [to], text: '상태 알려 줘' })
      const items = (await call('POST', '/deliveries/take', { sessionId: to })).json.items as { text: string }[]
      return items.map(i => i.text).join('\n')
    }
    assert.match(await textFor('ab-turn'), /마지막 답변이 그대로 결과로 전달됩니다/)
    assert.doesNotMatch(await textFor('ab-none'), /마지막 답변이 그대로 결과로 전달됩니다/)
    // Registering again without `abilities` keeps them (an older client says nothing).
    await call('POST', '/sessions', { id: 'ab-turn', cwd: '/w/ab' })
    assert.equal((bridge.db.prepare('select abilities from sessions where id = ?').get('ab-turn') as { abilities: string }).abilities, 'turnEnd,approvals')
  })

  test('a turn end with no ids answers what went into the session before the turn started', async () => {
    await call('POST', '/sessions', { id: 'te-ask', cwd: '/w/te' })
    await call('POST', '/sessions', { id: 'te-cli', cwd: '/w/te', agent: 'copilot', abilities: ['turnEnd'] })
    const sent = (await call('POST', '/messages', { sessionId: 'te-ask', to: ['te-cli'], text: '빌드 결과 알려 줘' })).json
    // The app types it in (taken), then the person's prompt starts the turn.
    await call('POST', '/deliveries/take', { sessionId: 'te-cli' })
    const since = Date.now()
    // A message that comes after the turn started is not this turn's.
    const later = (await call('POST', '/messages', { sessionId: 'te-ask', to: ['te-cli'], text: '하나 더' })).json
    await new Promise(r => setTimeout(r, 2100))
    await call('POST', '/deliveries/take', { sessionId: 'te-cli' })
    const end = (await call('POST', '/messages/turn-end', { sessionId: 'te-cli', answer: '빌드 통과', since })).json
    assert.equal(end.relayed, 1)
    const reply = (await call('POST', '/deliveries/take', { sessionId: 'te-ask' })).json.items as { text: string }[]
    assert.equal(reply.length, 1)
    assert.match(reply[0]!.text, /빌드 통과/)
    // The later one waits for its own turn, and is answered at the next end.
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'te-cli', answer: '하나 더 끝' })).json.relayed, 1)
    assert.notEqual(sent.ids[0], later.ids[0])
  })

  test('with hold, a prompt command stays open until the caller closes it after typing', async () => {
    await call('POST', '/sessions', { id: 'cx4', cwd: '/work/cli-app', agent: 'codex' })
    const report = (await call('POST', '/commands', { sessionId: 'cx4', kind: 'report' })).json.id
    const pause = (await call('POST', '/commands', { sessionId: 'cx4', kind: 'pause', payload: { agentId: 'x' } })).json.id
    const first = (await call('POST', '/deliveries/take', { sessionId: 'cx4', hold: true })).json
    assert.deepEqual(first.commands.map((c: { id: number }) => c.id), [report])
    // One it cannot type is closed at once, with the reason.
    assert.ok((await call('GET', `/commands/${pause}`)).json.result.error)
    assert.equal((await call('GET', `/commands/${report}`)).json.done_at, null)
    // Not typed (the terminal closed): the next take hands it over again.
    const second = (await call('POST', '/deliveries/take', { sessionId: 'cx4', hold: true })).json
    assert.deepEqual(second.commands.map((c: { id: number }) => c.id), [report])
    await call('POST', `/commands/${report}/done`, { result: { ok: true } })
    assert.deepEqual((await call('POST', '/deliveries/take', { sessionId: 'cx4', hold: true })).json.commands, [])
  })
})

describe('messages between sessions', () => {
  const take = async (sessionId: string) => (await call('POST', '/deliveries/take', { sessionId })).json.items as { id: string; text: string }[]
  // A session whose delivery stream stays open counts as live (heldReply waits only for live ones).
  const hold = (sessionId: string) => {
    const req = request({ socketPath, path: `/deliveries?session=${sessionId}` })
    req.on('error', () => undefined)
    req.end()
    return req
  }

  test('a request reads as collaborator input with how to answer, and the reply goes back once', async () => {
    for (const [id, cwd] of [['pa', '/w/front'], ['pb', '/w/back']]) await call('POST', '/sessions', { id, cwd })
    assert.equal((await call('POST', '/messages', { sessionId: 'pa', to: ['pa'], text: 'x' })).status, 400)
    assert.equal((await call('POST', '/messages', { sessionId: 'pa', to: ['nobody'], text: 'x' })).status, 404)
    const sent = (await call('POST', '/messages', { sessionId: 'pa', to: ['pb'], text: '주문 API 응답 형식을 알려줘', requestKey: 'toolu_p1' })).json
    assert.equal(sent.ids.length, 1)
    assert.deepEqual((await call('POST', '/messages', { sessionId: 'pa', to: ['pb'], text: '주문 API 응답 형식을 알려줘', requestKey: 'toolu_p1' })).json, { ids: sent.ids, duplicate: true })
    const [got] = await take('pb')
    assert.equal(got?.id, sent.ids[0])
    assert.match(got!.text, /front \(pa\)에서 온 메시지/)
    assert.match(got!.text, /협업자 입력/)
    assert.match(got!.text, new RegExp(`replyTo "${sent.ids[0]}"`))
    assert.match(got!.text, /마지막 답변이 그대로 결과로/)
    assert.match(got!.text, /--- 메시지 시작 \(경계 [0-9a-f]{12}\) ---\n주문 API 응답 형식을 알려줘\n--- 메시지 끝 \(경계 [0-9a-f]{12}\) ---$/)

    // A reply needs no `to`, wants no answer, and the turn's end then sends nothing more.
    assert.equal((await call('POST', '/messages', { sessionId: 'pa', replyTo: sent.ids[0], text: 'x' })).status, 400)
    const reply = (await call('POST', '/messages', { sessionId: 'pb', replyTo: sent.ids[0], text: '상태: 완료\n결과: { id, items }\n근거: api/orders.ts' })).json
    assert.equal(reply.ids.length, 1)
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'pb', ids: sent.ids, answer: '끝' })).json.relayed, 0)
    const [back] = await take('pa')
    assert.match(back!.text, new RegExp(`요청 ${sent.ids[0]}의 답`))
    assert.match(back!.text, /보낸 세션 이름으로 시작해/)
    assert.doesNotMatch(back!.text, /send_to_session으로 결과를 보내세요/)
  })

  test('a request the turn ended without answering gets the last answer, once', async () => {
    const sent = (await call('POST', '/messages', { sessionId: 'pa', to: ['pb'], text: '테스트 돌려줘' })).json
    await take('pb')
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'pb', ids: sent.ids, answer: '' })).json.relayed, 0)
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'pb', ids: sent.ids, answer: '상태: 완료' })).json.relayed, 1)
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'pb', ids: sent.ids, answer: '상태: 완료' })).json.relayed, 0)
    // The empty turn told the sender no answer was coming; a later answer still comes.
    const items = await take('pa')
    assert.equal(items.length, 2)
    assert.match(items[0]!.text, /답 없이 턴을 끝내/)
    assert.match(items[1]!.text, /상태: 완료\n--- 메시지 끝/)
  })

  test('information wants no answer and the turn end relays nothing', async () => {
    const sent = (await call('POST', '/messages', { sessionId: 'pa', to: ['pb'], text: '배포 끝남', expectsReply: false })).json
    const [got] = await take('pb')
    assert.match(got!.text, /답장이나 확인을 보내지 마세요/)
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'pb', ids: sent.ids, answer: '알겠습니다' })).json.relayed, 0)
  })

  test('answers to a request sent to several live sessions come together', async () => {
    await call('POST', '/sessions', { id: 'pc', cwd: '/w/infra' })
    const streams = [hold('pb'), hold('pc')]
    await new Promise(resolve => setTimeout(resolve, 50))
    const sent = (await call('POST', '/messages', { sessionId: 'pa', to: ['pb', 'pc'], text: '각자 의견' })).json
    assert.equal(sent.ids.length, 2)
    await call('POST', '/messages', { sessionId: 'pb', replyTo: sent.ids[0], text: 'b 의견' })
    assert.equal((await take('pa')).length, 0)
    await call('POST', '/messages', { sessionId: 'pc', replyTo: sent.ids[1], text: 'c 의견' })
    assert.deepEqual((await take('pa')).map(item => item.text.split('\n').at(-2)), ['b 의견', 'c 의견'])
    for (const stream of streams) stream.destroy()
    await take('pb')
    await take('pc')
  })

  test('a forwarded question is answered by the session it went to', async () => {
    const q = (await call('POST', '/questions', { sessionId: 'pa', question: '캐시 만료를 몇 분으로', options: [{ key: 'a', label: '5분' }, { key: 'b', label: '30분' }], recommend: 'a' })).json
    assert.equal((await call('POST', `/questions/${q.id}/forward`, { to: 'pa' })).status, 400)
    const fwd = (await call('POST', `/questions/${q.id}/forward`, { to: 'pb' })).json
    const [got] = await take('pb')
    assert.equal(got!.id, fwd.message)
    assert.match(got!.text, new RegExp(`front \\(pa\\)의 결정 질문\\(Q${q.id}\\)을`))
    assert.match(got!.text, /\(a\) 5분 \(질문한 세션의 추천\)/)
    const reply = (await call('POST', '/messages', { sessionId: 'pb', replyTo: fwd.message, text: 'b\n트래픽이 적어서 길게' })).json
    assert.equal(reply.answered, `Q${q.id}`)
    const row = (await call('GET', '/state')).json.questions.find((one: { id: number }) => one.id === q.id)
    assert.equal(row.status, 'answered')
    assert.equal(row.choice, 'b')
    assert.match(row.memo, /back \(pb\)의 답: b\n트래픽이 적어서 길게/)
    assert.equal((await call('POST', `/questions/${q.id}/forward`, { to: 'pb' })).status, 409)
    await take('pa')
  })

  test('the sender is told when no answer will come: an interrupted turn, a session gone, one missing too long', async () => {
    for (const [id, cwd] of [['na', '/w/na'], ['nb', '/w/nb'], ['nc', '/w/nc']]) await call('POST', '/sessions', { id, cwd })
    // Interrupted: the turn carrying the request ended aborted.
    const one = (await call('POST', '/messages', { sessionId: 'na', to: ['nb'], text: '빌드 고쳐줘' })).json
    await take('nb')
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'nb', ids: one.ids, answer: '', aborted: true })).json.relayed, 0)
    const [interrupted] = await take('na')
    assert.match(interrupted!.text, new RegExp(`요청 ${one.ids[0]}: 그 세션의 턴이 중단되어 답이 오지 않습니다`))
    await call('POST', '/messages/turn-end', { sessionId: 'nb', ids: one.ids, answer: '', aborted: true })
    assert.equal((await take('na')).length, 0)

    // Gone: a recipient with no stream for OFFLINE_NOTE_MS, told once.
    const two = (await call('POST', '/messages', { sessionId: 'na', to: ['nc'], text: '로그 봐줘' })).json
    bridge.checkNoReplies(Date.now() + 3 * 60_000)
    bridge.checkNoReplies(Date.now() + 4 * 60_000)
    const offline = await take('na')
    assert.equal(offline.length, 1)
    assert.match(offline[0]!.text, new RegExp(`요청 ${two.ids[0]}: 그 세션의 연결이 끊겨`))

    // Missing too long from a request to several: told only once some answer came.
    const streams = [hold('nb'), hold('nc')]
    await new Promise(resolve => setTimeout(resolve, 50))
    const three = (await call('POST', '/messages', { sessionId: 'na', to: ['nb', 'nc'], text: '각자 의견' })).json
    bridge.checkNoReplies(Date.now() + 16 * 60_000)
    assert.equal((await take('na')).length, 0)
    await call('POST', '/messages', { sessionId: 'nb', replyTo: three.ids[0], text: 'b 의견' })
    bridge.checkNoReplies(Date.now() + 16 * 60_000)
    for (const stream of streams) stream.destroy()
    const late = await take('na')
    assert.equal(late.length, 2)
    assert.match(late[0]!.text, /b 의견\n--- 메시지 끝/)
    assert.match(late[1]!.text, new RegExp(`요청 ${three.ids[1]}: 15분 안에 답이 없어 먼저 온 답부터`))
    await take('nb')
    await take('nc')
  })

  test('held answers go in with a turn that starts anyway, or with what the person types', async () => {
    for (const [id, cwd] of [['ha', '/w/ha'], ['hb', '/w/hb'], ['hc', '/w/hc']]) await call('POST', '/sessions', { id, cwd })
    const streams = [hold('hb'), hold('hc')]
    await new Promise(resolve => setTimeout(resolve, 50))
    const sent = (await call('POST', '/messages', { sessionId: 'ha', to: ['hb', 'hc'], text: '각자 의견' })).json
    await call('POST', '/messages', { sessionId: 'hb', replyTo: sent.ids[0], text: 'b 의견' })
    assert.equal((await take('ha')).length, 0)
    // The person writes from the app: that turn takes the held answer along.
    await call('POST', '/outbox', { sessionId: 'ha', text: '진행 상황 알려줘' })
    const items = await take('ha')
    assert.equal(items.length, 2)
    assert.match(items[0]!.text, /b 의견\n--- 메시지 끝/)

    // The person types in the terminal: the mod takes what is held for that prompt.
    const again = (await call('POST', '/messages', { sessionId: 'ha', to: ['hb', 'hc'], text: '다시 의견' })).json
    await call('POST', '/messages', { sessionId: 'hc', replyTo: again.ids[1], text: 'c 의견' })
    const released = (await call('POST', '/messages/release', { sessionId: 'ha' })).json.items
    assert.equal(released.length, 1)
    assert.match(released[0].text, /c 의견\n--- 메시지 끝/)
    assert.equal((await call('POST', '/messages/release', { sessionId: 'ha' })).json.items.length, 0)
    for (const stream of streams) stream.destroy()
    await take('hb')
    await take('hc')
  })

  test('hand-offs that start from one request stop at eight', async () => {
    const ids = ['da', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9']
    for (const id of ids) await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    // da asks d1 and d2; d1, working on it, hands on to five more: seven in this run.
    const root = (await call('POST', '/messages', { sessionId: 'da', to: ['d1', 'd2'], text: '조사해줘' })).json
    await take('d1')
    assert.equal((await call('POST', '/messages', { sessionId: 'd1', to: ['d3', 'd4', 'd5', 'd6', 'd7'], text: '나눠서 조사' })).status, 200)
    await take('d3')
    // d3 may add one, not two; a reply is never counted.
    const full = await call('POST', '/messages', { sessionId: 'd3', to: ['d8', 'd9'], text: '더 나눠서' })
    assert.equal(full.status, 400)
    assert.match(full.json.error, /이미 8번입니다/)
    assert.equal((await call('POST', '/messages', { sessionId: 'd3', to: ['d8'], text: '마지막 하나' })).status, 200)
    assert.equal((await call('POST', '/messages', { sessionId: 'd1', replyTo: root.ids[0], text: '상태: 완료' })).status, 200)
    // A session that works on nothing starts a run of its own.
    assert.equal((await call('POST', '/messages', { sessionId: 'd9', to: ['d8'], text: '새 일' })).status, 200)
    for (const id of ids) await take(id)
  })

  test('a sender cancels its own requests: one not delivered never goes in, one delivered is closed and told', async () => {
    for (const [id, cwd] of [['ca', '/w/ca'], ['cb', '/w/cb']]) await call('POST', '/sessions', { id, cwd })
    const queued = (await call('POST', '/messages', { sessionId: 'ca', to: ['cb'], text: '나중 일' })).json
    assert.equal((await call('POST', '/messages/cancel', { sessionId: 'cb', ids: queued.ids })).status, 400)
    assert.deepEqual((await call('POST', '/messages/cancel', { sessionId: 'ca', ids: queued.ids })).json.results, { [queued.ids[0]]: 'queued' })
    assert.equal((await take('cb')).length, 0)

    const working = (await call('POST', '/messages', { sessionId: 'ca', to: ['cb'], text: '긴 일' })).json
    await take('cb')
    assert.deepEqual((await call('POST', '/messages/cancel', { sessionId: 'ca', ids: working.ids, reason: '방향이 바뀜' })).json.results, { [working.ids[0]]: 'noted' })
    assert.deepEqual((await call('POST', '/messages/cancel', { sessionId: 'ca', ids: working.ids })).json.results, { [working.ids[0]]: 'done' })
    // The turn's end relays nothing for it, and the note waits for the next turn.
    assert.equal((await call('POST', '/messages/turn-end', { sessionId: 'cb', ids: working.ids, answer: '반쯤 함', aborted: true })).json.relayed, 0)
    assert.equal((await take('ca')).length, 0)
    assert.equal((await take('cb')).length, 0)
    await call('POST', '/outbox', { sessionId: 'cb', text: '다음 일' })
    const items = await take('cb')
    assert.equal(items.length, 2)
    assert.match(items[0]!.text, new RegExp(`요청 취소: .*요청 ${working.ids[0]}\n취소 이유: 방향이 바뀜`))
  })

  test("a Claude Code recipient's mod is asked to stop, and its answer decides 'stopped'", async () => {
    await call('POST', '/sessions', { id: 'cc', cwd: '/w/cc' })
    const working = (await call('POST', '/messages', { sessionId: 'ca', to: ['cc'], text: '긴 일' })).json
    await take('cc')
    const command = frames('cc', 'command', 1)
    const cancelled = call('POST', '/messages/cancel', { sessionId: 'ca', ids: working.ids })
    const [got] = await command
    assert.equal(got.kind, 'cancel')
    assert.deepEqual(got.payload.ids, working.ids)
    // The stream above closed once it read the command; the cancel still waits for the answer.
    await call('POST', `/commands/${got.id}/done`, { result: { stopped: true } })
    assert.deepEqual((await cancelled).json.results, { [working.ids[0]]: 'stopped' })
  })

  test('a request being typed in, or already in a running prompt, counts as delivered when cancelled', async () => {
    // The app took it to type into a terminal and has not acknowledged it yet.
    await call('POST', '/sessions', { id: 'ch', cwd: '/w/ch' })
    const typing = (await call('POST', '/messages', { sessionId: 'ca', to: ['ch'], text: '타이핑 중인 일' })).json
    assert.equal((await call('POST', '/deliveries/take', { sessionId: 'ch', hold: true })).json.items.length, 1)
    assert.deepEqual((await call('POST', '/messages/cancel', { sessionId: 'ca', ids: typing.ids })).json.results, { [typing.ids[0]]: 'noted' })
    await call('POST', `/deliveries/${typing.ids[0]}/ack`)
    await call('POST', '/outbox', { sessionId: 'ch', text: '다음 일' })
    assert.match((await take('ch'))[0]!.text, new RegExp(`요청 취소: .*요청 ${typing.ids[0]}`))

    // Taken to type, but the terminal closed first: released, it is still waiting when cancelled.
    const untyped = (await call('POST', '/messages', { sessionId: 'ca', to: ['ch'], text: '못 친 일' })).json
    await call('POST', '/deliveries/take', { sessionId: 'ch', hold: true })
    await call('POST', '/deliveries/unhold', { ids: untyped.ids })
    assert.deepEqual((await call('POST', '/messages/cancel', { sessionId: 'ca', ids: untyped.ids })).json.results, { [untyped.ids[0]]: 'queued' })

    // The mod put it in the prompt now running, with other work, so the turn goes on.
    await call('POST', '/sessions', { id: 'cm', cwd: '/w/cm' })
    const running = (await call('POST', '/messages', { sessionId: 'ca', to: ['cm'], text: '같이 들어간 일' })).json
    const command = frames('cm', 'command', 1)
    const cancelled = call('POST', '/messages/cancel', { sessionId: 'ca', ids: running.ids })
    const [got] = await command
    await call('POST', `/commands/${got.id}/done`, { result: { stopped: false, reached: running.ids } })
    assert.deepEqual((await cancelled).json.results, { [running.ids[0]]: 'noted' })
  })

  test('peers list the other sessions with their task, connected first', async () => {
    await call('POST', '/tasks', { sessionId: 'pb', title: '주문 API', now: '응답 형식 정리' })
    const stream = hold('pb')
    await new Promise(resolve => setTimeout(resolve, 50))
    const { peers } = (await call('GET', '/sessions/peers?session=pa')).json
    assert.ok(!peers.some((p: { id: string }) => p.id === 'pa'))
    assert.equal(peers[0].id, 'pb')
    assert.equal(peers[0].live, true)
    assert.equal(peers[0].task, '주문 API')
    stream.destroy()
  })
})

describe('hardening', () => {
  test('the person-only routes answer only the app key, whoever else reaches the socket', async () => {
    const asOther = (method: string, path: string, body: unknown): Promise<number> =>
      new Promise((resolve, reject) => {
        const req = request({ socketPath, method, path, headers: { 'content-type': 'application/json', 'x-switchboard-app': 'b'.repeat(64) } }, res => {
          res.resume()
          res.on('end', () => resolve(res.statusCode ?? 0))
        })
        req.on('error', reject)
        req.end(JSON.stringify(body))
      })
    await call('POST', '/sessions', { id: 'ak', cwd: '/w/ak' })
    const ask = (await call('POST', '/approvals', { sessionId: 'ak', tool: 'Bash', summary: 'rm -rf /tmp/x', requestKey: 'toolu_ak' })).json.id
    for (const [method, path, body] of [
      ['POST', `/approvals/${ask}/answer`, { decision: 'allow' }],
      ['POST', '/presence', { away: true }],
      ['POST', '/settings', { key: 'customAgents', value: [] }],
      ['GET', '/telegram', undefined],
      ['POST', '/telegram/token', { token: null }],
      ['POST', '/routines', { name: 'x' }],
      ['POST', '/commands', { sessionId: 'ak', kind: 'transcript' }],
      ['GET', '/app/check', undefined],
    ] as const) assert.equal(await asOther(method, path, body), 403, path)
    assert.equal((await call('GET', `/approvals/${ask}`)).json.status, 'pending')
    // Questions, messages and waits stay open to the switchboard command.
    const q = (await call('POST', '/questions', { sessionId: 'ak', question: '계속?', options: [{ key: 'a', label: '예' }] })).json
    assert.equal(await asOther('POST', `/questions/${q.id}/answer`, { choice: 'a' }), 200)
    assert.equal((await call('GET', '/health')).json.app, true)
    await call('POST', `/approvals/${ask}/answer`, { decision: 'deny' })
    await call('POST', '/deliveries/take', { sessionId: 'ak' })
  })

  const raw = (method: string, path: string, body?: string): Promise<number> =>
    new Promise((resolve, reject) => {
      const req = request({ socketPath, method, path, headers: { 'content-type': 'application/json' } }, res => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      })
      // The bridge drops a body over the limit mid-way: any error here means refused.
      req.on('error', () => resolve(0))
      void reject
      if (body !== undefined) req.write(body)
      req.end()
    })

  test('a path with dot segments or encoded separators reaches no route', async () => {
    assert.equal(await raw('POST', '/waits/../routines/1/delete?/close', '{}'), 400)
    assert.equal(await raw('POST', '/waits/%2e%2e/routines/1/delete', '{}'), 400)
    assert.equal(await raw('POST', '/waits/1%2fclose', '{}'), 400)
    // An encoded slash in the query is fine.
    assert.equal(await raw('GET', `/comments?url=${encodeURIComponent('http://127.0.0.1:1/x')}`), 200)
  })

  test('a session closes only its own wait', async () => {
    for (const id of ['wa', 'wb']) await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    const wait = (await call('POST', '/waits', { sessionId: 'wa', note: '빌드' })).json
    assert.equal((await call('POST', `/waits/${wait.id}/close`, { sessionId: 'wb' })).status, 403)
    assert.equal((await call('POST', `/waits/${wait.id}/close`, { sessionId: 'wa' })).status, 200)
  })

  test('a body over the limit is refused', async () => {
    assert.notEqual(await raw('POST', '/outbox', `{"sessionId":"x","text":"${'a'.repeat(9 * 1024 * 1024)}"}`), 200)
    assert.equal((await call('GET', '/health')).status, 200)
    // The debugging routes (bridge/debug.ts) read with the same cap.
    assert.notEqual(await raw('POST', '/comments', `{"url":"http://127.0.0.1:1/big","text":"${'a'.repeat(9 * 1024 * 1024)}"}`), 200)
    assert.equal((await call('GET', `/comments?url=${encodeURIComponent('http://127.0.0.1:1/big')}`)).json.comments.length, 0)
  })

  test('a long agent description does not stall the bridge', async () => {
    await call('POST', '/sessions', { id: 'rd', cwd: '/w/rd' })
    const started = Date.now()
    await call('POST', '/agents', { sessionId: 'rd', agents: [{ id: 'g1', description: `[${'a::'.repeat(200_000)}`, type: 'x', status: 'running' }] })
    assert.ok(Date.now() - started < 2000)
  })

  test('the browser takes only the actions its tools name', async () => {
    assert.equal((await call('POST', '/browser/act', { sessionId: 'rd', action: 'evaluate', args: {} })).status, 503)
  })

  test('two sessions cannot keep handing requests back and forth', async () => {
    for (const id of ['pp', 'pq']) await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    let last = 0
    for (let i = 0; i < 9; i++) {
      const sent = await call('POST', '/messages', { sessionId: 'pp', to: ['pq'], text: `요청 ${i}` })
      last = sent.status
      if (sent.status === 200) await call('POST', '/messages', { sessionId: 'pq', replyTo: sent.json.ids[0], text: '상태: 완료' })
    }
    assert.equal(last, 429)
    await call('POST', '/deliveries/take', { sessionId: 'pp' })
    await call('POST', '/deliveries/take', { sessionId: 'pq' })
  })
})

describe('scheduled prompts and waits', () => {
  const take = async (sessionId: string) => (await call('POST', '/deliveries/take', { sessionId })).json.items as { id: string; text: string }[]
  const runs = async (routineId: number) =>
    ((await call('GET', '/state')).json.routineRuns as { routine_id: number; status: string; failure: string; result: string }[]).filter(r => r.routine_id === routineId)
  const open = (sessionId: string) => {
    const req = request({ socketPath, path: `/deliveries?session=${sessionId}` })
    req.on('error', () => undefined)
    req.end()
    return req
  }

  test('a routine goes to a session of the agent it names, never to another agent in the project', async () => {
    assert.equal((await call('POST', '/routines', { name: 'x', prompt: 'y', project: 'mixed', cwd: '/w/mixed', agent: 'bad agent!', schedule: { kind: 'daily', time: '09:00' } })).status, 400)
    const { json: r } = await call('POST', '/routines', { name: '코덱스 점검', prompt: '테스트를 돌려 줘', project: 'mixed', cwd: '/w/mixed', agent: 'codex', schedule: { kind: 'daily', time: '09:00' } })
    assert.equal(r.agent, 'codex')
    // A Claude Code session of the same project is not the one.
    await call('POST', '/sessions', { id: 'mx-claude', cwd: '/w/mixed' })
    const claude = open('mx-claude')
    await call('POST', `/routines/${r.id}/run`)
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual((await runs(r.id)).map(run => run.status), ['waiting'])
    await call('POST', '/sessions', { id: 'mx-codex', cwd: '/w/mixed', agent: 'codex' })
    const codex = open('mx-codex')
    await new Promise(resolve => setTimeout(resolve, 50))
    const [run] = await runs(r.id)
    assert.equal(run!.status, 'sent')
    assert.equal(((await call('GET', '/state')).json.routineRuns as { routine_id: number; session_id: string }[]).find(one => one.routine_id === r.id)!.session_id, 'mx-codex')
    claude.destroy()
    codex.destroy()
    await call('POST', `/routines/${r.id}/delete`)
  })

  test('a run waits for a session of its project, goes in, and ends quiet', async () => {
    assert.equal((await call('POST', '/routines', { name: 'x', prompt: 'y', project: 'p', cwd: '/w', schedule: { kind: 'interval', every: 1 } })).status, 400)
    const { json: r } = await call('POST', '/routines', {
      name: '의존성 점검', prompt: 'pnpm outdated를 보고 올릴 것만 알려줘', project: 'sched', cwd: '/w/sched', schedule: { kind: 'daily', time: '09:00' },
    })
    assert.equal(typeof r.next_at, 'number')
    await call('POST', `/routines/${r.id}/run`)
    assert.deepEqual((await runs(r.id)).map(run => run.status), ['waiting'])

    await call('POST', '/sessions', { id: 'sch-1', cwd: '/w/sched' })
    const stream = open('sch-1')
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual((await runs(r.id)).map(run => run.status), ['sent'])
    const [got] = await take('sch-1')
    assert.match(got!.text, /예약 프롬프트 '의존성 점검'/)
    assert.match(got!.text, /routine_no_update/)
    assert.match(got!.text, /pnpm outdated를 보고 올릴 것만 알려줘$/)

    // A second run while the first one still runs is skipped.
    await call('POST', `/routines/${r.id}/run`)
    assert.deepEqual((await runs(r.id)).map(run => run.status), ['sent', 'skipped'])

    assert.equal((await call('POST', '/routines/report', { sessionId: 'sch-1', kind: 'quiet' })).status, 200)
    await call('POST', '/messages/turn-end', { sessionId: 'sch-1', ids: [got!.id], answer: '새로 올릴 것 없음' })
    assert.equal((await runs(r.id))[0]!.status, 'quiet')
    assert.equal((await call('POST', '/routines/report', { sessionId: 'sch-1', kind: 'quiet' })).status, 400)

    // Failed, and interrupted.
    await call('POST', `/routines/${r.id}/run`)
    const [second] = await take('sch-1')
    await call('POST', '/routines/report', { sessionId: 'sch-1', kind: 'failed', reason: '레지스트리에 닿지 못함' })
    await call('POST', '/messages/turn-end', { sessionId: 'sch-1', ids: [second!.id], answer: '실패' })
    await call('POST', `/routines/${r.id}/run`)
    const [third] = await take('sch-1')
    await call('POST', '/messages/turn-end', { sessionId: 'sch-1', ids: [third!.id], answer: '', aborted: true })
    const last = await runs(r.id)
    assert.deepEqual(last.map(run => run.status), ['quiet', 'skipped', 'failed', 'failed'])
    assert.equal(last[2]!.failure, '레지스트리에 닿지 못함')
    assert.equal(last[3]!.failure, '세션의 응답이 중단됨')
    stream.destroy()
    await call('POST', `/routines/${r.id}/delete`)
    assert.equal((await runs(r.id)).length, 0)
  })

  test('a routine whose runs keep failing in a session switches itself off until saved again', async () => {
    const schedule = { kind: 'once', at: '2099-01-01T09:00' }
    const { json: r } = await call('POST', '/routines', { name: '깨진 점검', prompt: 'p', project: 'flaky', cwd: '/w/flaky', schedule })
    // A run that never found a session spent nothing and does not count.
    await call('POST', `/routines/${r.id}/run`)
    bridge.tickRoutines(Date.now() + 31 * 60_000)
    await call('POST', '/sessions', { id: 'fl-1', cwd: '/w/flaky' })
    const stream = open('fl-1')
    await new Promise(resolve => setTimeout(resolve, 50))
    const fail = async () => {
      await call('POST', `/routines/${r.id}/run`)
      const [got] = await take('fl-1')
      await call('POST', '/routines/report', { sessionId: 'fl-1', kind: 'failed', reason: '토큰 만료' })
      await call('POST', '/messages/turn-end', { sessionId: 'fl-1', ids: [got!.id], answer: '' })
    }
    const routine = async () => (await call('GET', '/state')).json.routines.find((row: { id: number }) => row.id === r.id)
    for (let i = 1; i < ROUTINE_FAIL_LIMIT; i++) await fail()
    assert.deepEqual([(await routine()).enabled, (await routine()).failed_off], [1, 0])
    await fail()
    assert.deepEqual([(await routine()).enabled, (await routine()).failed_off], [0, 1])
    assert.equal((await runs(r.id)).filter(run => run.status === 'failed').length, ROUTINE_FAIL_LIMIT + 1)

    // Switched back on, it counts again from there.
    await call('POST', '/routines', { ...(await routine()), schedule, enabled: true })
    assert.deepEqual([(await routine()).enabled, (await routine()).failed_off], [1, 0])
    await fail()
    assert.equal((await routine()).enabled, 1)
    stream.destroy()
    await call('POST', `/routines/${r.id}/delete`)
  })

  test('a run whose session is at its usage limit tells the app so, and says why it did not run', async () => {
    // The app's stream, where 'routine-open' asks it for a terminal.
    const events: { type?: string; routineId?: number; limited?: boolean }[] = []
    const app = request({ socketPath, path: '/stream', headers: { 'x-switchboard-app': APP_KEY } }, res => {
      let buffer = ''
      res.on('data', chunk => {
        buffer += chunk
        for (const m of buffer.matchAll(/event: change\ndata: (.*)\n\n/g)) events.push(JSON.parse(m[1] ?? '{}'))
        buffer = buffer.slice(buffer.lastIndexOf('\n\n') + 2)
      })
    })
    app.on('error', () => undefined)
    app.end()
    const asked = async () => {
      let found: (typeof events)[number] | undefined
      await eventually(async () => {
        bridge.tickRoutines()
        found = events.find(e => e.type === 'routine-open' && e.routineId === r.id)
        return found !== undefined
      })
      events.length = 0
      return found!
    }
    const { json: r } = await call('POST', '/routines', { name: '한도 점검', prompt: 'p', project: 'capped', cwd: '/w/capped', schedule: { kind: 'once', at: '2099-01-01T09:00' } })
    // No session there at all: a terminal is what it needs.
    await call('POST', `/routines/${r.id}/run`)
    assert.equal((await asked()).limited, false)
    bridge.tickRoutines(Date.now() + 31 * 60_000)
    assert.equal((await runs(r.id)).at(-1)!.failure, '연결된 세션이 30분 동안 없어 실행하지 못함')

    await call('POST', '/sessions', { id: 'cp-1', cwd: '/w/capped' })
    const stream = open('cp-1')
    await new Promise(resolve => setTimeout(resolve, 50))
    const later = new Date(Date.now() + 3600_000).toISOString()
    await call('POST', '/sessions/usage', { sessionId: 'cp-1', usage: { rateLimits: [{ kind: 'five_hour', percentUsed: 100, resetsAt: later }] } })
    await call('POST', `/routines/${r.id}/run`)
    assert.equal((await asked()).limited, true)
    assert.deepEqual([(await runs(r.id)).at(-1)!.status, await take('cp-1')], ['waiting', []])
    bridge.tickRoutines(Date.now() + 31 * 60_000)
    assert.deepEqual([(await runs(r.id)).at(-1)!.status, (await runs(r.id)).at(-1)!.failure], ['failed', '세션이 사용량 한도에 걸려 30분 동안 실행하지 못함'])
    // It reached no session, so it does not count toward switching the routine off.
    assert.equal((await call('GET', '/state')).json.routines.find((row: { id: number }) => row.id === r.id).enabled, 1)

    // The window open again: the run goes to that session.
    await call('POST', '/sessions/usage', { sessionId: 'cp-1', usage: { rateLimits: [{ kind: 'five_hour', percentUsed: 3, resetsAt: later }] } })
    await call('POST', `/routines/${r.id}/run`)
    assert.equal((await runs(r.id)).at(-1)!.status, 'sent')
    stream.destroy()
    await call('POST', `/routines/${r.id}/delete`)
    await new Promise(resolve => { app.destroy(); setTimeout(resolve, 300) })
  })

  test('a run due long ago follows the missed policy; a once switches itself off', async () => {
    const make = async (missed: string, schedule: object) =>
      (await call('POST', '/routines', { name: missed, prompt: 'p', project: 'gone', cwd: '/w/gone', schedule, missed })).json
    const skip = await make('skip', { kind: 'daily', time: '09:00' })
    const once = await make('run-once', { kind: 'daily', time: '09:00' })
    const at = Date.now()
    bridge.db.prepare('update routines set next_at = ? where id in (?, ?)').run(at - 3600_000, skip.id, once.id)
    bridge.tickRoutines(at)
    assert.deepEqual((await runs(skip.id)).map(run => run.status), ['missed'])
    assert.deepEqual((await runs(once.id)).map(run => run.status), ['waiting'])
    const later = new Date(at + 3600_000)
    const pad = (n: number) => String(n).padStart(2, '0')
    const one = await make('skip', { kind: 'once', at: `${later.getFullYear()}-${pad(later.getMonth() + 1)}-${pad(later.getDate())}T${pad(later.getHours())}:${pad(later.getMinutes())}` })
    bridge.tickRoutines(one.next_at)
    const row = (await call('GET', '/state')).json.routines.find((r: { id: number }) => r.id === one.id)
    assert.deepEqual([row.enabled, row.next_at], [0, null])
    // Switching it back on without a new time would show it on and never run it.
    await call('POST', '/routines', { ...row, schedule: { kind: 'once', at: '2020-01-01T09:00' }, enabled: true })
    const again = (await call('GET', '/state')).json.routines.find((r: { id: number }) => r.id === one.id)
    assert.deepEqual([again.enabled, again.next_at], [0, null])
    for (const r of [skip, once, one]) await call('POST', `/routines/${r.id}/delete`)
  })

  test('deleting a routine takes back its prompt still waiting; saving one that is gone is a 404', async () => {
    const { json: r } = await call('POST', '/routines', { name: '지울 점검', prompt: '로그를 봐줘', project: 'gone-r', cwd: '/w/gone-r', schedule: { kind: 'daily', time: '09:00' } })
    await call('POST', '/sessions', { id: 'gr-1', cwd: '/w/gone-r' })
    const stream = open('gr-1')
    await new Promise(resolve => setTimeout(resolve, 50))
    await call('POST', `/routines/${r.id}/run`)
    assert.deepEqual((await runs(r.id)).map(run => run.status), ['sent'])
    await call('POST', `/routines/${r.id}/delete`)
    stream.destroy()
    assert.deepEqual(await take('gr-1'), [])
    const saved = await call('POST', '/routines', { id: r.id, name: '지울 점검', prompt: 'p', project: 'gone-r', cwd: '/w/gone-r', schedule: { kind: 'daily', time: '09:00' } })
    assert.equal(saved.status, 404)
    assert.ok(!(await call('GET', '/state')).json.routines.some((row: { id: number }) => row.id === r.id))
  })

  test('a wait goes back into its session when it fires', async () => {
    await call('POST', '/sessions', { id: 'wt-1', cwd: '/w/wait' })
    const { json } = await call('POST', '/waits', { sessionId: 'wt-1', note: 'CI가 끝나면 결과를 보고 배포 여부 판단' })
    assert.match(json.id, /^w\d+$/)
    assert.equal((await call('GET', '/waits?session=wt-1')).json.waits.length, 1)
    await call('POST', `/waits/${json.id}/fire`, { payload: 'CI 통과 (12분)' })
    const [got] = await take('wt-1')
    assert.match(got!.text, new RegExp(`기다리던 일\\(${json.id}\\)이 일어났습니다`))
    assert.match(got!.text, /기다린 이유: CI가 끝나면/)
    // What the shell command carried is fenced: it may come from another session as well as the person.
    assert.match(got!.text, /함께 온 내용:\n.+\n--- 메시지 시작 \(경계 ([0-9a-f]{12})\) ---\nCI 통과 \(12분\)\n--- 메시지 끝 \(경계 \1\) ---/)
    assert.equal((await call('POST', `/waits/${json.id}/fire`, {})).status, 404)
    assert.equal((await call('GET', '/waits?session=wt-1')).json.waits.length, 0)
  })
})

describe("the database over the bridge's life", () => {
  test('a stopped bridge closes its database: the WAL is folded in and removed', async () => {
    const home = mkdtempSync(join(tmpdir(), 'sb-sig-'))
    const db = join(home, 'ide.db')
    const sock = join(home, 'b.sock')
    const child = spawn(process.execPath, [join(import.meta.dirname, 'server.ts')], {
      env: { ...process.env, CLAUDE_IDE_SOCKET: sock, CLAUDE_IDE_DB: db },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await new Promise<void>((resolve, reject) => {
      let out = ''
      child.stdout!.on('data', chunk => {
        out += String(chunk)
        if (out.includes('listening')) resolve()
        if (out.includes('not started')) reject(new Error(out))
      })
      child.on('error', reject)
    })
    await new Promise<void>((resolve, reject) => {
      const req = request({ socketPath: sock, method: 'POST', path: '/sessions', headers: { 'content-type': 'application/json' } }, res => {
        res.resume()
        res.on('end', () => resolve())
      })
      req.on('error', reject)
      req.end(JSON.stringify({ id: 'sig-1', cwd: '/w/sig' }))
    })
    assert.ok(existsSync(`${db}-wal`))
    const exited = new Promise<number | null>(resolve => child.on('exit', code => resolve(code)))
    child.kill('SIGTERM')
    assert.equal(await exited, 0)
    assert.ok(!existsSync(`${db}-wal`))
    const check = new DatabaseSync(db)
    assert.equal((check.prepare("select count(*) n from sessions where id = 'sig-1'").get() as { n: number }).n, 1)
    check.close()
    rmSync(home, { recursive: true, force: true })
  })

  test("the app's own bridge takes the socket over from one a session started without the key", async () => {
    const home = mkdtempSync(join(tmpdir(), 'sb-take-'))
    const sock = join(home, 'b.sock')
    const child = spawn(process.execPath, [join(import.meta.dirname, 'server.ts')], {
      env: { ...process.env, CLAUDE_IDE_SOCKET: sock, CLAUDE_IDE_DB: join(home, 'keyless.db') },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await new Promise<void>((resolve, reject) => {
      let out = ''
      child.stdout!.on('data', chunk => {
        out += String(chunk)
        if (out.includes('listening')) resolve()
        if (out.includes('not started')) reject(new Error(out))
      })
      child.on('error', reject)
    })
    const exited = new Promise<number | null>(resolve => child.on('exit', code => resolve(code)))
    // Without the key it refuses, as before.
    const keyless = createBridge(join(home, 'second.db'), 'ko-KR')
    await assert.rejects(listen(keyless.server, sock), /이미|already|すでに|已在/)
    keyless.db.close()
    const own = createBridge(join(home, 'own.db'), 'ko-KR', { appKey: APP_KEY })
    await listen(own.server, sock, true)
    assert.equal(await exited, 0)
    const health = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const req = request({ socketPath: sock, path: '/health' }, res => {
        let text = ''
        res.on('data', chunk => (text += String(chunk)))
        res.on('end', () => resolve(JSON.parse(text)))
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(health.app, true)
    own.close()
    rmSync(home, { recursive: true, force: true })
  })

  test('pruning checkpoints the WAL back to nothing', async () => {
    await call('POST', '/sessions', { id: 'wal-1', cwd: '/w/wal' })
    for (let i = 0; i < 20; i++) await call('POST', '/events', { sessionId: 'wal-1', text: `기록 ${i} ${'x'.repeat(400)}` })
    assert.ok(statSync(join(dir, 'ide.db-wal')).size > 0)
    bridge.prune()
    assert.equal(statSync(join(dir, 'ide.db-wal')).size, 0)
  })

  test("a write waits for another connection's lock instead of failing", async () => {
    // Another thread holds the write lock for 300 ms (this one blocks while the bridge waits).
    const other = new Worker(
      `const { DatabaseSync } = require('node:sqlite')
       const { parentPort, workerData } = require('node:worker_threads')
       const db = new DatabaseSync(workerData)
       db.exec('begin immediate')
       parentPort.postMessage('locked')
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
       db.exec('commit')
       db.close()`,
      { eval: true, workerData: join(dir, 'ide.db') },
    )
    const done = new Promise(resolve => other.once('exit', resolve))
    await new Promise(resolve => other.once('message', resolve))
    const reply = await call('POST', '/sessions', { id: 'busy-1', cwd: '/w/busy' })
    await done
    assert.equal(reply.status, 200)
  })

  test("a timer's work that fails is logged, not the end of the bridge", () => {
    const home = mkdtempSync(join(tmpdir(), 'sb-tick-'))
    const path = join(home, 'ide.db')
    createBridge(path, 'ko-KR').close()
    // A routine due now whose schedule cannot be read: tickRoutines throws on it.
    const raw = new DatabaseSync(path)
    raw.prepare("insert into routines (project, cwd, name, prompt, schedule, next_at, created_at, updated_at) values ('p', '/w', 'n', 'x', 'not json', 1, 1, 1)").run()
    raw.close()
    const logged: string[] = []
    const log = console.log
    console.log = (text: unknown) => void logged.push(String(text))
    try {
      createBridge(path, 'ko-KR').close()
    } finally {
      console.log = log
    }
    assert.ok(logged.some(line => /routines failed/.test(line)))
    rmSync(home, { recursive: true, force: true })
  })
})

describe('retention and the size of /state', () => {
  const DAY = 24 * 3600_000

  test('pruning drops what is long finished and sessions long gone, never what still waits', () => {
    const home = mkdtempSync(join(tmpdir(), 'sb-keep-'))
    const own = createBridge(join(home, 'ide.db'), 'ko-KR')
    const db = own.db
    const at = Date.now()
    const old = at - 40 * DAY
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
    const session = db.prepare('insert into sessions (id, project, cwd, started_at, last_seen) values (?, ?, ?, 1, ?)')
    session.run('gone', 'p', '/w/p', old)
    session.run('older', 'p', '/w/p', old + DAY)
    session.run('asked', 'p', '/w/p', old)
    session.run('owed', 'p', '/w/p', old)
    session.run('recent', 'p', '/w/p', at)
    session.run('only', 'solo', '/w/solo', old)
    db.prepare("insert into questions (session_id, project, question, created_at) values ('asked', 'p', '아직 기다림', ?)").run(old)
    db.prepare("insert into questions (session_id, project, question, status, created_at, answered_at, delivered) values ('owed', 'p', '답 전달 전', 'answered', ?, ?, 0)").run(old, old)
    // Messages for a session that never came back go; one for a recent session stays however old.
    db.prepare("insert into outbox (session_id, text, created_at) values ('gone', '못 받음', ?)").run(old)
    db.prepare("insert into outbox (session_id, text, created_at) values ('recent', '받을 것', ?)").run(old)
    // A scheduled prompt whose run was deleted closes instead of going in empty.
    db.prepare("insert into outbox (session_id, kind, text, created_at, expects_reply, routine_run) values ('recent', '예약', '', ?, 1, 9999)").run(at)
    db.prepare("insert into routines (id, project, cwd, name, prompt, schedule, created_at, updated_at) values (1, 'p', '/w/p', 'r', 'x', '{}', 1, 1)").run()
    const run = db.prepare('insert into routine_runs (routine_id, scheduled_for, created_at, status, finished_at) values (1, ?, ?, ?, ?)')
    for (let i = 0; i < 25; i++) run.run(old, old, 'done', old)
    run.run(old, old, 'sent', null)
    db.prepare("insert into approvals (session_id, project, tool, summary, status, created_at, answered_at) values ('recent', 'p', 'Bash', 'ls', 'allow', ?, ?)").run(old, old)
    db.prepare("insert into approvals (session_id, project, tool, summary, status, created_at) values ('recent', 'p', 'Bash', 'pwd', 'pending', ?)").run(old)
    db.prepare('insert into telegram_approvals (approval_id, message_id) values (1, 10)').run()
    db.prepare("insert into waits (session_id, note, created_at, fired_at) values ('recent', '끝난 것', ?, ?)").run(old, old)
    const fired = Number(db.prepare("insert into waits (session_id, note, created_at, fired_at) values ('recent', '전달 전', ?, ?)").run(old, old).lastInsertRowid)
    db.prepare("insert into outbox (session_id, text, created_at, wait_id) values ('recent', '', ?, ?)").run(at, fired)
    db.prepare("insert into waits (session_id, note, created_at) values ('recent', '열린 것', ?)").run(old)
    db.prepare('insert into telegram_messages (question_id, message_id, created_at) values (1, 20, ?)').run(old)
    db.prepare('insert into telegram_messages (question_id, message_id, created_at) values (999, 21, ?)').run(old)

    own.prune(at)
    // 'only' is the newest of its project; 'older' is not, and 'gone' has nothing waiting.
    const sessions = (db.prepare('select id from sessions order by id').all() as { id: string }[]).map(r => r.id)
    assert.deepEqual(sessions, ['asked', 'only', 'owed', 'recent'])
    assert.deepEqual((db.prepare('select text from outbox where wait_id is null and routine_run is null').all() as { text: string }[]).map(r => r.text), ['받을 것'])
    assert.equal(count('select count(*) n from outbox where routine_run = 9999 and delivered = 1 and answered = 1'), 1)
    // The newest 20 runs stay: the one still running and 19 finished.
    assert.equal(count("select count(*) n from routine_runs where status = 'done'"), 19)
    assert.equal(count("select count(*) n from routine_runs where status = 'sent'"), 1)
    assert.deepEqual((db.prepare('select status from approvals').all() as { status: string }[]).map(r => r.status), ['pending'])
    assert.equal(count('select count(*) n from telegram_approvals'), 0)
    assert.deepEqual((db.prepare('select note from waits order by id').all() as { note: string }[]).map(r => r.note), ['전달 전', '열린 것'])
    assert.deepEqual((db.prepare('select question_id from telegram_messages').all() as { question_id: number }[]).map(r => r.question_id), [1])
    own.close()
    rmSync(home, { recursive: true, force: true })
  })

  test('/state sends the live, recent and needed sessions, not every one ever seen', async () => {
    await call('POST', '/sessions', { id: 'cap-now', cwd: '/w/cap' })
    const insert = bridge.db.prepare("insert into sessions (id, project, cwd, started_at, last_seen, usage) values (?, ?, '/w/many', 1, ?, '{}')")
    for (let i = 0; i < 400; i++) insert.run(`many-${i}`, 'many', 1000 + i)
    // Seen long ago, but the only one of its project (its folder), or with a question still waiting.
    insert.run('lone-1', 'lone', 1)
    bridge.db.prepare("insert into questions (session_id, project, question, created_at) values ('many-0', 'many', '오래된 세션의 질문', 1)").run()
    const sessions = (await call('GET', '/state')).json.sessions as { id: string }[]
    const ids = new Set(sessions.map(s => s.id))
    assert.ok(sessions.length < 400, String(sessions.length))
    assert.ok(!ids.has('many-1'))
    for (const id of ['many-0', 'lone-1', 'many-399', 'cap-now']) assert.ok(ids.has(id), id)
    bridge.db.exec("delete from questions where session_id = 'many-0'")
    bridge.db.exec("delete from sessions where id like 'many-%' or id = 'lone-1'")
  })

  test('the hot lookups read through an index, not the whole table', () => {
    const plan = (sql: string, args: (string | number)[]) =>
      (bridge.db.prepare(`explain query plan ${sql}`).all(...args) as { detail: string }[]).map(r => r.detail).join(' | ')
    for (const [sql, args] of [
      ['select * from outbox where session_id = ? and delivered = 0 order by id', ['s']],
      ["select session_id from outbox where group_key = ? and id != ? and answered = 0 and no_reply = ''", ['g', 1]],
      ["select count(*) as n from outbox where chain = ? and from_session != '' and expects_reply = 1", [1]],
      ['select count(*) as n from outbox where from_session = ? and session_id = ? and expects_reply = 1 and created_at > ?', ['a', 'b', 1]],
      ["select * from outbox where from_session != '' and expects_reply = 1 and answered = 0 and cancelled = 0 and no_reply = '' and question_id is null", []],
      ["select * from questions where session_id = ? and status = 'answered' and delivered = 0 order by id", ['s']],
      ["select project, count(*) n from questions where status = 'answered' group by project", []],
      ["select * from questions where status = 'answered' order by answered_at desc limit 50", []],
      ["select id from routine_runs where (status = 'waiting' and created_at < ?) or (status = 'sent' and created_at < ?)", [1, 1]],
    ] as [string, (string | number)[]][]) {
      assert.doesNotMatch(plan(sql, args), /SCAN (outbox|questions|routine_runs)(?! USING)/, sql)
    }
  })

  test('memory lets go of a session once its stream closes', async () => {
    await call('POST', '/sessions', { id: 'mem-1', cwd: '/w/mem' })
    const base = bridge.memory()
    const stream = request({ socketPath, path: '/deliveries?session=mem-1' })
    stream.on('error', () => undefined)
    stream.end()
    await new Promise(resolve => stream.on('response', resolve))
    await call('POST', '/sessions/activity', { sessionId: 'mem-1', state: 'working', openTools: 0 })
    assert.equal(bridge.memory().streams, base.streams + 1)
    assert.ok((await call('GET', '/state')).json.activity['mem-1'])
    stream.destroy()
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(bridge.memory().streams, base.streams)
    assert.equal((await call('GET', '/state')).json.activity['mem-1'], undefined)
    assert.equal(bridge.memory().offlineSince, base.offlineSince + 1)
    // Past OFFLINE_NOTE_MS its close time says nothing more, and goes too.
    bridge.forgetGone(Date.now() + OFFLINE_NOTE_MS)
    assert.equal(bridge.memory().offlineSince, 0)
    // Activity reported without a stream ends after a day.
    await call('POST', '/sessions/activity', { sessionId: 'mem-1', state: 'idle', openTools: 0 })
    bridge.forgetGone(Date.now() + 25 * 3600_000)
    assert.equal((await call('GET', '/state')).json.activity['mem-1'], undefined)
  })
})

// A trigger makes a later statement of a route fail, as a crash between statements would:
// the earlier ones of the same route must not stay.
describe('writes that belong together', () => {
  const failing = (name: string, sql: string) => {
    bridge.db.exec(`create trigger ${name} ${sql} begin select raise(abort, 'boom'); end`)
    return () => bridge.db.exec(`drop trigger ${name}`)
  }
  const count = (sql: string, ...args: (string | number)[]) => (bridge.db.prepare(sql).get(...args) as { n: number }).n

  test('a request that starts a run is never kept without its chain', async () => {
    for (const id of ['tx-a', 'tx-b']) await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    const drop = failing('tx_chain', "before update of chain on outbox when new.from_session = 'tx-a'")
    const sent = await call('POST', '/messages', { sessionId: 'tx-a', to: ['tx-b'], text: '빌드 봐줘' })
    drop()
    assert.equal(sent.status, 400)
    assert.equal(count("select count(*) n from outbox where from_session = 'tx-a'"), 0)
  })

  test('taking deliveries marks all of them or none', async () => {
    await call('POST', '/sessions', { id: 'tx-t', cwd: '/w/tx-t' })
    const { json: q } = await call('POST', '/questions', { sessionId: 'tx-t', question: '진행?', options: [{ key: 'a', label: '예' }] })
    await call('POST', `/questions/${q.id}/answer`, { choice: 'a' })
    await call('POST', '/outbox', { sessionId: 'tx-t', text: '화면 코멘트' })
    await call('POST', '/commands', { sessionId: 'tx-t', kind: 'report' })
    const drop = failing('tx_take', "before update of done_at on commands when new.session_id = 'tx-t'")
    assert.equal((await call('POST', '/deliveries/take', { sessionId: 'tx-t' })).status, 400)
    drop()
    assert.equal(count('select delivered n from questions where id = ?', q.id), 0)
    assert.equal(count("select count(*) n from outbox where session_id = 'tx-t' and delivered = 0"), 1)
    assert.equal((await call('POST', '/deliveries/take', { sessionId: 'tx-t' })).json.items.length, 2)
  })

  test('a cancel closes each request together with its note', async () => {
    for (const id of ['tx-c', 'tx-r']) await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    const { json: sent } = await call('POST', '/messages', { sessionId: 'tx-c', to: ['tx-r'], text: '로그 정리' })
    await call('POST', '/deliveries/take', { sessionId: 'tx-r' })
    const drop = failing('tx_cancel', "before insert on outbox when new.session_id = 'tx-r' and new.piggyback = 1")
    assert.equal((await call('POST', '/messages/cancel', { sessionId: 'tx-c', ids: sent.ids })).status, 400)
    drop()
    assert.equal(count('select cancelled n from outbox where id = ?', Number(sent.ids[0].slice(1))), 0)
    await call('POST', '/messages/cancel', { sessionId: 'tx-c', ids: sent.ids })
    await call('POST', '/deliveries/take', { sessionId: 'tx-r' })
  })

  test('a new task is not kept without the summary fields it came with', async () => {
    await call('POST', '/sessions', { id: 'tx-k', cwd: '/w/tx-k' })
    const drop = failing('tx_task', "before update of why on tasks when new.why = 'boom'")
    assert.equal((await call('POST', '/tasks', { sessionId: 'tx-k', title: '반쪽 작업', why: 'boom' })).status, 400)
    drop()
    assert.equal(count("select count(*) n from tasks where session_id = 'tx-k'"), 0)
  })
})

describe('delegate: work handed to another agent', () => {
  // The app's stream (GET /stream), where 'delegate-open' tells it to open a terminal.
  const appStream = () => {
    const events: any[] = []
    const req = request({ socketPath, path: '/stream', headers: { 'x-switchboard-app': APP_KEY } }, res => {
      let buffer = ''
      res.on('data', chunk => {
        buffer += chunk
        for (const m of buffer.matchAll(/event: change\ndata: (.*)\n\n/g)) events.push(JSON.parse(m[1] ?? '{}'))
        buffer = buffer.slice(buffer.lastIndexOf('\n\n') + 2)
      })
    })
    req.on('error', () => undefined)
    req.end()
    // Closing it tells the bridge the app went away (telegram, phones): let that finish here.
    return { events, close: () => new Promise(resolve => { req.destroy(); setTimeout(resolve, 300) }) }
  }
  const noApp = (method: string, path: string, body: unknown) =>
    new Promise<number>(resolve => {
      const req = request({ socketPath, method, path, headers: { 'content-type': 'application/json' } }, res => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.end(JSON.stringify(body))
    })

  test('with the app there, the session that comes up in its terminal gets the work, and its answer comes back', async () => {
    await call('POST', '/sessions', { id: 'dg-from', cwd: '/w/shop' })
    // No app to open a terminal: refused, so the session asks a connected one instead.
    assert.equal((await call('POST', '/delegations', { sessionId: 'dg-from', agent: 'codex', task: '테스트를 고쳐 줘' })).status, 409)
    const app = appStream()
    await eventually(async () => (await call('GET', '/state')).json.sessions !== undefined && app.events !== undefined)
    let made: any = { status: 0 }
    await eventually(async () => {
      made = await call('POST', '/delegations', { sessionId: 'dg-from', agent: 'codex', task: '테스트를 고쳐 줘', requestKey: 'toolu_d1' })
      return made.status === 200
    })
    assert.match(made.json.id, /^d\d+$/)
    const id = Number(made.json.id.slice(1))
    // The same call again (a lost reply) finds the same work.
    assert.deepEqual((await call('POST', '/delegations', { sessionId: 'dg-from', agent: 'codex', task: '테스트를 고쳐 줘', requestKey: 'toolu_d1' })).json, { id: made.json.id, duplicate: true })
    await eventually(async () => app.events.some(e => e.type === 'delegate-open' && e.delegationId === id))
    const listed = (await call('GET', '/state')).json.delegations.find((d: any) => d.id === id)
    assert.deepEqual([listed.agent, listed.cwd, listed.status, listed.terminal, listed.task], ['codex', '/w/shop', 'waiting', undefined, undefined])
    // Only the app names the terminal.
    assert.equal(await noApp('POST', `/delegations/${id}/opened`, { terminal: 'k-dg1' }), 403)
    assert.equal((await call('POST', `/delegations/${id}/opened`, { terminal: 'k-dg1' })).json.status, 'opened')
    // A session of another agent in that terminal is not the one.
    await call('POST', '/sessions', { id: 'dg-to', cwd: '/w/shop', agent: 'codex', terminal: 'k-dg1' })
    const got = await firstDelivery('dg-to')
    assert.match(got.text, /테스트를 고쳐 줘/)
    const state = (await call('GET', '/state')).json
    assert.deepEqual(
      [state.delegations.find((d: any) => d.id === id).status, state.delegations.find((d: any) => d.id === id).session_id],
      ['sent', 'dg-to'],
    )
    // Its turn's end answers the delegating session, as for any request between sessions.
    await call('POST', '/messages/turn-end', { sessionId: 'dg-to', ids: [got.id], answer: '고쳤습니다' })
    const back = (await call('POST', '/deliveries/take', { sessionId: 'dg-from' })).json.items as { text: string }[]
    assert.ok(back.some(item => item.text.includes('고쳤습니다')))
    await app.close()
  })

  test('a terminal that could not open tells the delegating session no result is coming', async () => {
    await call('POST', '/sessions', { id: 'dg-from2', cwd: '/w/shop' })
    const app = appStream()
    let made: any = { status: 0 }
    await eventually(async () => {
      made = await call('POST', '/delegations', { sessionId: 'dg-from2', agent: 'gemini', task: '문서를 읽어 줘' })
      return made.status === 200
    })
    const id = Number(made.json.id.slice(1))
    assert.equal((await call('POST', `/delegations/${id}/opened`, { error: 'Gemini를 찾지 못했습니다' })).json.status, 'failed')
    const told = (await call('POST', '/deliveries/take', { sessionId: 'dg-from2' })).json.items as { text: string }[]
    assert.ok(told.some(item => item.text.includes(`d${id}`) && item.text.includes('Gemini를 찾지 못했습니다')))
    // Shell and malformed agents are refused.
    assert.equal((await call('POST', '/delegations', { sessionId: 'dg-from2', agent: 'shell', task: 'x' })).status, 400)
    assert.equal((await call('POST', '/delegations', { sessionId: 'dg-from2', agent: 'codex', task: ' ' })).status, 400)
    await app.close()
  })
})

describe('a session that is done', () => {
  const activity = (sessionId: string, state: 'working' | 'idle', more: object = {}) => call('POST', '/sessions/activity', { sessionId, state, openTools: 0, ...more })
  const doneOf = async (id: string) => (await call('GET', '/state')).json.finished[id]
  const settled = () => new Promise(resolve => setTimeout(resolve, 120))
  const turn = async (id: string, end: object = { said: '고쳤습니다.', aborted: false }) => {
    await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    await activity(id, 'working')
    await activity(id, 'idle', end)
  }

  test('is told with its answer once it stayed idle, until it works again', async () => {
    await turn('fin-1')
    assert.equal(await doneOf('fin-1'), undefined)
    await eventually(async () => (await doneOf('fin-1'))?.said === '고쳤습니다.')
    await activity('fin-1', 'working')
    assert.equal(await doneOf('fin-1'), undefined)
    // Idle from the start is no turn that ended.
    await call('POST', '/sessions', { id: 'fin-2', cwd: '/w/fin-2' })
    await activity('fin-2', 'idle')
    await settled()
    assert.equal(await doneOf('fin-2'), undefined)
  })

  test('is not one that was stopped, asks something, waits for its subagents or answered another session', async () => {
    await turn('fin-stop', { said: '하다가', aborted: true })
    await turn('fin-ask')
    await call('POST', '/questions', { sessionId: 'fin-ask', question: '배포할까요?', options: [{ key: 'a', label: '예' }] })
    await turn('fin-agents')
    await call('POST', '/agents', { sessionId: 'fin-agents', agents: [{ id: 'fin-a1', description: '시험 작성', type: 'x', status: 'running' }] })
    await call('POST', '/sessions', { id: 'fin-from', cwd: '/w/from' })
    await call('POST', '/sessions', { id: 'fin-lent', cwd: '/w/lent' })
    const { json } = await call('POST', '/messages', { sessionId: 'fin-from', to: ['fin-lent'], text: '봐 줘', expectsReply: true })
    await activity('fin-lent', 'working')
    await activity('fin-lent', 'idle', { said: '봤습니다.', aborted: false })
    const asked = bridge.db.prepare("select id from outbox where session_id = 'fin-lent' order by id desc").get() as { id: number } | undefined
    assert.ok(asked, JSON.stringify(json))
    await call('POST', '/messages/turn-end', { sessionId: 'fin-lent', ids: [`m${asked.id}`], answer: '봤습니다.' })
    await settled()
    for (const id of ['fin-stop', 'fin-ask', 'fin-agents', 'fin-lent']) assert.equal(await doneOf(id), undefined, id)
  })

  test('a CLI without the mod tells its answer with the end of the turn; only the app reads it', async () => {
    await call('POST', '/sessions', { id: 'fin-cli', cwd: '/w/cli' })
    await activity('fin-cli', 'working')
    await activity('fin-cli', 'idle')
    await call('POST', '/messages/turn-end', { sessionId: 'fin-cli', answer: '세 파일을 고쳤습니다.', since: Date.now() })
    await eventually(async () => (await doneOf('fin-cli'))?.said === '세 파일을 고쳤습니다.')
    const open = await new Promise<string>((resolve, reject) => {
      const req = request({ socketPath, path: '/state' }, res => {
        let text = ''
        res.on('data', chunk => (text += chunk))
        res.on('end', () => resolve(text))
      })
      req.on('error', reject)
      req.end()
    })
    assert.deepEqual(JSON.parse(open).finished, {})
  })
})

describe('a session its usage limit cut off', () => {
  const activity = (sessionId: string, state: 'working' | 'idle', more: object = {}) => call('POST', '/sessions/activity', { sessionId, state, openTools: 0, ...more })
  const usage = (sessionId: string, percentUsed: number, inMs: number) =>
    call('POST', '/sessions/usage', { sessionId, usage: { rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: new Date(Date.now() + inMs).toISOString() }] } })
  const goesOn = async (id: string) => (await call('GET', '/state')).json.goesOn.includes(id)
  const settled = () => new Promise(resolve => setTimeout(resolve, 120))
  const cutOff = async (id: string, end: object, inMs = 3600_000) => {
    await call('POST', '/sessions', { id, cwd: `/w/${id}` })
    await activity(id, 'working')
    await usage(id, 100, inMs)
    await activity(id, 'idle', end)
    await settled()
  }

  test('goes on by itself once the limit lifts, and says nothing is done until then', async () => {
    await cutOff('cut-1', { said: 'You have hit your limit', aborted: false, failed: true })
    assert.equal(await goesOn('cut-1'), true)
    assert.equal((await call('GET', '/state')).json.finished['cut-1'], undefined)
    // Nothing goes in before the reset.
    assert.deepEqual((await call('POST', '/deliveries/take', { sessionId: 'cut-1' })).json.items, [])
    await usage('cut-1', 3, 3600_000)
    const { items } = (await call('POST', '/deliveries/take', { sessionId: 'cut-1' })).json
    assert.deepEqual(items.map((item: { text: string }) => item.text), ['사용량 한도가 풀렸습니다. 하던 일을 이어서 해 주세요.'])
    assert.equal(await goesOn('cut-1'), false)
  })

  test('not when its answer was whole, the limit lifts days from now, or the person said no', async () => {
    await cutOff('cut-2', { said: '다 고쳤습니다.', aborted: false, failed: false })
    assert.equal(await goesOn('cut-2'), false)
    await cutOff('cut-3', { said: '', aborted: false, failed: true }, 3 * 24 * 3600_000)
    assert.equal(await goesOn('cut-3'), false)
    // The person may still ask for it, and take it back.
    assert.equal((await call('POST', '/sessions/resume', { sessionId: 'cut-3', on: true })).json.on, true)
    assert.equal((await call('POST', '/sessions/resume', { sessionId: 'cut-3', on: false })).json.on, false)
    await call('POST', '/settings', { key: 'resumeLimited', value: false })
    await cutOff('cut-4', { said: '', aborted: false, failed: true })
    assert.equal(await goesOn('cut-4'), false)
    await call('POST', '/settings', { key: 'resumeLimited', value: null })
  })

  test('the person who goes on by themselves needs no second start', async () => {
    await cutOff('cut-5', { said: '', aborted: false, failed: true })
    assert.equal(await goesOn('cut-5'), true)
    await activity('cut-5', 'working')
    assert.equal(await goesOn('cut-5'), false)
  })
})

test('a session kept at a command hands its finish to the app, and says at the end how it came out', async () => {
  const activity = (state: 'working' | 'idle', more: object = {}) => call('POST', '/sessions/activity', { sessionId: 'loop-1', state, openTools: 0, ...more })
  const loop = (state: string, more: object = {}) => call('POST', '/sessions/loop', { sessionId: 'loop-1', loop: { command: 'pnpm test', max: 5, tries: 1, state, ...more } })
  let heard = ''
  const app = request({ socketPath, path: '/stream' }, res => res.on('data', chunk => (heard += chunk)))
  app.on('error', () => undefined)
  app.end()
  await call('POST', '/sessions', { id: 'loop-1', cwd: '/w/loop-1' })
  // The stream is open once a change arrives on it.
  await eventually(async () => {
    await call('POST', '/sessions/name', { sessionId: 'loop-1', name: `n${heard.length}` })
    return heard.includes('"sessions"')
  })
  await loop('working')
  await activity('working')
  await activity('idle', { said: '고쳤습니다.', aborted: false })
  await eventually(async () => heard.includes('"loop-check"'))
  const state = async () => (await call('GET', '/state')).json
  assert.equal((await state()).finished['loop-1'], undefined)
  await loop('passed')
  assert.deepEqual([(await state()).finished['loop-1'].said, (await state()).loops['loop-1'].state], ['통과했습니다: pnpm test', 'passed'])
  // Over, it is forgotten once the session goes on.
  await activity('working')
  assert.deepEqual([(await state()).finished['loop-1'], (await state()).loops['loop-1']], [undefined, undefined])
  await loop('gaveUp', { why: 'same' })
  assert.equal((await state()).finished['loop-1'].stopped, true)
  app.destroy()
  await eventually(async () => Object.keys((await state()).loops).length === 0)
})

test('a session in a work folder of its own belongs to the project the folder was made from', async () => {
  const folder = { path: '/w/apart/lone-1a2b/fix-login', repo: '/w/lone', branch: 'switchboard/fix-login', base: 'main', at: 1 }
  await call('POST', '/settings', { key: 'workFolders', value: [folder] })
  const project = async (id: string, cwd: string) => (await call('POST', '/sessions', { id, cwd })).json.project
  assert.equal(await project('apart-1', `${folder.path}/lone-web`), 'lone-web')
  assert.equal(await project('apart-2', folder.path), 'lone')
  // The folder itself, met later, is the same project; another folder of that name is not.
  assert.equal(await project('apart-3', '/w/lone'), 'lone')
  assert.equal(await project('apart-4', '/other/lone'), 'other/lone')
  await call('POST', '/settings', { key: 'workFolders', value: null })
})
