// The person's own Telegram bot (chat.ts has what it says and what an answer means).
//
// The bridge polls Telegram (getUpdates, long polling): nothing listens on a port, and no
// relay of ours sits between. The bot talks to one chat only, the one that sent
// `/start <code>` with the one-time code the app showed; every button press and reply from
// anyone else is refused.

import { createChat, pairing, pauser, type Button, type ChatDeps, type ChatHandle } from './chat.ts'

export const TELEGRAM_API = 'https://api.telegram.org'
const POLL_SECONDS = 25
// How long a call may go unanswered past what Telegram itself holds it (getUpdates' timeout).
// Without a limit, a connection that died silently (the lid closed mid-poll, another Wi-Fi) is
// waited on for Node's own five minutes, and nothing the person taps in Telegram arrives.
const STALL_MS = 15_000
const KEPT = ['telegram.chat', 'telegram.user', 'telegram.name']

export type TelegramDeps = ChatDeps & {
  api: string
  // The first wait after a failed poll (5 s; tests make it short).
  retryMs?: number
  // POLL_SECONDS and STALL_MS, for tests.
  pollSeconds?: number
  stallMs?: number
}

type Update = {
  update_id: number
  message?: { message_id: number; chat: { id: number; type: string; first_name?: string; username?: string }; from?: { id: number }; text?: string; reply_to_message?: { message_id: number } }
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number } } }
}

export function createTelegram(deps: TelegramDeps): ChatHandle {
  let running = false
  let abort: AbortController | null = null
  let offset = 0
  let bot = ''
  const code = pairing(false)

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

  const markup = (keyboard?: Button[][]) => (keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {})
  const core = createChat('telegram', deps, {
    linked: () => chat() !== 0,
    send: async (text, keyboard, replyTo) => {
      const sent = (await call('sendMessage', { chat_id: chat(), text, ...markup(keyboard), ...(replyTo ? { reply_to_message_id: Number(replyTo) } : {}) })) as { message_id: number }
      return String(sent.message_id)
    },
    edit: (messageId, text, keyboard) => call('editMessageText', { chat_id: chat(), message_id: Number(messageId), text, ...markup(keyboard) }),
  })
  const { say } = core

  // The answer to a button press only ends the button's spinner and shows a word. Telegram refuses
  // it for a press it hands over late, after a lost connection or a sleeping computer ("query is
  // too old and response timeout expired"). The press itself still counts: what it asked for is
  // done and its message is edited, as for one answered in time.
  const ack = (press: { id: string }, text?: string) =>
    call('answerCallbackQuery', { callback_query_id: press.id, ...(text ? { text } : {}) }).catch(error => deps.log(`telegram press: ${String(error)}`))

  const handle = async (update: Update) => {
    const message = update.message
    if (message?.text?.startsWith('/start')) {
      if (message.chat.type !== 'private') return
      if (!code.take(String(message.chat.id), message.text.split(/\s+/)[1] ?? '')) {
        await call('sendMessage', { chat_id: message.chat.id, text: say('telegram.badCode') })
        return
      }
      deps.setSecret('telegram.chat', String(message.chat.id))
      deps.setSecret('telegram.user', String(message.from?.id ?? message.chat.id))
      deps.setSecret('telegram.name', message.chat.first_name ?? message.chat.username ?? '')
      deps.changed()
      await call('sendMessage', { chat_id: message.chat.id, text: say('telegram.paired') })
      await core.sendPending()
      return
    }
    if (message?.reply_to_message && message.text && message.from?.id === user() && message.chat.id === chat()) {
      await core.reply(String(message.message_id), String(message.reply_to_message.message_id), message.text)
      return
    }
    const press = update.callback_query
    if (!press) return
    if (press.from.id !== user() || press.message?.chat.id !== chat()) {
      await ack(press, say('telegram.notYou'))
      return
    }
    await core.press({ messageId: String(press.message.message_id), data: press.data ?? '', ack: text => ack(press, text) })
  }

  // Each start is a new generation: a loop of an older one (stopped while it slept between
  // failed polls, then started again by setToken) leaves instead of polling beside the new one.
  let generation = 0
  const sleep = pauser()
  const current = (gen: number) => gen === generation && running && token() !== null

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
        await sleep.pause(wait)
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
    sleep.wake()
  }

  const { posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test } = core
  return {
    posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test,
    start,
    stop,
    status: () => ({ configured: token() !== null, bot, paired: chat() !== 0, name: deps.secret('telegram.name') ?? '', code: code.open()?.code ?? '', codeUntil: code.open()?.until ?? 0 }),
    badToken: value => (/^\d+:[A-Za-z0-9_-]{20,}$/.test(value.token ?? '') ? null : 'telegram.badToken'),
    // Checked with getMe before it is kept.
    setToken: async value => {
      stop()
      if (value === null) {
        for (const key of ['telegram.token', ...KEPT]) deps.setSecret(key, null)
        bot = ''
        return { ok: true }
      }
      const previous = token()
      deps.setSecret('telegram.token', value.token ?? '')
      try {
        bot = ((await call('getMe', {})) as { username: string }).username
        start()
        return { ok: true }
      } catch (error) {
        deps.setSecret('telegram.token', previous)
        if (previous) start()
        return { ok: false, error: String(error instanceof Error ? error.message : error) }
      }
    },
    pair: async () => {
      if (!bot && token()) bot = ((await call('getMe', {}).catch(() => ({ username: '' }))) as { username: string }).username
      const made = code.make()
      return { code: made, link: bot ? `https://t.me/${bot}?start=${made}` : '' }
    },
    unpair: () => {
      for (const key of KEPT) deps.setSecret(key, null)
    },
  }
}
