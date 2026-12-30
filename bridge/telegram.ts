// Answering the decision queue from a phone, through the person's own Telegram bot.
//
// The bridge polls Telegram (getUpdates, long polling): nothing listens on a port, and no
// relay of ours sits between. The bot talks to one chat only, the one that sent
// `/start <code>` with the one-time code the app showed; every button press and reply from
// anyone else is refused. A question goes out only while the person is away from the desk
// (the app closed, the screen locked, or no keyboard and mouse for five minutes); when it
// is answered anywhere, the Telegram message is edited to say so and loses its buttons.
// Telegram's servers see what is sent: values that look like credentials are masked.

import { randomBytes } from 'node:crypto'
import { maskSecrets } from '../src/shared/pageLog.ts'
import { cut } from '../src/shared/text.ts'
import { tIn, type Lang } from '../src/shared/i18n/index.ts'

export const TELEGRAM_API = 'https://api.telegram.org'
const PAIR_MS = 10 * 60_000
const PAIR_TRIES = 5
const PAIR_CHATS = 1000
const POLL_SECONDS = 25
// How long a call may go unanswered past what Telegram itself holds it (getUpdates' timeout).
// Without a limit, a connection that died silently (the lid closed mid-poll, another Wi-Fi) is
// waited on for Node's own five minutes, and nothing the person taps in Telegram arrives.
const STALL_MS = 15_000

export type TelegramQuestion = {
  id: number
  session_id: string
  project: string
  task_title: string
  question: string
  body: string
  options: string
  recommend: string
  status: string
}

export type TelegramDeps = {
  api: string
  fetch: typeof fetch
  secret: (key: string) => string | null
  setSecret: (key: string, value: string | null) => void
  lang: () => Lang
  away: () => boolean
  // Questions waiting for an answer, oldest first.
  pending: () => TelegramQuestion[]
  question: (id: number) => TelegramQuestion | undefined
  answer: (id: number, choice: string | null, memo: string | null) => void
  hold: (id: number) => void
  // The Telegram message each question went out as (kept in the bridge's database).
  sentMessage: (questionId: number) => number | null
  saveMessage: (questionId: number, messageId: number) => void
  questionOf: (messageId: number) => number | null
  pendingApprovals: () => TelegramApproval[]
  approval: (id: number) => TelegramApproval | undefined
  // `note`: what the person wrote with a deny (a reply to the ask's message), for the session.
  answerApproval: (id: number, decision: 'allow' | 'deny' | 'terminal', note?: string) => boolean
  approvalMessage: (approvalId: number) => number | null
  approvalOf: (messageId: number) => number | null
  saveApprovalMessage: (approvalId: number, messageId: number) => void
  // The message that said a session finished, and what to do with a reply to it: the session's next
  // instruction, given now ('sent'), once the session is open again ('later'), or not at all.
  saveDone: (messageId: number, sessionId: string) => void
  doneOf: (messageId: number) => string | null
  instruct: (sessionId: string, text: string) => 'sent' | 'later' | 'gone'
  changed: () => void
  log: (text: string) => void
  // The first wait after a failed poll (5 s; tests make it short).
  retryMs?: number
  // POLL_SECONDS and STALL_MS, for tests.
  pollSeconds?: number
  stallMs?: number
}

export type TelegramApproval = { id: number; project: string; tool: string; summary: string; cwd: string; reason: string; status: string }

// Characters that change how a command looks without changing what runs: zero-width ones, and
// the controls that reorder text (bidi). Where a command is shown away from the app (Telegram,
// the phone page) each shows as [U+...], and a command with any is allowed in the app or the
// terminal only.
const HIDDEN = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/
export const hasHidden = (text: string): boolean => HIDDEN.test(text)
export const showHidden = (text: string): string =>
  text.replace(new RegExp(HIDDEN.source, 'g'), c => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)

// A permission ask as it goes out: what would run and where. Allow asks once more (approvalConfirm).
// Telegram may allow only what it shows whole: a summary that masking changed (a value that
// looks like a secret, which may also be a command reading one), one too long or one with
// hidden characters (hasHidden) is answered in the app or the terminal.
export function allowsHere(a: TelegramApproval): boolean {
  return a.summary.length <= SUMMARY_SHOWN && maskSecrets(a.summary) === a.summary && !hasHidden(a.summary)
}
const SUMMARY_SHOWN = 3000
// A deny's reason as the closed message repeats it. A reply can be 4096 characters, Telegram's
// whole limit, so the edit with the summary would be refused and the buttons would stay.
const NOTE_SHOWN = 1000
// How much of a finished session's answer goes out.
const SAID_SHOWN = 600

export function approvalMessage(a: TelegramApproval, lang: Lang): { text: string; keyboard: { text: string; callback_data: string }[][] } {
  const here = allowsHere(a)
  const text = [
    tIn(lang, 'telegram.approvalHead', { project: a.project, id: a.id }),
    tIn(lang, 'telegram.approvalTool', { tool: a.tool }),
    a.cwd ? tIn(lang, 'telegram.approvalCwd', { cwd: a.cwd }) : '',
    '',
    showHidden(a.summary.length > SUMMARY_SHOWN ? `${cut(a.summary, SUMMARY_SHOWN - 1)}…` : a.summary),
    a.reason ? `\n${a.reason}` : '',
    here ? '' : `\n${tIn(lang, 'telegram.allowElsewhere')}`,
    `\n${tIn(lang, 'telegram.approvalHowTo')}`,
  ].filter((line, i) => line !== '' || i === 3).join('\n')
  const first = here ? [{ text: tIn(lang, 'telegram.allow'), callback_data: `p:${a.id}:allow` }] : []
  return {
    text: maskSecrets(text),
    keyboard: [
      [...first, { text: tIn(lang, 'telegram.deny'), callback_data: `p:${a.id}:deny` }],
      [{ text: tIn(lang, 'telegram.terminal'), callback_data: `p:${a.id}:terminal` }],
    ],
  }
}

type Update = {
  update_id: number
  message?: { message_id: number; chat: { id: number; type: string; first_name?: string; username?: string }; from?: { id: number }; text?: string; reply_to_message?: { message_id: number } }
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number } } }
}

function options(q: TelegramQuestion): { key: string; label: string }[] {
  try {
    const list = JSON.parse(q.options || '[]') as unknown
    return Array.isArray(list) ? (list as { key: string; label: string }[]) : []
  } catch {
    return []
  }
}

// The message a question goes out as, and its buttons: one per option, then hold. Telegram
// refuses a message past MESSAGE_MAX whole, and the question would never arrive: long option
// labels lose their end instead, and the buttons still answer.
const MESSAGE_MAX = 4096
export function questionMessage(q: TelegramQuestion, lang: Lang): { text: string; keyboard: { text: string; callback_data: string }[][] } {
  const opts = options(q)
  const lines = [`[${q.task_title || q.project}] Q${q.id}`, q.question.length > 1500 ? `${cut(q.question, 1499)}…` : q.question]
  if (q.body) lines.push('', q.body.length > 800 ? `${cut(q.body, 799)}…` : q.body)
  if (opts.length > 0) lines.push('')
  for (const o of opts) lines.push(`(${o.key}) ${o.label}${o.key === q.recommend ? ` ${tIn(lang, 'telegram.recommended')}` : ''}`)
  lines.push('', tIn(lang, 'telegram.howTo'))
  // A key Telegram's 64-byte callback cannot carry is answered by reply instead.
  const keyboard = opts.filter(o => /^[A-Za-z0-9]{1,8}$/.test(o.key)).map(o => [{ text: cut(`(${o.key}) ${o.label}`, 60), callback_data: `a:${q.id}:${o.key}` }])
  keyboard.push([{ text: tIn(lang, 'telegram.hold'), callback_data: `h:${q.id}` }])
  const text = maskSecrets(lines.join('\n'))
  return { text: text.length > MESSAGE_MAX ? `${cut(text, MESSAGE_MAX - 1)}…` : text, keyboard }
}

// What the person typed in reply: an option key first ("a", "(a) 이유") picks it; the rest is the memo.
export function replyAnswer(text: string, keys: readonly string[]): { choice: string | null; memo: string | null } {
  const match = text.trim().match(/^[([]?\s*([A-Za-z0-9])\s*[)\].:,]?(?:\s+([\s\S]*))?$/)
  const key = match ? keys.find(k => k.toLowerCase() === match[1]!.toLowerCase()) : undefined
  if (key) return { choice: key, memo: match![2]?.trim() || null }
  return { choice: null, memo: text.trim() || null }
}

export function createTelegram(deps: TelegramDeps) {
  let running = false
  let abort: AbortController | null = null
  let offset = 0
  let bot = ''
  let pairCode = ''
  let pairUntil = 0
  // Wrong codes per chat: a chat that sent PAIR_TRIES is not heard for the rest of the code's
  // life, and the code stays open for the person (128 bits, nobody guesses it).
  const pairFails = new Map<number, number>()

  const token = () => deps.secret('telegram.token')
  const chat = () => Number(deps.secret('telegram.chat')) || 0
  const user = () => Number(deps.secret('telegram.user')) || 0

  const pollSeconds = deps.pollSeconds ?? POLL_SECONDS
  const call = async (method: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<any> => {
    const key = token()
    if (!key) throw new Error('no token')
    const held = typeof body.timeout === 'number' ? body.timeout * 1000 : 0
    const limit = AbortSignal.timeout(held + (deps.stallMs ?? STALL_MS))
    const res = await deps.fetch(`${deps.api}/bot${key}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
    const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string }
    if (!json.ok) throw new Error(json.description ?? `${method} failed`)
    return json.result
  }

  const say = (key: Parameters<typeof tIn>[1], vars?: Record<string, string | number>) => tIn(deps.lang(), key, vars)

  // A question goes out once, while the person is away and a chat is paired.
  const send = async (q: TelegramQuestion) => {
    if (!chat() || !deps.away() || deps.sentMessage(q.id) !== null || q.status === 'answered') return
    const { text, keyboard } = questionMessage(q, deps.lang())
    const sent = (await call('sendMessage', { chat_id: chat(), text, reply_markup: { inline_keyboard: keyboard } })) as { message_id: number }
    deps.saveMessage(q.id, sent.message_id)
  }

  const sendApproval = async (a: TelegramApproval) => {
    if (!chat() || !deps.away() || deps.approvalMessage(a.id) !== null || a.status !== 'pending') return
    const { text, keyboard } = approvalMessage(a, deps.lang())
    const sent = (await call('sendMessage', { chat_id: chat(), text, reply_markup: { inline_keyboard: keyboard } })) as { message_id: number }
    deps.saveApprovalMessage(a.id, sent.message_id)
  }

  // A session is done: said once, with the first part of its answer.
  const sendFinished = async (sessionId: string, title: string, said: string) => {
    if (!chat() || !deps.away()) return
    const text = maskSecrets([title, said ? `\n${said.length > SAID_SHOWN ? `${cut(said, SAID_SHOWN - 1)}…` : said}` : '', `\n${say('telegram.doneHowTo')}`].filter(Boolean).join('\n'))
    const sent = (await call('sendMessage', { chat_id: chat(), text })) as { message_id: number }
    deps.saveDone(sent.message_id, sessionId)
  }

  const sendPending = async () => {
    for (const a of deps.pendingApprovals()) await sendApproval(a).catch(error => deps.log(`telegram send: ${String(error)}`))
    for (const q of deps.pending()) await send(q).catch(error => deps.log(`telegram send: ${String(error)}`))
  }

  const approvalClosedText = (a: TelegramApproval, decision: string, where: 'telegram' | 'elsewhere', note = '') =>
    maskSecrets(
      [tIn(deps.lang(), 'telegram.approvalHead', { project: a.project, id: a.id }), tIn(deps.lang(), 'telegram.approvalTool', { tool: a.tool }), '', showHidden(cut(a.summary, 1500)), '',
        decision === 'deny' && note
          ? say('telegram.approvalDone.denyNote', { note })
          : say(`telegram.approvalDone.${decision === 'allow' ? 'allow' : decision === 'deny' ? 'deny' : decision === 'terminal' ? 'terminal' : 'expired'}` as 'telegram.approvalDone.allow'),
        where === 'elsewhere' && decision !== 'expired' ? say('telegram.elsewhere') : '',
      ].filter((line, i, all) => !(i === all.length - 1 && line === '')).join('\n'),
    )

  // The answer to a button press only ends the button's spinner and shows a word. Telegram refuses
  // it for a press it hands over late, after a lost connection or a sleeping computer ("query is
  // too old and response timeout expired"). The press itself still counts: what it asked for is
  // done and its message is edited, as for one answered in time.
  const ack = (press: { id: string }, text?: string) =>
    call('answerCallbackQuery', { callback_query_id: press.id, ...(text ? { text } : {}) }).catch(error => deps.log(`telegram press: ${String(error)}`))

  const closeMessage = async (questionId: number, text: string) => {
    const messageId = deps.sentMessage(questionId)
    if (!messageId || !chat()) return
    await call('editMessageText', { chat_id: chat(), message_id: messageId, text }).catch(error => deps.log(`telegram edit: ${String(error)}`))
  }

  const answeredText = (q: TelegramQuestion, choice: string | null, memo: string | null, where: 'telegram' | 'elsewhere') => {
    const picked = options(q).find(o => o.key === choice)
    const what = choice ? `(${choice}) ${picked?.label ?? ''}`.trim() : say('telegram.memoOnly')
    return maskSecrets(
      [`[${q.task_title || q.project}] Q${q.id}`, q.question, '', say(where === 'telegram' ? 'telegram.answeredHere' : 'telegram.answeredElsewhere', { what }), memo ? memo : '']
        .filter((line, i, all) => !(i === all.length - 1 && line === ''))
        .join('\n'),
    )
  }

  const handle = async (update: Update) => {
    const message = update.message
    if (message?.text?.startsWith('/start')) {
      const code = message.text.split(/\s+/)[1] ?? ''
      if (message.chat.type !== 'private') return
      const fails = pairFails.get(message.chat.id) ?? 0
      if (!pairCode || fails >= PAIR_TRIES || code !== pairCode || Date.now() > pairUntil) {
        if (pairCode && fails < PAIR_TRIES) {
          pairFails.set(message.chat.id, fails + 1)
          // Many chats trying: the oldest count goes (the code itself cannot be guessed).
          if (pairFails.size > PAIR_CHATS) pairFails.delete(pairFails.keys().next().value!)
        }
        await call('sendMessage', { chat_id: message.chat.id, text: say('telegram.badCode') })
        return
      }
      pairCode = ''
      pairFails.clear()
      deps.setSecret('telegram.chat', String(message.chat.id))
      deps.setSecret('telegram.user', String(message.from?.id ?? message.chat.id))
      deps.setSecret('telegram.name', message.chat.first_name ?? message.chat.username ?? '')
      deps.changed()
      await call('sendMessage', { chat_id: message.chat.id, text: say('telegram.paired') })
      await sendPending()
      return
    }
    if (message?.reply_to_message && message.text && message.from?.id === user() && message.chat.id === chat()) {
      // A reply to a permission ask denies it, and its words go to the session as the reason.
      const approvalId = deps.approvalOf(message.reply_to_message.message_id)
      if (approvalId !== null) {
        const a = deps.approval(approvalId)
        if (!a || a.status !== 'pending' || !deps.answerApproval(a.id, 'deny', message.text)) {
          await call('sendMessage', { chat_id: chat(), text: say('telegram.approvalGone'), reply_to_message_id: message.message_id })
          return
        }
        const note = message.text.trim()
        const shown = note.length > NOTE_SHOWN ? `${cut(note, NOTE_SHOWN - 1)}…` : note
        await call('editMessageText', { chat_id: chat(), message_id: message.reply_to_message.message_id, text: approvalClosedText(a, 'deny', 'telegram', shown) })
        return
      }
      const doneSession = deps.doneOf(message.reply_to_message.message_id)
      if (doneSession !== null) {
        const given = deps.instruct(doneSession, message.text)
        await call('sendMessage', { chat_id: chat(), text: say(`telegram.next.${given}`), reply_to_message_id: message.message_id })
        return
      }
      const questionId = deps.questionOf(message.reply_to_message.message_id)
      const q = questionId === null ? undefined : deps.question(questionId)
      if (!q) return
      if (q.status === 'answered') {
        await call('sendMessage', { chat_id: chat(), text: say('telegram.already', { id: q.id }), reply_to_message_id: message.message_id })
        return
      }
      const { choice, memo } = replyAnswer(message.text, options(q).map(o => o.key))
      deps.answer(q.id, choice, memo)
      await closeMessage(q.id, answeredText(q, choice, memo, 'telegram'))
      return
    }
    const press = update.callback_query
    if (press) {
      if (press.from.id !== user() || press.message?.chat.id !== chat()) {
        await ack(press, say('telegram.notYou'))
        return
      }
      const [kind, id, key] = (press.data ?? '').split(':')
      // A permission ask: allow shows the command again and asks once more (P); deny and
      // 'answer in the terminal' go at once; back returns to the first buttons.
      if (kind === 'p' || kind === 'P') {
        const a = deps.approval(Number(id))
        const messageId = press.message?.message_id
        // Only the buttons of this ask's own message: an old message's buttons (a database made
        // again numbers asks from 1) do nothing.
        if (!a || a.status !== 'pending' || messageId === undefined || deps.approvalMessage(a.id) !== messageId) {
          await ack(press, say('telegram.approvalGone'))
          return
        }
        if (key === 'allow' && !allowsHere(a)) {
          await ack(press, say('telegram.allowElsewhere'))
          return
        }
        if (kind === 'p' && key === 'allow') {
          await ack(press)
          await call('editMessageText', {
            chat_id: chat(),
            message_id: messageId,
            text: maskSecrets(`${say('telegram.approvalSure')}\n\n${a.tool}\n${showHidden(a.summary)}`),
            reply_markup: { inline_keyboard: [[{ text: say('telegram.allowSure'), callback_data: `P:${a.id}:allow` }, { text: say('telegram.back'), callback_data: `p:${a.id}:back` }]] },
          })
          return
        }
        if (key === 'back') {
          await ack(press)
          const { text, keyboard } = approvalMessage(a, deps.lang())
          await call('editMessageText', { chat_id: chat(), message_id: messageId, text, reply_markup: { inline_keyboard: keyboard } })
          return
        }
        const decision = kind === 'P' && key === 'allow' ? 'allow' : key === 'deny' ? 'deny' : key === 'terminal' ? 'terminal' : null
        if (!decision) return
        deps.answerApproval(a.id, decision)
        await ack(press, say('telegram.sent'))
        await call('editMessageText', { chat_id: chat(), message_id: messageId, text: approvalClosedText(a, decision, 'telegram') })
        return
      }
      const q = deps.question(Number(id))
      if (!q || q.status === 'answered' || deps.sentMessage(q.id) !== press.message?.message_id) {
        await ack(press, say('telegram.already', { id: Number(id) }))
        return
      }
      if (kind === 'h') {
        deps.hold(q.id)
        await ack(press, say('telegram.held'))
        return
      }
      const choice = options(q).some(o => o.key === key) ? key! : null
      if (!choice) return
      deps.answer(q.id, choice, null)
      await ack(press, say('telegram.sent'))
      await closeMessage(q.id, answeredText(q, choice, null, 'telegram'))
    }
  }

  // Each start is a new generation: a loop of an older one (stopped while it slept between
  // failed polls, then started again by setToken) leaves instead of polling beside the new one.
  let generation = 0
  let wake: (() => void) | null = null
  const current = (gen: number) => gen === generation && running && token() !== null
  const pause = (ms: number) =>
    new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        wake = null
        resolve()
      }, ms)
      wake = () => {
        clearTimeout(timer)
        wake = null
        resolve()
      }
    })

  const loop = async (gen: number) => {
    let wait = 0
    while (current(gen)) {
      abort = new AbortController()
      try {
        const updates = (await call('getUpdates', { offset, timeout: pollSeconds, allowed_updates: ['message', 'callback_query'] }, abort.signal)) as Update[]
        wait = 0
        for (const update of updates) {
          if (gen !== generation) return
          // Not the highest number ever seen: after a week without updates (or with another
          // bot's token) Telegram numbers them anew, perhaps lower. An offset beyond its newest
          // update confirms nothing, and the same updates would come back with every poll.
          offset = update.update_id + 1
          await handle(update).catch(error => deps.log(`telegram update: ${String(error)}`))
        }
      } catch (error) {
        if (!current(gen)) return
        deps.log(`telegram poll: ${String(error)}`)
        wait = Math.min(Math.max(wait * 2, deps.retryMs ?? 5000), 60_000)
        await pause(wait)
      }
    }
  }

  const start = () => {
    if (running || !token()) return
    running = true
    const gen = ++generation
    void loop(gen).finally(() => {
      if (gen === generation) running = false
    })
  }

  const stop = () => {
    running = false
    generation++
    abort?.abort()
    wake?.()
  }

  return {
    start,
    stop,
    // A new question: out at once when away.
    posted: (q: TelegramQuestion) => void send(q).catch(error => deps.log(`telegram send: ${String(error)}`)),
    // Answered somewhere else (the app, the shell, another session): the message says so.
    answeredElsewhere: (q: TelegramQuestion, choice: string | null, memo: string | null) => void closeMessage(q.id, answeredText(q, choice, memo, 'elsewhere')),
    finished: (sessionId: string, title: string, said: string) => void sendFinished(sessionId, title, said).catch(error => deps.log(`telegram send: ${String(error)}`)),
    approvalPosted: (a: TelegramApproval) => void sendApproval(a).catch(error => deps.log(`telegram send: ${String(error)}`)),
    approvalClosed: (a: TelegramApproval, decision: string) => {
      const messageId = deps.approvalMessage(a.id)
      if (!messageId || !chat()) return
      void call('editMessageText', { chat_id: chat(), message_id: messageId, text: approvalClosedText(a, decision, 'elsewhere') }).catch(error => deps.log(`telegram edit: ${String(error)}`))
    },
    // The person left the desk: what waits goes out.
    away: () => void sendPending(),
    status: () => ({ configured: token() !== null, bot, paired: chat() !== 0, name: deps.secret('telegram.name') ?? '', code: Date.now() < pairUntil ? pairCode : '', codeUntil: pairUntil }),
    // A token is checked with getMe before it is kept; null forgets the bot and the chat.
    setToken: async (value: string | null) => {
      stop()
      if (value === null) {
        for (const key of ['telegram.token', 'telegram.chat', 'telegram.user', 'telegram.name']) deps.setSecret(key, null)
        bot = ''
        return { ok: true as const }
      }
      const previous = token()
      deps.setSecret('telegram.token', value)
      try {
        const me = (await call('getMe', {})) as { username: string }
        bot = me.username
        start()
        return { ok: true as const, bot }
      } catch (error) {
        deps.setSecret('telegram.token', previous)
        if (previous) start()
        return { ok: false as const, error: String(error instanceof Error ? error.message : error) }
      }
    },
    pair: async () => {
      if (!bot && token()) bot = ((await call('getMe', {}).catch(() => ({ username: '' }))) as { username: string }).username
      // 128 bits, in the characters Telegram's start link takes.
      pairCode = randomBytes(16).toString('base64url')
      pairUntil = Date.now() + PAIR_MS
      pairFails.clear()
      return { code: pairCode, link: bot ? `https://t.me/${bot}?start=${pairCode}` : '' }
    },
    unpair: () => {
      for (const key of ['telegram.chat', 'telegram.user', 'telegram.name']) deps.setSecret(key, null)
    },
    test: () => call('sendMessage', { chat_id: chat(), text: say('telegram.test') }),
  }
}
