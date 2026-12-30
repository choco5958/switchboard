import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { toB64 } from './mobile/aead.js'
import { createAsks, createUnlock, UNLOCK_IDLE, UNLOCK_MAX } from './remote.ts'

const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest()

// A phone's own check, as a browser answers for it.
function authenticator(domain = 'mac.tail1.ts.net') {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const id = toB64(Buffer.from('credential'))
  let count = 0
  const parts = (type: string, challenge: string, over: { origin?: string; flags?: number; count?: number; rp?: string } = {}) => {
    const clientData = Buffer.from(JSON.stringify({ type, challenge, origin: over.origin ?? `https://${domain}` }))
    const tail = Buffer.alloc(5)
    tail[0] = over.flags ?? 0x05
    tail.writeUInt32BE(over.count ?? ++count, 1)
    return { clientData, authData: Buffer.concat([sha(over.rp ?? domain), tail]) }
  }
  return {
    id,
    register: (challenge: string, over = {}, key: KeyObject = publicKey) => {
      const { clientData, authData } = parts('webauthn.create', challenge, over)
      return { id, key: toB64(key.export({ format: 'der', type: 'spki' })), clientData: toB64(clientData), authData: toB64(authData) }
    },
    check: (challenge: string, over = {}, type = 'webauthn.get') => {
      const { clientData, authData } = parts(type, challenge, over)
      return { id, clientData: toB64(clientData), authData: toB64(authData), signature: toB64(sign('sha256', Buffer.concat([authData, sha(clientData)]), privateKey)) }
    },
  }
}

function desk() {
  const db = new DatabaseSync(':memory:')
  db.exec("create table mobile_devices (id integer primary key, name text); insert into mobile_devices values (1, 'a'), (2, 'b')")
  const clock = { at: 1_000_000 }
  const unlock = createUnlock({ db, now: () => clock.at, domain: () => 'Mac.tail1.ts.net' })
  return { unlock, clock, ask: (device = 1) => unlock.challenge(device).challenge }
}

test('typing opens only for a phone the computer allowed, after its own check, and closes again', () => {
  const { unlock, clock, ask } = desk()
  const phone = authenticator()
  // Not allowed on the computer: no registration, whatever the phone says.
  assert.equal(unlock.register(1, phone.register(ask())), false)
  assert.equal(unlock.use(1), false)
  assert.equal(unlock.allow(1, true), true)
  assert.deepEqual(unlock.status(1), { allowed: true, registered: false, until: 0 })
  assert.equal(unlock.register(1, phone.register(ask())), true)
  assert.equal(unlock.use(1), true)
  assert.equal(unlock.use(2), false, 'another phone stays closed')
  // Each use keeps it open; five minutes without one closes it.
  clock.at += UNLOCK_IDLE - 1
  assert.equal(unlock.use(1), true)
  clock.at += UNLOCK_IDLE + 1
  assert.equal(unlock.use(1), false)
  assert.equal(unlock.unlock(1, phone.check(ask())), true)
  assert.equal(unlock.use(1), true)
  // However busy, not past the longest stretch.
  for (let at = 0; at <= UNLOCK_MAX; at += 60_000) {
    clock.at += 60_000
    unlock.use(1)
  }
  assert.equal(unlock.use(1), false)
  assert.equal(unlock.unlock(1, phone.check(ask())), true)
  unlock.lock(1)
  assert.equal(unlock.use(1), false)
  assert.equal(unlock.unlock(1, phone.check(ask())), true)
  unlock.allow(1, false)
  assert.equal(unlock.use(1), false)
  assert.equal(unlock.unlock(1, phone.check(ask())), false)
})

test('a check for another page, another question, without the person, or signed by another key is refused', () => {
  const { unlock, clock, ask } = desk()
  const phone = authenticator()
  unlock.allow(1, true)
  for (const over of [{ origin: 'https://evil.example' }, { rp: 'evil.example' }, { flags: 0x01 }, { flags: 0x04 }]) assert.equal(unlock.register(1, phone.register(ask(), over)), false, JSON.stringify(over))
  // Too weak or of another kind.
  assert.equal(unlock.register(1, phone.register(ask(), {}, generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey)), false)
  assert.equal(unlock.register(1, phone.register(ask(), {}, generateKeyPairSync('ed25519').publicKey)), false)
  assert.equal(unlock.register(1, phone.register(ask())), true)
  // The first registration stays: a second one needs the computer again.
  assert.equal(unlock.register(1, authenticator().register(ask())), false)
  unlock.lock(1)
  const refused = (body: Record<string, unknown>, why: string) => {
    assert.equal(unlock.unlock(1, body), false, why)
    assert.equal(unlock.use(1), false, why)
  }
  refused(authenticator().check(ask()), 'another key')
  for (const over of [{ origin: 'https://evil.example' }, { rp: 'evil.example' }, { flags: 0x01 }]) refused(phone.check(ask(), over), JSON.stringify(over))
  refused(phone.check(ask(), {}, 'webauthn.create'), 'made for something else')
  const old = ask()
  ask()
  refused(phone.check(old), 'an older question')
  const late = ask()
  clock.at += 3 * 60_000
  refused(phone.check(late), 'too late')
  const once = phone.check(ask())
  assert.equal(unlock.unlock(1, once), true)
  unlock.lock(1)
  refused(once, 'sent again')
  refused(phone.check(ask(), { count: 1 }), 'a counter that went back')
  refused({}, 'nothing')
})

test('the time to register runs out', () => {
  const { unlock, clock, ask } = desk()
  unlock.allow(1, true)
  clock.at += 11 * 60_000
  assert.equal(unlock.status(1).allowed, false)
  assert.equal(unlock.register(1, authenticator().register(ask())), false)
})

test('an ask is handed to the app once and answered once', async () => {
  let online = true
  let told = 0
  const asks = createAsks({ online: () => online, announce: () => void told++, words: why => why, waitMs: 40 })
  const first = asks.ask('type', { text: 'ls' })
  assert.equal(told, 1)
  const [taken] = asks.take()
  assert.deepEqual([taken!.kind, taken!.body], ['type', { text: 'ls' }])
  assert.deepEqual(asks.take(), [])
  assert.equal(asks.answer(taken!.id, { status: 200, json: { ok: true } }), true)
  assert.deepEqual(await first, { status: 200, json: { ok: true } })
  assert.equal(asks.answer(taken!.id, { status: 200, json: {} }), false)
  // Nobody took it: told so, and an app that comes later does not type it after all.
  assert.equal((await asks.ask('type', { text: 'rm' })).status, 504)
  assert.deepEqual(asks.take(), [])
  online = false
  assert.equal((await asks.ask('screen', {})).status, 409)
})
