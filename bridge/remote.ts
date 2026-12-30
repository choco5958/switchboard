// Working from the phone beyond answering: a new session, a terminal's screen, typing into it.
// The terminals belong to the app, not to the bridge, so the bridge hands the app what a phone
// asked (createAsks) and gives its answer back. Only an app that holds the key takes and answers
// asks (server.ts appOnly), and the event that announces one carries nothing of it.
//
// Typing runs anything on this computer, so it takes more than a paired phone. The person allows
// it for that phone in the app on the computer; the phone then registers its own face or
// fingerprint check (WebAuthn, a key in the phone's secure hardware), and each stretch of typing
// starts with that check (createUnlock). A phone somebody else picks up unlocked does not type.

import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { fromB64, toB64 } from './mobile/aead.js'

export type RemoteAsk = { id: string; kind: string; body: Record<string, unknown> }
export type RemoteReply = { status: number; json: unknown }

// A start may wait for the agent's own checks (its folder trust, its hooks).
const ASK_MS = 40_000
const ASKS_MAX = 50

export function createAsks(options: { online: () => boolean; announce: () => void; words: (why: 'closed' | 'late' | 'busy') => string; waitMs?: number }) {
  const waiting = new Map<string, { ask: RemoteAsk; taken: boolean; done: (reply: RemoteReply) => void }>()
  return {
    ask: (kind: string, body: Record<string, unknown>): Promise<RemoteReply> => {
      if (!options.online()) return Promise.resolve({ status: 409, json: { error: options.words('closed'), closed: true } })
      if (waiting.size >= ASKS_MAX) return Promise.resolve({ status: 429, json: { error: options.words('busy') } })
      return new Promise(resolve => {
        const id = randomBytes(16).toString('hex')
        const done = (reply: RemoteReply) => {
          clearTimeout(timer)
          if (waiting.delete(id)) resolve(reply)
        }
        const timer = setTimeout(() => done({ status: 504, json: { error: options.words('late') } }), options.waitMs ?? ASK_MS)
        waiting.set(id, { ask: { id, kind, body }, taken: false, done })
        options.announce()
      })
    },
    // What the app has not taken yet; each ask is handed over once, so nothing is typed twice.
    take: (): RemoteAsk[] => {
      const list = [...waiting.values()].filter(one => !one.taken)
      for (const one of list) one.taken = true
      return list.map(one => one.ask)
    },
    answer: (id: string, reply: RemoteReply): boolean => {
      const one = waiting.get(id)
      if (!one?.taken) return false
      one.done(reply)
      return true
    },
    stop: () => {
      for (const one of [...waiting.values()]) one.done({ status: 409, json: { error: options.words('closed'), closed: true } })
    },
  }
}

// How long after the person allowed typing the phone may register its check.
const REGISTER_MS = 10 * 60_000
const CHALLENGE_MS = 2 * 60_000
// Typing stays open this long after the last use, and never longer than UNLOCK_MAX after a check.
export const UNLOCK_IDLE = 5 * 60_000
export const UNLOCK_MAX = 30 * 60_000
const FLAG_PRESENT = 0x01
const FLAG_VERIFIED = 0x04

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && timingSafeEqual(a, b)
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest()

export type UnlockStatus = { allowed: boolean; registered: boolean; until: number }

export function createUnlock(options: { db: DatabaseSync; now: () => number; domain: () => string }) {
  const { db, now } = options
  // `typing`: allowed on this computer for that phone, and until when it may register.
  const have = (db.prepare('pragma table_info(mobile_devices)').all() as { name: string }[]).map(c => c.name)
  for (const [name, type] of [['typing', 'integer not null default 0'], ['register_until', 'integer not null default 0'], ['credential', 'text']] as const)
    if (!have.includes(name)) db.exec(`alter table mobile_devices add column ${name} ${type}`)

  const challenges = new Map<number, { value: string; until: number }>()
  const open = new Map<number, { until: number; end: number }>()
  const rowOf = (device: number) =>
    db.prepare('select typing, register_until, credential from mobile_devices where id = ?').get(device) as { typing: number; register_until: number; credential: string | null } | undefined
  const credentialOf = (device: number) => {
    const row = rowOf(device)
    return row?.typing === 1 && row.credential ? (JSON.parse(row.credential) as { id: string; key: string; count: number }) : null
  }

  const until = (device: number): number => {
    const one = open.get(device)
    return one && now() < Math.min(one.until, one.end) && credentialOf(device) ? Math.min(one.until, one.end) : 0
  }

  // What the browser signed: that it is for this page, for the question just asked, and by a
  // person the phone recognized (not only somebody who touched it).
  const checked = (device: number, type: string, clientData: Uint8Array, authData: Uint8Array): boolean => {
    const asked = challenges.get(device)
    challenges.delete(device)
    const domain = options.domain()
    if (!asked || now() > asked.until || !domain || authData.length < 37) return false
    let client: { type?: unknown; challenge?: unknown; origin?: unknown }
    try {
      client = JSON.parse(Buffer.from(clientData).toString('utf8')) as typeof client
    } catch {
      return false
    }
    const flags = authData[32]!
    return (
      client.type === type &&
      client.challenge === asked.value &&
      client.origin === `https://${domain.toLowerCase()}` &&
      same(authData.subarray(0, 32), sha256(domain.toLowerCase())) &&
      (flags & FLAG_PRESENT) !== 0 &&
      (flags & FLAG_VERIFIED) !== 0
    )
  }
  const countOf = (authData: Uint8Array) => Buffer.from(authData).readUInt32BE(33)
  const opened = (device: number) => {
    const at = now()
    open.set(device, { until: at + UNLOCK_IDLE, end: at + UNLOCK_MAX })
  }

  const status = (device: number): UnlockStatus => {
    const row = rowOf(device)
    return { allowed: row?.typing === 1 && (Boolean(row.credential) || now() < row.register_until), registered: credentialOf(device) !== null, until: until(device) }
  }

  return {
    status,
    // Said on the computer: this phone may type (it registers its check within ten minutes), or
    // no longer. Allowing again starts over, for a phone whose check was lost.
    allow: (device: number, on: boolean): boolean => {
      open.delete(device)
      challenges.delete(device)
      return db.prepare('update mobile_devices set typing = ?, register_until = ?, credential = null where id = ?').run(on ? 1 : 0, on ? now() + REGISTER_MS : 0, device).changes > 0
    },
    allowed: (device: number) => status(device).allowed,
    // Whether this phone may type now; a use keeps it open.
    use: (device: number): boolean => {
      if (until(device) === 0) return false
      open.get(device)!.until = now() + UNLOCK_IDLE
      return true
    },
    lock: (device: number) => void open.delete(device),
    forget: (device: number) => {
      open.delete(device)
      challenges.delete(device)
    },
    challenge: (device: number) => {
      const value = toB64(randomBytes(32))
      challenges.set(device, { value, until: now() + CHALLENGE_MS })
      return { ...status(device), challenge: value, domain: options.domain().toLowerCase(), credential: credentialOf(device)?.id ?? '' }
    },
    // The phone's own check, registered once, while the computer says so.
    register: (device: number, body: Record<string, unknown>): boolean => {
      const row = rowOf(device)
      if (row?.typing !== 1 || row.credential || now() >= row.register_until) return false
      try {
        const authData = fromB64(String(body.authData))
        if (!checked(device, 'webauthn.create', fromB64(String(body.clientData)), authData)) return false
        // Refuses anything that is no public key of a kind the page asked for.
        const key = createPublicKey({ key: Buffer.from(fromB64(String(body.key))), format: 'der', type: 'spki' })
        const kind = key.asymmetricKeyType
        if (!(kind === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') && !(kind === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048)) return false
        const id = String(body.id)
        if (!/^[A-Za-z0-9_-]{1,1400}$/.test(id)) return false
        db.prepare('update mobile_devices set credential = ?, register_until = 0 where id = ?').run(JSON.stringify({ id, key: String(body.key), count: countOf(authData) }), device)
      } catch {
        return false
      }
      opened(device)
      return true
    },
    unlock: (device: number, body: Record<string, unknown>): boolean => {
      const kept = credentialOf(device)
      if (!kept || body.id !== kept.id) return false
      try {
        const [clientData, authData] = [fromB64(String(body.clientData)), fromB64(String(body.authData))]
        if (!checked(device, 'webauthn.get', clientData, authData)) return false
        const key = createPublicKey({ key: Buffer.from(fromB64(kept.key)), format: 'der', type: 'spki' })
        if (!verify('sha256', Buffer.concat([authData, sha256(clientData)]), key, fromB64(String(body.signature)))) return false
        // A counter that went back is a copy of the key; keys synced between devices stay at 0.
        const count = countOf(authData)
        if ((count > 0 || kept.count > 0) && count <= kept.count) return false
        db.prepare('update mobile_devices set credential = ? where id = ?').run(JSON.stringify({ ...kept, count }), device)
      } catch {
        return false
      }
      opened(device)
      return true
    },
  }
}
