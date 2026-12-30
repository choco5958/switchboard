import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pairing, type ChatAbout, type ChatApproval, type ChatDeps, type ChatQuestion } from './chat.ts'
import type { Connect } from './chatSocket.ts'
import { createDiscord, discordRows, discordText, escapeDiscord } from './discord.ts'
import { createBridge } from './server.ts'
import { createSlack, slackBlocks, slackNewApp, slackTyped } from './slack.ts'

const until = async (what: () => boolean) => {
  for (let i = 0; i < 200 && !what(); i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(what(), 'did not happen in time')
}

// What the bridge gives a messenger, in memory.
function desk() {
  const secrets = new Map<string, string>()
  const messages = new Map<string, { about: ChatAbout; ref: string }>()
  const questions = new Map<number, ChatQuestion>([[1, { id: 1, session_id: 's', project: 'shop', task_title: '', question: '배포할까?', body: '', options: JSON.stringify([{ key: 'a', label: '지금' }, { key: 'b', label: '내일' }]), recommend: 'a', status: 'pending' }]])
  const approvals = new Map<number, ChatApproval>([[1, { id: 1, project: 'shop', tool: 'Bash', summary: 'ls *_a_* `pwd`', cwd: '', reason: '', status: 'pending' }]])
  const did: string[] = []
  const deps: Omit<ChatDeps, 'fetch'> = {
    secret: key => secrets.get(key) ?? null,
    setSecret: (key, value) => void (value === null ? secrets.delete(key) : secrets.set(key, value)),
    lang: () => 'ko',
    away: () => true,
    pending: () => [...questions.values()].filter(q => q.status === 'pending'),
    question: id => questions.get(id),
    answer: (id, choice, memo) => {
      questions.get(id)!.status = 'answered'
      did.push(`answer ${id} ${choice} ${memo}`)
    },
    hold: id => void did.push(`hold ${id}`),
    pendingApprovals: () => [...approvals.values()].filter(a => a.status === 'pending'),
    approval: id => approvals.get(id),
    answerApproval: (id, decision, note) => {
      approvals.get(id)!.status = decision
      did.push(`approval ${id} ${decision} ${note ?? ''}`.trim())
      return true
    },
    sent: (about, ref) => [...messages].reverse().find(([, m]) => m.about === about && m.ref === ref)?.[0] ?? null,
    save: (about, ref, id) => void messages.set(id, { about, ref }),
    find: id => messages.get(id) ?? null,
    instruct: (id, text) => {
      did.push(`instruct ${id} ${text}`)
      return 'sent'
    },
    changed: () => undefined,
    log: () => undefined,
  }
  return { deps, secrets, messages, questions, approvals, did }
}

// The other end of every connection made: what this side sent, and a way to speak on it.
function wires() {
  const all: { url: string; sent: any[]; say: (value: unknown) => void; drop: (code: number) => void; open: boolean }[] = []
  const connect: Connect = (url, on) => {
    const one = {
      url, sent: [] as any[], open: true,
      say: (value: unknown) => on.message(value),
      drop: (code: number) => {
        if (!one.open) return
        one.open = false
        on.closed(code)
      },
    }
    all.push(one)
    return { send: value => void one.sent.push(value), close: code => one.drop(code ?? 1000) }
  }
  return { all, connect, last: () => all.at(-1)! }
}

const answer = (json: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(json), { status, headers })
const DISCORD_TOKEN = `${'A'.repeat(24)}.abcdef.${'b'.repeat(30)}`

async function discordDesk(extra: { missed?: unknown[]; gateway?: () => Response } = {}) {
  const d = desk()
  const w = wires()
  const calls: { method: string; path: string; body: any; auth: string }[] = []
  let id = 1000
  const fetcher = (async (url: string, init: RequestInit) => {
    const path = String(url).replace('http://discord', '')
    calls.push({ method: init.method!, path, body: init.body ? JSON.parse(String(init.body)) : null, auth: String((init.headers as Record<string, string>).authorization) })
    if (path === '/users/@me') return answer({ id: '77', username: 'board' })
    if (path === '/applications/@me') return answer({ id: '88' })
    if (path === '/gateway/bot') return extra.gateway?.() ?? answer({ url: 'wss://gate' })
    if (path.includes('/messages?after=')) return answer(extra.missed ?? [])
    return answer({ id: String(++id) })
  }) as typeof fetch
  const discord = createDiscord({ ...d.deps, fetch: fetcher, api: 'http://discord', connect: w.connect, retryMs: 5 })
  const up = async (n: number) => {
    await until(() => w.all.length >= n)
    w.last().say({ op: 10, d: { heartbeat_interval: 60_000 }, s: null, t: null })
  }
  const ready = () => w.last().say({ op: 0, t: 'READY', s: 1, d: { session_id: 'sess', resume_gateway_url: 'wss://again' } })
  const message = (one: Record<string, unknown>, s = 2) => w.last().say({ op: 0, t: 'MESSAGE_CREATE', s, d: { channel_id: 'c1', author: { id: '5', global_name: '나' }, ...one } })
  const press = (custom_id: string, messageId: string, who = '5') => w.last().say({ op: 0, t: 'INTERACTION_CREATE', s: 3, d: { id: 'i1', token: 'tok', type: 3, channel_id: 'c1', user: { id: who }, data: { custom_id }, message: { id: messageId } } })
  const link = async () => {
    assert.deepEqual(await discord.setToken({ token: DISCORD_TOKEN }), { ok: true })
    await up(1)
    ready()
    const { code } = await discord.pair()
    message({ id: '10', content: code.toLowerCase() })
    await until(() => discord.status().paired)
  }
  return { ...d, w, calls, discord, up, ready, message, press, link }
}

test('Discord: a token is checked, the code links one person, and what waits goes out', async () => {
  const t = await discordDesk()
  await t.link()
  assert.equal(t.w.last().sent[0].op, 2)
  // Direct messages only: nothing said in a server reaches the bridge.
  assert.equal(t.w.last().sent[0].d.intents, 4096)
  await until(() => t.discord.status().name === '나' && t.messages.size === 2)
  const asked = t.calls.find(c => c.body?.embeds?.[0].description.includes('배포할까?'))!
  assert.equal(asked.path, '/channels/c1/messages')
  assert.deepEqual(asked.body.allowed_mentions, { parse: [] })
  assert.deepEqual(asked.body.components.map((r: any) => r.components[0].custom_id), ['a:1:a', 'a:1:b', 'h:1'])
  assert.match(t.discord.status().invite!, /client_id=88&scope=bot/)
  t.discord.stop()
})

test('Discord: a press answers in time and closes the message; allow takes a second press', async () => {
  const t = await discordDesk()
  await t.link()
  await until(() => t.messages.size === 2)
  const ask = t.deps.sent('approval', '1')!
  t.press('p:1:allow', ask, '6')
  await until(() => t.calls.some(c => c.path === '/interactions/i1/tok/callback' && c.body.type === 4))
  assert.equal(t.did.length, 0)
  t.press('p:1:allow', ask)
  await until(() => t.calls.some(c => c.method === 'PATCH' && c.path.endsWith(`/messages/${ask}`)))
  const sure = t.calls.find(c => c.method === 'PATCH')!
  assert.ok(sure.body.embeds[0].description.includes(escapeDiscord('ls *_a_* `pwd`')))
  assert.equal(sure.body.components[0].components[0].custom_id, 'P:1:allow')
  assert.equal(t.did.length, 0)
  t.press('P:1:allow', ask)
  await until(() => t.did.includes('approval 1 allow'))
  t.press('a:1:b', t.deps.sent('question', '1')!)
  await until(() => t.did.includes('answer 1 b null'))
  await until(() => t.calls.filter(c => c.method === 'PATCH').some(c => /답함/.test(c.body.embeds[0].description) && c.body.components.length === 0))
  t.discord.stop()
})

test('Discord: only the linked person is heard, a reply answers, and loose words get a hint', async () => {
  const t = await discordDesk()
  await t.link()
  await until(() => t.messages.size === 2)
  const asked = t.deps.sent('question', '1')!
  t.message({ id: '11', content: 'a', author: { id: '6' }, message_reference: { message_id: asked } })
  t.message({ id: '12', content: '안녕' })
  await until(() => t.calls.some(c => /답장으로 써 주세요/.test(c.body?.embeds?.[0].description ?? '')))
  assert.equal(t.did.length, 0)
  t.message({ id: '13', content: 'b 금요일은 피하자', message_reference: { message_id: asked } })
  await until(() => t.did.includes('answer 1 b 금요일은 피하자'))
  t.discord.finished('s', '끝남: 쿠폰', '고쳤습니다')
  await until(() => t.deps.sent('done', 's') !== null)
  t.message({ id: '14', content: '배송비도', message_reference: { message_id: t.deps.sent('done', 's') } })
  await until(() => t.did.includes('instruct s 배송비도'))
  // The same message again (a resumed connection) is not a second instruction.
  t.message({ id: '14', content: '배송비도', message_reference: { message_id: t.deps.sent('done', 's') } })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(t.did.filter(d => d.startsWith('instruct')).length, 1)
  t.discord.stop()
})

test('Discord: a lost connection resumes; a new session reads what was written meanwhile', async () => {
  const missed: unknown[] = []
  const t = await discordDesk({ missed })
  await t.link()
  await until(() => t.messages.size === 2)
  t.w.last().drop(1006)
  await t.up(2)
  assert.match(t.w.last().url, /^wss:\/\/again/)
  assert.equal(t.w.last().sent[0].op, 6)
  assert.equal(t.w.last().sent[0].d.session_id, 'sess')
  missed.push({ id: '21', channel_id: 'c1', author: { id: '5' }, content: 'a', message_reference: { message_id: t.deps.sent('question', '1') } })
  t.w.last().say({ op: 9, d: false, s: null, t: null })
  await t.up(3)
  assert.equal(t.w.last().sent[0].op, 2)
  t.ready()
  await until(() => t.did.includes('answer 1 a null'))
  // A token that no longer works is not tried over and over, and the settings say why.
  t.w.last().drop(4004)
  await until(() => /토큰/.test(t.discord.status().problem ?? ''))
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(t.w.all.length, 3)
  t.discord.stop()
})

test('Discord: text shows as written and is never cut inside an escape', () => {
  assert.equal(escapeDiscord('rm -rf *_x_* <@1> [a](https://b)'), 'rm \\-rf \\*\\_x\\_\\* \\<\\@1\\> \\[a\\]\\(https\\://b\\)')
  const long = discordText(`${'*'.repeat(3000)}🚀`)
  assert.ok(long.length <= 4096)
  assert.match(long, /^(\\\*)+…$/)
  const many = Array.from({ length: 12 }, (_, i) => [{ text: `${i}`, callback_data: `a:1:${i}` }])
  assert.deepEqual(discordRows(many).map((r: any) => r.components.length), [5, 5, 2])
})

test('Discord: a command that does not fit whole once escaped is not allowed there', async () => {
  const t = await discordDesk()
  t.approvals.get(1)!.summary = '*'.repeat(2900)
  await t.link()
  await until(() => t.deps.sent('approval', '1') !== null)
  const asked = t.calls.find(c => c.body?.components?.some((r: any) => r.components.some((b: any) => b.custom_id === 'p:1:deny')))!
  assert.ok(!asked.body.components.flatMap((r: any) => r.components).some((b: any) => b.custom_id === 'p:1:allow'))
  t.press('P:1:allow', t.deps.sent('approval', '1')!)
  await until(() => t.calls.some(c => c.path.startsWith('/interactions/')))
  assert.equal(t.did.length, 0)
  t.discord.stop()
})

async function slackDesk(extra: { renewMs?: number; open?: () => unknown } = {}) {
  const d = desk()
  const w = wires()
  const calls: { method: string; body: any; auth: string }[] = []
  let ts = 100
  const fetcher = (async (url: string, init: RequestInit) => {
    const method = String(url).split('/').pop()!
    calls.push({ method, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).authorization) })
    if (method === 'auth.test') return answer({ ok: true, user: 'switchboard', user_id: 'UBOT', team: '우리 팀', team_id: 'T1' })
    if (method === 'apps.connections.open') return answer(extra.open?.() ?? { ok: true, url: 'wss://slack' })
    return answer({ ok: true, ts: `${++ts}.000100` })
  }) as typeof fetch
  const slack = createSlack({ ...d.deps, fetch: fetcher, api: 'http://slack', connect: w.connect, retryMs: 5, renewMs: extra.renewMs })
  let envelope = 0
  const event = (one: Record<string, unknown>) => w.last().say({ type: 'events_api', envelope_id: `e${++envelope}`, payload: { event: { type: 'message', channel_type: 'im', channel: 'D1', user: 'U1', ...one } } })
  const press = (value: string, message_ts: string, who = 'U1') => w.last().say({ type: 'interactive', envelope_id: `e${++envelope}`, payload: { type: 'block_actions', user: { id: who }, channel: { id: 'D1' }, container: { message_ts }, actions: [{ value }] } })
  const link = async () => {
    assert.deepEqual(await slack.setToken({ token: 'xoxb-1', app: 'xapp-1' }), { ok: true })
    await until(() => w.all.length === 1)
    w.last().say({ type: 'hello' })
    const { code } = await slack.pair()
    event({ ts: '1.1', text: `${code.slice(0, 4)}-${code.slice(4)}` })
    await until(() => slack.status().paired)
    await until(() => d.messages.size === 2)
  }
  return { ...d, w, calls, slack, event, press, link }
}

test('Slack: both tokens are checked, the code links, and every event is answered', async () => {
  const t = await slackDesk()
  await t.link()
  assert.equal(t.calls.find(c => c.method === 'auth.test')!.auth, 'Bearer xoxb-1')
  assert.equal(t.calls.find(c => c.method === 'apps.connections.open')!.auth, 'Bearer xapp-1')
  assert.deepEqual(t.w.last().sent[0], { envelope_id: 'e1' })
  const asked = t.calls.find(c => c.body.text?.includes('배포할까?'))!
  assert.equal(asked.body.channel, 'D1')
  assert.equal(asked.body.blocks[0].text.type, 'plain_text')
  assert.match(asked.body.blocks[0].text.text, /스레드/)
  assert.deepEqual(asked.body.blocks.at(-1).elements.map((b: any) => b.value), ['a:1:a', 'a:1:b', 'h:1'])
  t.slack.stop()
})

test('Slack: presses and thread replies answer, once, from the linked person only', async () => {
  const t = await slackDesk()
  await t.link()
  const ask = t.deps.sent('approval', '1')!
  t.press('p:1:deny', ask, 'U2')
  t.event({ ts: '2.1', text: '하지 마', thread_ts: ask, user: 'U2' })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(t.did.length, 0)
  t.event({ ts: '3.1', text: '먼저 <https://a.example/x> &amp; 백업', thread_ts: ask })
  t.event({ ts: '3.1', text: '먼저 <https://a.example/x> &amp; 백업', thread_ts: ask })
  await until(() => t.did.includes('approval 1 deny 먼저 https://a.example/x & 백업'))
  await until(() => t.calls.some(c => c.method === 'chat.update' && c.body.ts === ask))
  t.press('a:1:a', t.deps.sent('question', '1')!)
  await until(() => t.did.includes('answer 1 a null'))
  t.event({ ts: '4.1', text: '안녕' })
  await until(() => t.calls.some(c => /스레드에 써 주세요/.test(c.body.text ?? '')))
  assert.equal(t.did.length, 2)
  t.slack.finished('s', '끝남', '')
  await until(() => t.deps.sent('done', 's') !== null)
  const done = t.deps.sent('done', 's')!
  t.event({ ts: '5.1', text: '다음 일', thread_ts: done })
  await until(() => t.calls.some(c => c.body.thread_ts === done))
  assert.ok(t.did.includes('instruct s 다음 일'))
  t.slack.stop()
})

test('Slack: the old connection stays until the new one is up', async () => {
  const t = await slackDesk()
  await t.link()
  const old = t.w.last()
  old.say({ type: 'disconnect', reason: 'warning' })
  await until(() => t.w.all.length === 2)
  assert.equal(old.open, true)
  t.w.last().say({ type: 'hello' })
  assert.equal(old.open, false)
  t.w.last().say({ type: 'disconnect', reason: 'link_disabled' })
  await until(() => /Socket Mode/.test(t.slack.status().problem ?? ''))
  await until(() => t.w.all.every(one => !one.open))
  assert.equal(t.w.all.length, 2)
})

test('Slack: what it is given and what it gives back', () => {
  assert.equal(slackTyped('a &lt;b&gt; &amp;amp; <mailto:x@y.example|x@y.example>'), 'a <b> &amp; x@y.example')
  const blocks = slackBlocks('가'.repeat(6500), [[{ text: 'x', callback_data: 'a:1:a' }]]) as any[]
  assert.deepEqual(blocks.map(b => b.text?.text.length ?? b.elements.length), [3000, 3000, 500, 1])
  const manifest = JSON.parse(new URL(slackNewApp()).searchParams.get('manifest_json')!)
  assert.deepEqual(manifest.oauth_config.scopes.bot, ['chat:write', 'im:history'])
  assert.equal(manifest.settings.socket_mode_enabled, true)
})

test('a short code works once, for ten minutes, and is spent after too many guesses', () => {
  let at = 0
  const p = pairing(true, () => at)
  const code = p.make()
  assert.equal(p.take('a', 'WRONG123'), false)
  assert.equal(p.take('b', ` ${code.slice(0, 4)} ${code.slice(4)} `), true)
  assert.equal(p.take('b', code), false)
  const late = p.make()
  at += 11 * 60_000
  assert.equal(p.take('a', late), false)
  const next = p.make()
  for (let i = 0; i < 5; i++) p.take('a', 'WRONG123')
  assert.equal(p.take('a', next), false)
  for (let i = 0; i < 100; i++) p.take(`s${i}`, 'WRONG123')
  assert.equal(p.open(), null)
})

test('the messages Telegram had before keep what they were about', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chat-old-'))
  const file = join(dir, 'state.db')
  const old = new DatabaseSync(file)
  old.exec(`create table telegram_approvals (approval_id integer primary key, message_id integer not null);
    create table telegram_messages (question_id integer primary key, message_id integer not null, created_at integer not null);
    create table telegram_done (message_id integer primary key, session_id text not null, created_at integer not null);
    insert into telegram_approvals values (3, 31); insert into telegram_messages values (4, 41, ${Date.now()}); insert into telegram_done values (51, 'sess', ${Date.now()});`)
  old.close()
  const bridge = createBridge(file)
  // The permission ask's own row is gone, so its message goes with it.
  const rows = bridge.db.prepare('select service, message_id, about, ref from chat_messages order by message_id').all().map(r => Object.values(r as object).join(' '))
  assert.deepEqual(rows, ['telegram 41 question 4', 'telegram 51 done sess'])
  bridge.db.close()
  rmSync(dir, { recursive: true, force: true })
})
