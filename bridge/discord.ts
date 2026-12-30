// The person's own Discord bot (chat.ts has what it says and what an answer means).
//
// The bridge keeps a connection to Discord's gateway and hears two things on it: direct messages
// to the bot, and presses of its buttons. Direct messages need no privileged intent. The bot
// answers one person only, in the direct chat the one-time code came from. Messages go out as an
// embed: it holds 4096 characters where a plain message holds 2000, and mentions in it ping nobody.

import { createChat, pairing, pauser, type Button, type ChatDeps, type ChatHandle } from './chat.ts'
import { askApi, connectSocket, looksLikeCode, type Connect, type Sock } from './chatSocket.ts'
import { cut } from '../src/shared/text.ts'

export const DISCORD_API = 'https://discord.com/api/v10'
const DIRECT_MESSAGES = 1 << 12
const EPHEMERAL = 1 << 6
const EMBED_MAX = 4096
const HELLO_MS = 15_000
// Closed for a reason another try cannot change: a wrong token, or what the bot asked for.
const FATAL = [4004, 4010, 4011, 4012, 4013, 4014]
const LINK = ['discord.channel', 'discord.user', 'discord.name', 'discord.last']
const ALL = ['discord.token', 'discord.bot', 'discord.me', 'discord.app', ...LINK]

export type DiscordDeps = ChatDeps & {
  api: string
  connect?: Connect
  retryMs?: number
}

// Discord draws markdown, and a command shown changed would be allowed for something else: every
// character with a meaning there is escaped. The colon too: links and emoji names start with it.
export const escapeDiscord = (text: string): string => text.replace(/[\\*_~`|>#\-+.[\]()<:@]/g, '\\$&')

// Escaped and within the limit, never cut between a backslash and what it escapes.
export function discordText(text: string): string {
  const whole = escapeDiscord(text)
  if (whole.length <= EMBED_MAX) return whole
  let kept = text
  while (escapeDiscord(kept).length > EMBED_MAX - 1) kept = cut(kept, kept.length - Math.max(1, Math.ceil((escapeDiscord(kept).length - EMBED_MAX + 1) / 2)))
  return `${escapeDiscord(kept)}…`
}

// Five rows of five at most: one button to a row while that holds, as in Telegram.
export function discordRows(keyboard: Button[][]): unknown[] {
  const flat = keyboard.flat()
  const rows = keyboard.length <= 5 ? keyboard : Array.from({ length: Math.min(5, Math.ceil(flat.length / 5)) }, (_, i) => flat.slice(i * 5, i * 5 + 5))
  const style = (data: string) => (data.startsWith('P:') ? 3 : data.endsWith(':deny') ? 4 : data.startsWith('a:') ? 1 : 2)
  return rows.map(row => ({ type: 1, components: row.map(b => ({ type: 2, style: style(b.callback_data), label: cut(b.text, 80), custom_id: b.callback_data })) }))
}

type Message = { id: string; channel_id: string; guild_id?: string; author?: { id: string; bot?: boolean; username?: string; global_name?: string }; content?: string; message_reference?: { message_id?: string } }
type Interaction = { id: string; token: string; type: number; channel_id?: string; user?: { id: string }; member?: { user?: { id: string } }; data?: { custom_id?: string }; message?: { id: string } }

export function createDiscord(deps: DiscordDeps): ChatHandle {
  const connect = deps.connect ?? connectSocket
  const code = pairing(true)
  let problem = ''

  const token = () => deps.secret('discord.token')
  const channel = () => deps.secret('discord.channel') ?? ''
  const user = () => deps.secret('discord.user') ?? ''

  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const { status, json } = await askApi(deps.fetch, `${deps.api}${path}`, {
      method,
      headers: { authorization: `Bot ${token() ?? ''}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (status < 200 || status >= 300) throw new Error(typeof json.message === 'string' ? json.message : `HTTP ${status}`)
    return json
  }

  const content = (text: string, keyboard: Button[][] = []) => ({ embeds: [{ description: discordText(text) }], components: discordRows(keyboard), allowed_mentions: { parse: [] } })
  const post = async (to: string, text: string, keyboard?: Button[][], replyTo?: string): Promise<string> =>
    ((await call('POST', `/channels/${to}/messages`, { ...content(text, keyboard), ...(replyTo ? { message_reference: { message_id: replyTo, fail_if_not_exists: false } } : {}) })) as { id: string }).id

  const core = createChat('discord', deps, {
    linked: () => channel() !== '',
    send: (text, keyboard, replyTo) => post(channel(), text, keyboard, replyTo),
    edit: (messageId, text, keyboard) => call('PATCH', `/channels/${channel()}/messages/${messageId}`, content(text, keyboard)),
    fits: text => escapeDiscord(text).length <= EMBED_MAX,
  })
  const { say } = core

  const newer = (id: string) => {
    const last = deps.secret('discord.last')
    return !last || BigInt(id) > BigInt(last)
  }

  const heard = async (message: Message) => {
    const from = message.author
    const text = (message.content ?? '').trim()
    if (!from || from.bot || message.guild_id || !text) return
    const mine = from.id === user() && message.channel_id === channel()
    if (mine) {
      if (!newer(message.id)) return
      deps.setSecret('discord.last', message.id)
    }
    const to = message.message_reference?.message_id
    if (code.open() && !to && (!mine || looksLikeCode(text))) {
      if (!code.take(from.id, text)) {
        await post(message.channel_id, say('telegram.badCode'))
        return
      }
      deps.setSecret('discord.channel', message.channel_id)
      deps.setSecret('discord.user', from.id)
      deps.setSecret('discord.name', from.global_name || from.username || '')
      deps.setSecret('discord.last', message.id)
      deps.changed()
      await post(message.channel_id, say('telegram.paired'))
      await core.sendPending()
      return
    }
    if (!mine) return
    if (to) await core.reply(message.id, to, text)
    else await post(message.channel_id, say('chat.loose'))
  }

  const pressed = async (press: Interaction) => {
    // Without an answer in three seconds Discord tells the person that the press failed.
    let answered = false
    const answer = (type: number, data?: unknown) => {
      if (answered) return Promise.resolve()
      answered = true
      return call('POST', `/interactions/${press.id}/${press.token}/callback`, { type, ...(data ? { data } : {}) }).catch(error => deps.log(`discord press: ${String(error)}`))
    }
    const ack = (text?: string, quiet = false) =>
      text && !quiet ? answer(4, { embeds: [{ description: discordText(text) }], flags: EPHEMERAL, allowed_mentions: { parse: [] } }) : answer(6)
    const who = press.user?.id ?? press.member?.user?.id
    if (press.type !== 3 || !press.message) return
    if (who !== user() || press.channel_id !== channel()) {
      await ack(say('telegram.notYou'))
      return
    }
    await core.press({ messageId: press.message.id, data: press.data?.custom_id ?? '', ack })
    await ack()
  }

  // One after another, in the order they came.
  let queue: Promise<unknown> = Promise.resolve()
  const queued = (what: () => Promise<unknown>) => {
    queue = queue.then(what).catch(error => deps.log(`discord message: ${String(error)}`))
  }

  // Replies written while nothing was connected (the computer slept past what Discord resumes).
  const catchUp = async () => {
    const last = deps.secret('discord.last')
    if (!channel() || !last) return
    const missed = (await call('GET', `/channels/${channel()}/messages?after=${last}&limit=50`)) as Message[]
    for (const message of missed.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))) await heard(message)
  }

  let running = false
  let generation = 0
  let socket: Sock | null = null
  const sleep = pauser()
  const current = (gen: number) => gen === generation && running && token() !== null
  // The gateway session to go on with after a lost connection: what was missed comes again.
  let session: { id: string; url: string } | null = null
  let seq: number | null = null

  // One connection, from its opening to its end: why it closed, and whether it was up.
  const once = (url: string, gen: number) =>
    new Promise<{ code: number; up: boolean }>(resolve => {
      let beat: ReturnType<typeof setTimeout> | null = null
      let acked = true
      let up = false
      const hello = setTimeout(() => sock.close(4000), HELLO_MS)
      const sock: Sock = connect(`${url}?v=10&encoding=json`, {
        closed: at => {
          clearTimeout(hello)
          if (beat) clearTimeout(beat)
          if (socket === sock) socket = null
          resolve({ code: at, up })
        },
        message: (frame: { op: number; d: any; s: number | null; t: string | null }) => {
          if (gen !== generation) return
          if (typeof frame.s === 'number') seq = frame.s
          const heartbeat = () => sock.send({ op: 1, d: seq })
          if (frame.op === 10) {
            clearTimeout(hello)
            const every = Number(frame.d.heartbeat_interval)
            const tick = () => {
              // No answer to the last one: the connection is dead, though nothing said so.
              if (!acked) return sock.close(4000)
              acked = false
              heartbeat()
              beat = setTimeout(tick, every)
            }
            beat = setTimeout(tick, every * Math.random())
            if (session) sock.send({ op: 6, d: { token: token(), session_id: session.id, seq } })
            else sock.send({ op: 2, d: { token: token(), intents: DIRECT_MESSAGES, properties: { os: process.platform, browser: 'switchboard', device: 'switchboard' } } })
          } else if (frame.op === 11) acked = true
          else if (frame.op === 1) heartbeat()
          else if (frame.op === 7) sock.close(4000)
          else if (frame.op === 9) {
            if (frame.d !== true) session = null
            sock.close(4000)
          } else if (frame.op === 0) {
            if (frame.t === 'READY') {
              session = { id: frame.d.session_id, url: frame.d.resume_gateway_url }
              up = true
              queued(catchUp)
            } else if (frame.t === 'RESUMED') up = true
            else if (frame.t === 'MESSAGE_CREATE') queued(() => heard(frame.d as Message))
            // Not behind the messages: a press has three seconds.
            else if (frame.t === 'INTERACTION_CREATE') void pressed(frame.d as Interaction).catch(error => deps.log(`discord press: ${String(error)}`))
          }
        },
      })
      socket = sock
    })

  const loop = async (gen: number) => {
    let wait = 0
    while (current(gen)) {
      try {
        const url = session?.url ?? ((await call('GET', '/gateway/bot')) as { url: string }).url
        if (!current(gen)) return
        const { code: why, up } = await once(url, gen)
        if (!current(gen)) return
        if (FATAL.includes(why)) {
          problem = say('chat.problemToken')
          deps.changed()
          deps.log(`discord gateway: closed for good (${why})`)
          return
        }
        if (up) wait = 0
        // A session that would not go on is not tried again: 1000 new ones a day are allowed.
        else session = null
      } catch (error) {
        if (!current(gen)) return
        deps.log(`discord gateway: ${String(error)}`)
      }
      wait = Math.min(Math.max(wait * 2, deps.retryMs ?? 2000), 5 * 60_000)
      await sleep.pause(wait)
    }
  }

  const start = () => {
    if (running || !token()) return
    running = true
    problem = ''
    session = null
    seq = null
    const gen = ++generation
    void loop(gen).finally(() => {
      if (gen === generation) running = false
    })
  }

  const stop = () => {
    running = false
    generation++
    socket?.close(1000)
    sleep.wake()
  }

  const app = () => deps.secret('discord.app') ?? ''
  const me = () => deps.secret('discord.me') ?? ''
  const { posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test } = core
  return {
    posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test,
    start,
    stop,
    status: () => ({
      configured: token() !== null, bot: deps.secret('discord.bot') ?? '', paired: channel() !== '', name: deps.secret('discord.name') ?? '',
      code: code.open()?.code ?? '', codeUntil: code.open()?.until ?? 0,
      link: me() ? `https://discord.com/users/${me()}` : '',
      invite: app() ? `https://discord.com/oauth2/authorize?client_id=${app()}&scope=bot&permissions=0` : '',
      problem,
    }),
    badToken: value => (/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(value.token ?? '') ? null : 'chat.badDiscordToken'),
    setToken: async value => {
      stop()
      if (value === null) {
        for (const key of ALL) deps.setSecret(key, null)
        problem = ''
        return { ok: true }
      }
      const previous = token()
      const before = me()
      deps.setSecret('discord.token', value.token ?? '')
      try {
        const bot = (await call('GET', '/users/@me')) as { id: string; username: string }
        const application = (await call('GET', '/applications/@me')) as { id: string }
        deps.setSecret('discord.bot', bot.username)
        deps.setSecret('discord.me', bot.id)
        deps.setSecret('discord.app', application.id)
        // Another bot has no chat with the person yet.
        if (before && before !== bot.id) for (const key of LINK) deps.setSecret(key, null)
        start()
        return { ok: true }
      } catch (error) {
        deps.setSecret('discord.token', previous)
        if (previous) start()
        return { ok: false, error: String(error instanceof Error ? error.message : error) }
      }
    },
    pair: async () => ({ code: code.make(), link: me() ? `https://discord.com/users/${me()}` : '' }),
    unpair: () => {
      for (const key of LINK) deps.setSecret(key, null)
    },
  }
}
