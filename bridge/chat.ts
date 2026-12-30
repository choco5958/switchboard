// Answering the decision queue from a messenger the person already has: what is the same for
// Telegram (telegram.ts), Discord (discord.ts) and Slack (slack.ts). Each of those carries
// messages and says who pressed or replied; everything about what goes out, what a press or a
// reply means and what may be allowed there is here, so the three can not differ in it.
//
// A messenger talks to one person only, the one who sent the one-time code the app showed. A
// question goes out only while the person is away from the desk (the app closed, the screen
// locked, or no keyboard and mouse for five minutes); when it is answered anywhere, its message
// is edited to say so and loses its buttons. The messenger's servers see what is sent: values
// that look like credentials are masked.

import { randomBytes } from 'node:crypto'
import { maskSecrets } from '../src/shared/pageLog.ts'
import { cut } from '../src/shared/text.ts'
import { tIn, type Lang } from '../src/shared/i18n/index.ts'

export type ChatService = 'telegram' | 'discord' | 'slack'

export type ChatQuestion = {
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

export type ChatApproval = { id: number; project: string; tool: string; summary: string; cwd: string; reason: string; status: string }

// What a message was about: a question, a permission ask, or a session that finished.
export type ChatAbout = 'question' | 'approval' | 'done'

export type ChatDeps = {
  fetch: typeof fetch
  secret: (key: string) => string | null
  setSecret: (key: string, value: string | null) => void
  lang: () => Lang
  away: () => boolean
  // Questions waiting for an answer, oldest first.
  pending: () => ChatQuestion[]
  question: (id: number) => ChatQuestion | undefined
  answer: (id: number, choice: string | null, memo: string | null) => void
  hold: (id: number) => void
  pendingApprovals: () => ChatApproval[]
  approval: (id: number) => ChatApproval | undefined
  // `note`: what the person wrote with a deny (a reply to the ask's message), for the session.
  answerApproval: (id: number, decision: 'allow' | 'deny' | 'terminal', note?: string) => boolean
  // The message each thing went out as in this messenger (kept in the bridge's database), and
  // back from a message to what it was about.
  sent: (about: ChatAbout, ref: string) => string | null
  save: (about: ChatAbout, ref: string, messageId: string) => void
  find: (messageId: string) => { about: ChatAbout; ref: string } | null
  // What to do with a reply to "finished": the session's next instruction, given now ('sent'),
  // once the session is open again ('later'), or not at all.
  instruct: (sessionId: string, text: string) => 'sent' | 'later' | 'gone'
  changed: () => void
  log: (text: string) => void
}

export type Button = { text: string; callback_data: string }

// What a messenger does for this file. `edit` without a keyboard takes the buttons away.
export type ChatWire = {
  linked: () => boolean
  send: (text: string, keyboard?: Button[][], replyTo?: string) => Promise<string>
  edit: (messageId: string, text: string, keyboard?: Button[][]) => Promise<unknown>
  // Whether the messenger shows this text whole, once it is written its way.
  fits?: (text: string) => boolean
  // A reply is written in the message's thread there (Slack), and the hints say so.
  threads?: boolean
}

// A button pressed by the linked person. `ack` ends the wait the button shows, with a word when
// there is one to say; `quiet`: the message itself changes and says it.
export type ChatPress = { messageId: string; data: string; ack: (text?: string, quiet?: boolean) => Promise<unknown> }

// Characters that change how a command looks without changing what runs: zero-width ones, and
// the controls that reorder text (bidi). Where a command is shown away from the app (a messenger,
// the phone page) each shows as [U+...], and a command with any is allowed in the app or the
// terminal only.
const HIDDEN = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/
export const hasHidden = (text: string): boolean => HIDDEN.test(text)
export const showHidden = (text: string): string =>
  text.replace(new RegExp(HIDDEN.source, 'g'), c => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)

// A permission ask as it goes out: what would run and where. Allow asks once more. A messenger
// may allow only what it shows whole: a summary that masking changed (a value that looks like a
// secret, which may also be a command reading one), one too long or one with hidden characters
// (hasHidden) is answered in the app or the terminal.
export function allowsHere(a: ChatApproval): boolean {
  return a.summary.length <= SUMMARY_SHOWN && maskSecrets(a.summary) === a.summary && !hasHidden(a.summary)
}
const SUMMARY_SHOWN = 3000
// A deny's reason as the closed message repeats it. A reply can be 4096 characters, Telegram's
// whole limit, so the edit with the summary would be refused and the buttons would stay.
const NOTE_SHOWN = 1000
// How much of a finished session's answer goes out.
const SAID_SHOWN = 600

const sureText = (a: ChatApproval, lang: Lang): string => maskSecrets(`${tIn(lang, 'telegram.approvalSure')}\n\n${a.tool}\n${showHidden(a.summary)}`)

export function approvalMessage(a: ChatApproval, lang: Lang, wire: Pick<ChatWire, 'fits' | 'threads'> = {}): { text: string; keyboard: Button[][]; allows: boolean } {
  const textOf = (here: boolean) =>
    maskSecrets(
      [
        tIn(lang, 'telegram.approvalHead', { project: a.project, id: a.id }),
        tIn(lang, 'telegram.approvalTool', { tool: a.tool }),
        a.cwd ? tIn(lang, 'telegram.approvalCwd', { cwd: a.cwd }) : '',
        '',
        showHidden(a.summary.length > SUMMARY_SHOWN ? `${cut(a.summary, SUMMARY_SHOWN - 1)}…` : a.summary),
        a.reason ? `\n${a.reason}` : '',
        here ? '' : `\n${tIn(lang, 'telegram.allowElsewhere')}`,
        `\n${tIn(lang, wire.threads ? 'chat.approvalHowToThread' : 'telegram.approvalHowTo')}`,
      ].filter((line, i) => line !== '' || i === 3).join('\n'),
    )
  const fits = wire.fits ?? (() => true)
  const allows = allowsHere(a) && fits(textOf(true)) && fits(sureText(a, lang))
  const first = allows ? [{ text: tIn(lang, 'telegram.allow'), callback_data: `p:${a.id}:allow` }] : []
  return {
    text: textOf(allows),
    allows,
    keyboard: [
      [...first, { text: tIn(lang, 'telegram.deny'), callback_data: `p:${a.id}:deny` }],
      [{ text: tIn(lang, 'telegram.terminal'), callback_data: `p:${a.id}:terminal` }],
    ],
  }
}

function options(q: ChatQuestion): { key: string; label: string }[] {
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
export function questionMessage(q: ChatQuestion, lang: Lang, threads = false): { text: string; keyboard: Button[][] } {
  const opts = options(q)
  const lines = [`[${q.task_title || q.project}] Q${q.id}`, q.question.length > 1500 ? `${cut(q.question, 1499)}…` : q.question]
  if (q.body) lines.push('', q.body.length > 800 ? `${cut(q.body, 799)}…` : q.body)
  if (opts.length > 0) lines.push('')
  for (const o of opts) lines.push(`(${o.key}) ${o.label}${o.key === q.recommend ? ` ${tIn(lang, 'telegram.recommended')}` : ''}`)
  lines.push('', tIn(lang, threads ? 'chat.howToThread' : 'telegram.howTo'))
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

// The one-time code that links a messenger to its person. Wrong codes are counted per sender: one
// that sent PAIR_TRIES is not heard for the rest of the code's life, and the code stays open for
// the person. `short`: one to type or copy by hand (Discord and Slack have no start link), 40 bits;
// there all senders together get PAIR_ALL tries, and then the code is spent.
const PAIR_MS = 10 * 60_000
const PAIR_TRIES = 5
const PAIR_ALL = 100
const PAIR_SENDERS = 1000
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const shortCode = (): string => Array.from(randomBytes(8), b => CODE_LETTERS[b % CODE_LETTERS.length]).join('')

export function pairing(short: boolean, now: () => number = Date.now) {
  let code = ''
  let until = 0
  let all = 0
  const fails = new Map<string, number>()
  return {
    make: (): string => {
      // 128 bits, in the characters Telegram's start link takes.
      code = short ? shortCode() : randomBytes(16).toString('base64url')
      until = now() + PAIR_MS
      all = 0
      fails.clear()
      return code
    },
    open: () => (code && now() <= until ? { code, until } : null),
    // Whether `given` is the code; it works once.
    take: (sender: string, given: string): boolean => {
      const tried = fails.get(sender) ?? 0
      const meant = short ? given.toUpperCase().replace(/[^A-Z0-9]/g, '') : given
      if (code && tried < PAIR_TRIES && meant === code && now() <= until) {
        code = ''
        fails.clear()
        return true
      }
      if (code && tried < PAIR_TRIES) {
        fails.set(sender, tried + 1)
        if (short && ++all >= PAIR_ALL) code = ''
        // Many senders trying: the oldest count goes (the long code itself cannot be guessed).
        if (fails.size > PAIR_SENDERS) fails.delete(fails.keys().next().value!)
      }
      return false
    },
  }
}

// Waits between tries to reach a messenger, each twice the last; `wake` ends one early.
export function pauser() {
  let wake: (() => void) | null = null
  return {
    pause: (ms: number) =>
      new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer)
          wake = null
          resolve()
        }
        const timer = setTimeout(done, ms)
        wake = done
      }),
    wake: () => wake?.(),
  }
}

export function createChat(name: ChatService, deps: ChatDeps, wire: ChatWire) {
  const say = (key: Parameters<typeof tIn>[1], vars?: Record<string, string | number>) => tIn(deps.lang(), key, vars)
  const logged = (what: string) => (error: unknown) => deps.log(`${name} ${what}: ${String(error)}`)

  // A question goes out once, while the person is away and a chat is linked.
  const send = async (q: ChatQuestion) => {
    if (!wire.linked() || !deps.away() || deps.sent('question', String(q.id)) !== null || q.status === 'answered') return
    const { text, keyboard } = questionMessage(q, deps.lang(), wire.threads)
    deps.save('question', String(q.id), await wire.send(text, keyboard))
  }

  const sendApproval = async (a: ChatApproval) => {
    if (!wire.linked() || !deps.away() || deps.sent('approval', String(a.id)) !== null || a.status !== 'pending') return
    const { text, keyboard } = approvalMessage(a, deps.lang(), wire)
    deps.save('approval', String(a.id), await wire.send(text, keyboard))
  }

  // A session is done: said once, with the first part of its answer.
  const sendFinished = async (sessionId: string, title: string, said: string) => {
    if (!wire.linked() || !deps.away()) return
    const howTo = say(wire.threads ? 'chat.doneHowToThread' : 'telegram.doneHowTo')
    const text = maskSecrets([title, said ? `\n${said.length > SAID_SHOWN ? `${cut(said, SAID_SHOWN - 1)}…` : said}` : '', `\n${howTo}`].filter(Boolean).join('\n'))
    deps.save('done', sessionId, await wire.send(text))
  }

  const sendPending = async () => {
    for (const a of deps.pendingApprovals()) await sendApproval(a).catch(logged('send'))
    for (const q of deps.pending()) await send(q).catch(logged('send'))
  }

  const approvalClosedText = (a: ChatApproval, decision: string, here: boolean, note = '') =>
    maskSecrets(
      [say('telegram.approvalHead', { project: a.project, id: a.id }), say('telegram.approvalTool', { tool: a.tool }), '', showHidden(cut(a.summary, 1500)), '',
        decision === 'deny' && note
          ? say('telegram.approvalDone.denyNote', { note })
          : say(`telegram.approvalDone.${decision === 'allow' ? 'allow' : decision === 'deny' ? 'deny' : decision === 'terminal' ? 'terminal' : 'expired'}` as 'telegram.approvalDone.allow'),
        !here && decision !== 'expired' ? say('telegram.elsewhere') : '',
      ].filter((line, i, all) => !(i === all.length - 1 && line === '')).join('\n'),
    )

  const closeQuestion = async (questionId: number, text: string) => {
    const messageId = deps.sent('question', String(questionId))
    if (!messageId || !wire.linked()) return
    await wire.edit(messageId, text).catch(logged('edit'))
  }

  const answeredText = (q: ChatQuestion, choice: string | null, memo: string | null, here: boolean) => {
    const picked = options(q).find(o => o.key === choice)
    const what = choice ? `(${choice}) ${picked?.label ?? ''}`.trim() : say('telegram.memoOnly')
    return maskSecrets(
      [`[${q.task_title || q.project}] Q${q.id}`, q.question, '', say(here ? 'telegram.answeredHere' : 'telegram.answeredElsewhere', { what }), memo ? memo : '']
        .filter((line, i, all) => !(i === all.length - 1 && line === ''))
        .join('\n'),
    )
  }

  // The linked person wrote back to one of our messages (`to`); `messageId` is what they wrote.
  const reply = async (messageId: string, to: string, text: string) => {
    const about = deps.find(to)
    if (!about) return
    // A reply to a permission ask denies it, and its words go to the session as the reason.
    if (about.about === 'approval') {
      const a = deps.approval(Number(about.ref))
      if (!a || a.status !== 'pending' || !deps.answerApproval(a.id, 'deny', text)) {
        await wire.send(say('telegram.approvalGone'), undefined, messageId)
        return
      }
      const note = text.trim()
      const shown = note.length > NOTE_SHOWN ? `${cut(note, NOTE_SHOWN - 1)}…` : note
      await wire.edit(to, approvalClosedText(a, 'deny', true, shown))
      return
    }
    if (about.about === 'done') {
      const given = deps.instruct(about.ref, text)
      await wire.send(say(`telegram.next.${given}`), undefined, messageId)
      return
    }
    const q = deps.question(Number(about.ref))
    if (!q) return
    if (q.status === 'answered') {
      await wire.send(say('telegram.already', { id: q.id }), undefined, messageId)
      return
    }
    const { choice, memo } = replyAnswer(text, options(q).map(o => o.key))
    deps.answer(q.id, choice, memo)
    await closeQuestion(q.id, answeredText(q, choice, memo, true))
  }

  const press = async ({ messageId, data, ack }: ChatPress) => {
    const [kind, id, key] = data.split(':')
    // A permission ask: allow shows the command again and asks once more (P); deny and
    // 'answer in the terminal' go at once; back returns to the first buttons.
    if (kind === 'p' || kind === 'P') {
      const a = deps.approval(Number(id))
      // Only the buttons of this ask's own message: an old message's buttons (a database made
      // again numbers asks from 1) do nothing.
      if (!a || a.status !== 'pending' || deps.sent('approval', String(a.id)) !== messageId) {
        await ack(say('telegram.approvalGone'))
        return
      }
      const asked = approvalMessage(a, deps.lang(), wire)
      if (key === 'allow' && !asked.allows) {
        await ack(say('telegram.allowElsewhere'))
        return
      }
      if (kind === 'p' && key === 'allow') {
        await ack()
        await wire.edit(messageId, sureText(a, deps.lang()), [[{ text: say('telegram.allowSure'), callback_data: `P:${a.id}:allow` }, { text: say('telegram.back'), callback_data: `p:${a.id}:back` }]])
        return
      }
      if (key === 'back') {
        await ack()
        await wire.edit(messageId, asked.text, asked.keyboard)
        return
      }
      const decision = kind === 'P' && key === 'allow' ? 'allow' : key === 'deny' ? 'deny' : key === 'terminal' ? 'terminal' : null
      if (!decision) return
      deps.answerApproval(a.id, decision)
      await ack(say('telegram.sent'), true)
      await wire.edit(messageId, approvalClosedText(a, decision, true))
      return
    }
    const q = deps.question(Number(id))
    if (!q || q.status === 'answered' || deps.sent('question', String(q.id)) !== messageId) {
      await ack(say('telegram.already', { id: Number(id) }))
      return
    }
    if (kind === 'h') {
      deps.hold(q.id)
      await ack(say('telegram.held'))
      return
    }
    const choice = options(q).some(o => o.key === key) ? key! : null
    if (!choice) return
    deps.answer(q.id, choice, null)
    await ack(say('telegram.sent'), true)
    await closeQuestion(q.id, answeredText(q, choice, null, true))
  }

  return {
    say,
    press,
    reply,
    sendPending,
    // A new question: out at once when away.
    posted: (q: ChatQuestion) => void send(q).catch(logged('send')),
    // Answered somewhere else (the app, the shell, another messenger): the message says so.
    answeredElsewhere: (q: ChatQuestion, choice: string | null, memo: string | null) => void closeQuestion(q.id, answeredText(q, choice, memo, false)),
    finished: (sessionId: string, title: string, said: string) => void sendFinished(sessionId, title, said).catch(logged('send')),
    approvalPosted: (a: ChatApproval) => void sendApproval(a).catch(logged('send')),
    approvalClosed: (a: ChatApproval, decision: string) => {
      const messageId = deps.sent('approval', String(a.id))
      if (!messageId || !wire.linked()) return
      void wire.edit(messageId, approvalClosedText(a, decision, false)).catch(logged('edit'))
    },
    // The person left the desk: what waits goes out.
    away: () => void sendPending(),
    test: () => wire.send(say('telegram.test')),
  }
}

// What the settings screen shows of one messenger. `app`: the app's own id there, `link`: where
// the person opens the chat with the bot, `invite`: where it is let into a server of theirs.
export type ChatStatus = {
  configured: boolean; bot: string; paired: boolean; name: string; code: string; codeUntil: number
  link?: string; invite?: string; problem?: string
}

export type ChatHandle = Pick<ReturnType<typeof createChat>, 'posted' | 'answeredElsewhere' | 'finished' | 'approvalPosted' | 'approvalClosed' | 'away' | 'test'> & {
  start: () => void
  stop: () => void
  status: () => ChatStatus
  // The tokens are checked with the messenger before they are kept; null forgets the bot and the person.
  setToken: (value: Record<string, string> | null) => Promise<{ ok: true } | { ok: false; error: string }>
  // Whether these look like that messenger's tokens; else the words that say what is wrong.
  badToken: (value: Record<string, string>) => Parameters<typeof tIn>[1] | null
  pair: () => Promise<{ code: string; link: string }>
  unpair: () => void
}
