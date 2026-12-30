// The person's own Slack app (chat.ts has what it says and what an answer means).
//
// Socket Mode: the bridge opens a connection to Slack and hears direct messages to the app and
// presses of its buttons on it, so no address of this computer is open to the internet. The app
// answers one person only, in the direct chat the one-time code came from. A reply is a message
// in the thread of the one it answers. Messages are plain text blocks: Slack changes nothing in
// them, no link opens a preview and no name pings anyone.

import { createChat, pairing, pauser, type Button, type ChatDeps, type ChatHandle } from './chat.ts'
import { askApi, connectSocket, looksLikeCode, type Connect, type Sock } from './chatSocket.ts'
import { cut } from '../src/shared/text.ts'

export const SLACK_API = 'https://slack.com/api'
const SECTION_MAX = 3000
const HELLO_MS = 15_000
// A connection that died while the computer slept says nothing (Slack pings it below what this
// side sees): a new one takes over this often, and at once when the clock jumped.
const RENEW_MS = 10 * 60_000
const LOOK_MS = 20_000
const LINK = ['slack.channel', 'slack.user']
const ALL = ['slack.token', 'slack.app', 'slack.bot', 'slack.team', 'slack.me', ...LINK]
// Answers no other try changes.
const REFUSED = ['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired', 'not_allowed_token_type', 'missing_scope']

export type SlackDeps = ChatDeps & {
  api: string
  connect?: Connect
  retryMs?: number
  renewMs?: number
}

// What Slack makes the app from, so the person sets nothing by hand but its two tokens.
export const SLACK_MANIFEST = {
  _metadata: { major_version: 1 },
  display_information: { name: 'Switchboard' },
  features: {
    bot_user: { display_name: 'Switchboard', always_online: true },
    app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
  },
  oauth_config: { scopes: { bot: ['chat:write', 'im:history'] } },
  settings: {
    event_subscriptions: { bot_events: ['message.im'] },
    interactivity: { is_enabled: true },
    socket_mode_enabled: true,
    org_deploy_enabled: false,
    token_rotation_enabled: false,
  },
}
export const slackNewApp = (): string => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_MANIFEST))}`

const escapeSlack = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// What the person typed, from how Slack sends it: links in <...>, and three characters escaped.
export const slackTyped = (text: string): string =>
  text
    .replace(/<((?:https?|mailto|tel):[^|>]+)(?:\|([^>]*))?>/g, (_, link: string, label?: string) => (/^https?:/.test(link) ? link : (label ?? link)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

export function slackBlocks(text: string, keyboard: Button[][] = []): unknown[] {
  const blocks: unknown[] = []
  for (let rest = text; rest; ) {
    const part = cut(rest, SECTION_MAX)
    rest = rest.slice(part.length)
    // A section of blanks alone is refused.
    if (part.trim()) blocks.push({ type: 'section', expand: true, text: { type: 'plain_text', text: part, emoji: false } })
  }
  const style = (data: string) => (data.startsWith('P:') ? { style: 'primary' } : data.endsWith(':deny') ? { style: 'danger' } : {})
  const buttons = keyboard.flat().slice(0, 25)
  if (buttons.length > 0)
    blocks.push({ type: 'actions', elements: buttons.map(b => ({ type: 'button', text: { type: 'plain_text', text: cut(b.text, 75), emoji: false }, value: b.callback_data, action_id: b.callback_data, ...style(b.callback_data) })) })
  return blocks
}

type Message = { type?: string; subtype?: string; channel_type?: string; channel: string; user?: string; bot_id?: string; text?: string; ts: string; thread_ts?: string }
type Press = { type?: string; user?: { id: string }; channel?: { id: string }; container?: { message_ts?: string }; actions?: { value?: string }[] }

export function createSlack(deps: SlackDeps): ChatHandle {
  const connect = deps.connect ?? connectSocket
  const renewMs = deps.renewMs ?? RENEW_MS
  const code = pairing(true)
  let problem = ''

  const token = () => deps.secret('slack.token')
  const appToken = () => deps.secret('slack.app')
  const channel = () => deps.secret('slack.channel') ?? ''
  const user = () => deps.secret('slack.user') ?? ''

  const call = async (method: string, body: Record<string, unknown> = {}, key = token()): Promise<any> => {
    const { status, json } = await askApi(deps.fetch, `${deps.api}/${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key ?? ''}`, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    })
    if (json.ok !== true) throw new Error(typeof json.error === 'string' ? json.error : `HTTP ${status}`)
    return json
  }

  // `text` is what the notification shows; the blocks are the message.
  const content = (text: string, keyboard?: Button[][]) => ({ text: escapeSlack(cut(text, 300)), blocks: slackBlocks(text, keyboard), unfurl_links: false, unfurl_media: false })
  const post = async (to: string, text: string, keyboard?: Button[][], thread?: string): Promise<string> =>
    ((await call('chat.postMessage', { channel: to, ...content(text, keyboard), ...(thread ? { thread_ts: thread } : {}) })) as { ts: string }).ts

  // The thread a message the person wrote belongs to: an answer to it goes there.
  const threads = new Map<string, string>()
  const core = createChat('slack', deps, {
    linked: () => channel() !== '',
    send: (text, keyboard, replyTo) => post(channel(), text, keyboard, replyTo ? (threads.get(replyTo) ?? replyTo) : undefined),
    edit: (messageId, text, keyboard) => call('chat.update', { channel: channel(), ts: messageId, ...content(text, keyboard) }),
    threads: true,
  })
  const { say } = core

  // Slack sends an event again when it is not sure it arrived; each counts once.
  const seen = new Set<string>()
  const first = (id: string) => {
    if (seen.has(id)) return false
    seen.add(id)
    if (seen.size > 500) seen.delete(seen.values().next().value!)
    return true
  }

  const heard = async (message: Message) => {
    const text = slackTyped(message.text ?? '').trim()
    if (message.type !== 'message' || message.channel_type !== 'im' || message.subtype || message.bot_id || !message.user || !text) return
    if (message.user === deps.secret('slack.me') || !first(`m${message.ts}`)) return
    const mine = message.user === user() && message.channel === channel()
    const to = message.thread_ts && message.thread_ts !== message.ts ? message.thread_ts : undefined
    if (code.open() && !to && (!mine || looksLikeCode(text))) {
      if (!code.take(message.user, text)) {
        await post(message.channel, say('telegram.badCode'))
        return
      }
      deps.setSecret('slack.channel', message.channel)
      deps.setSecret('slack.user', message.user)
      deps.changed()
      await post(message.channel, say('telegram.paired'))
      await core.sendPending()
      return
    }
    if (!mine) return
    if (!to) {
      await post(message.channel, say('chat.looseThread'))
      return
    }
    threads.set(message.ts, to)
    try {
      await core.reply(message.ts, to, text)
    } finally {
      threads.delete(message.ts)
    }
  }

  const pressed = async (press: Press) => {
    const messageId = press.container?.message_ts
    if (press.type !== 'block_actions' || !messageId || press.user?.id !== user() || press.channel?.id !== channel()) return
    // The press itself was answered as it came (once); a word goes into the message's thread.
    await core.press({ messageId, data: press.actions?.[0]?.value ?? '', ack: (text, quiet) => (text && !quiet ? post(channel(), text, undefined, messageId) : Promise.resolve()) })
  }

  let running = false
  let generation = 0
  const sleep = pauser()
  const sockets = new Set<Sock>()
  const current = (gen: number) => gen === generation && running && token() !== null

  // One connection. `over` comes when another should take its place: it closed, Slack says it
  // will, or it is old. It stays open until the next one is up, so no press falls between them.
  const once = async (gen: number): Promise<{ up: boolean; why: string }> => {
    const { url } = (await call('apps.connections.open', {}, appToken())) as { url: string }
    if (!current(gen)) return { up: false, why: '' }
    const older = [...sockets]
    return new Promise(resolve => {
      let up = false
      let looked = Date.now()
      const born = looked
      const over = (why: string) => {
        clearTimeout(hello)
        clearInterval(look)
        resolve({ up, why })
      }
      const hello = setTimeout(() => sock.close(4000), HELLO_MS)
      const look = setInterval(() => {
        const at = Date.now()
        if (at - looked > LOOK_MS * 3 || at - born > renewMs) over('old')
        looked = at
      }, Math.min(LOOK_MS, renewMs))
      const sock: Sock = connect(url, {
        closed: () => {
          sockets.delete(sock)
          over('closed')
        },
        message: (frame: { type?: string; reason?: string; envelope_id?: string; payload?: any }) => {
          if (gen !== generation) return
          if (frame.envelope_id) sock.send({ envelope_id: frame.envelope_id })
          if (frame.type === 'hello') {
            clearTimeout(hello)
            up = true
            for (const one of older) one.close()
          } else if (frame.type === 'disconnect') over(frame.reason ?? '')
          else if (frame.type === 'events_api') void heard(frame.payload?.event as Message).catch(error => deps.log(`slack message: ${String(error)}`))
          else if (frame.type === 'interactive' && first(`e${frame.envelope_id}`)) void pressed(frame.payload as Press).catch(error => deps.log(`slack press: ${String(error)}`))
        },
      })
      sockets.add(sock)
    })
  }

  const fatal = (key: 'chat.problemToken' | 'chat.problemSocket', why: string) => {
    problem = say(key)
    deps.changed()
    deps.log(`slack socket: closed for good (${why})`)
  }

  const loop = async (gen: number) => {
    let wait = 0
    while (current(gen)) {
      let up = false
      try {
        const ended = await once(gen)
        if (!current(gen)) return
        up = ended.up
        if (ended.why === 'link_disabled') return fatal('chat.problemSocket', ended.why)
      } catch (error) {
        if (!current(gen)) return
        const why = error instanceof Error ? error.message : String(error)
        deps.log(`slack socket: ${why}`)
        if (REFUSED.includes(why)) return fatal('chat.problemToken', why)
      }
      wait = up ? 0 : Math.min(Math.max(wait * 2, deps.retryMs ?? 2000), 60_000)
      // Never in a tight circle, even where each connection comes up and closes at once.
      await sleep.pause(Math.max(wait, Math.min(deps.retryMs ?? 500, 500)))
    }
  }

  const closeAll = () => {
    for (const one of [...sockets]) one.close()
  }

  const start = () => {
    if (running || !token() || !appToken()) return
    running = true
    problem = ''
    const gen = ++generation
    void loop(gen).finally(() => {
      if (gen !== generation) return
      running = false
      closeAll()
    })
  }

  const stop = () => {
    running = false
    generation++
    closeAll()
    sleep.wake()
  }

  const { posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test } = core
  return {
    posted, answeredElsewhere, finished, approvalPosted, approvalClosed, away, test,
    start,
    stop,
    status: () => ({
      configured: token() !== null, bot: deps.secret('slack.bot') ?? '', paired: channel() !== '', name: deps.secret('slack.team') ?? '',
      code: code.open()?.code ?? '', codeUntil: code.open()?.until ?? 0,
      invite: slackNewApp(),
      problem,
    }),
    badToken: value => (!/^xoxb-[\w-]{20,}$/.test(value.token ?? '') ? 'chat.badSlackBot' : !/^xapp-[\w-]{20,}$/.test(value.app ?? '') ? 'chat.badSlackApp' : null),
    setToken: async value => {
      stop()
      if (value === null) {
        for (const key of ALL) deps.setSecret(key, null)
        problem = ''
        return { ok: true }
      }
      try {
        const who = (await call('auth.test', {}, value.token)) as { user: string; user_id: string; team: string; team_id: string }
        // Only to see that this one is right too: the address it gives goes unused.
        await call('apps.connections.open', {}, value.app)
        const me = `${who.user_id}`
        if (deps.secret('slack.me') && deps.secret('slack.me') !== me) for (const key of LINK) deps.setSecret(key, null)
        deps.setSecret('slack.token', value.token ?? '')
        deps.setSecret('slack.app', value.app ?? '')
        deps.setSecret('slack.bot', who.user)
        deps.setSecret('slack.me', me)
        deps.setSecret('slack.team', who.team)
        start()
        return { ok: true }
      } catch (error) {
        start()
        return { ok: false, error: String(error instanceof Error ? error.message : error) }
      }
    },
    pair: async () => ({ code: code.make(), link: '' }),
    unpair: () => {
      for (const key of LINK) deps.setSecret(key, null)
    },
  }
}
