// Working from the phone (bridge/remote.ts): a new session, a terminal's screen and typing into
// it, a session's changed code. Each is a page of its own over the tabs. A page keeps its own
// nodes and changes them in place: a terminal is read again twice a second, and what the person
// is typing or has scrolled to must stay where it is.

import { fromB64, toB64 } from './aead.js'

const KEYS = [
  ['esc', 'Esc'], ['tab', 'Tab'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['enter', 'Enter'], ['ctrlC', 'Ctrl+C'],
]
const SCREEN_GAP_MS = 400
const RETRY_MS = 3000
const WRAP = 'switchboard-wrap'

// `ctx`: what app.js lends: el, say, api, flash, trouble, close (back to the tabs), refresh.
export function createRemote(ctx) {
  const { el, say, api, flash, trouble } = ctx
  let page = null

  // The bridge's answer, or null once the person has been told what is wrong.
  async function ask(name, body = {}, quiet = false) {
    try {
      const result = await api('POST', name.startsWith('/') ? name : `/mobile/remote/${name}`, body)
      if (result.status < 400) return result.json
      if (!quiet) flash(result.json?.strong ? say(result.json.pairAgain ? 'pairAgain' : 'needStrong') : result.json?.locked ? say('locked') : say('failed', { error: result.json?.error ?? result.status }), true)
      return quiet ? { error: String(result.json?.error ?? result.status) } : null
    } catch (error) {
      if (quiet && !error.revoked) return { error: say('offline') }
      trouble(error)
      return null
    }
  }

  function show(title, ...body) {
    const heading = el('h1', { tabIndex: -1 }, title)
    const node = el(
      'div',
      { className: 'page' },
      el('header', { className: 'top page-top' }, el('button', { type: 'button', className: 'back', 'aria-label': say('back'), onclick: () => history.back() }, '‹'), heading),
      ...body,
    )
    // The phone's own back gesture leaves the page, not the app. One page over another replaces it.
    if (page) history.replaceState({ page: true }, '')
    else history.pushState({ page: true }, '')
    page?.stop?.()
    page = { node, heading, stop: null }
    ctx.render()
    scrollTo(0, 0)
    heading.focus({ preventScroll: true })
    return page
  }
  addEventListener('popstate', () => {
    if (!page) return
    page.stop?.()
    page = null
    ctx.render()
  })

  // --- a new session ---

  let draft = { cwd: '', agent: '', text: '' }
  async function newSession() {
    const box = el('main', {}, el('p', { className: 'small' }, say('loading')))
    const mine = show(say('newSession'), box)
    const offer = await ask('offer', {}, true)
    if (page !== mine) return
    if (offer.error) return box.replaceChildren(el('p', { className: 'small' }, offer.error))
    if (offer.folders.length === 0) return box.replaceChildren(el('div', { className: 'empty' }, say('noFolders')))
    if (!offer.folders.some(f => f.cwd === draft.cwd)) draft.cwd = offer.folders[0].cwd
    if (!offer.agents.some(a => a.id === draft.agent)) draft.agent = offer.agents[0].id
    const pick = (id, label, list, value, onchange) => [
      el('label', { className: 'field', htmlFor: id }, say(label)),
      el('select', { id, onchange: e => onchange(e.target.value) }, list.map(([key, name]) => el('option', { value: key, selected: key === value }, name))),
    ]
    const start = el('button', { type: 'button', className: 'btn primary' }, say('start'))
    start.onclick = async () => {
      start.disabled = true
      const started = await ask('start', { ...draft, text: draft.text.trim() })
      start.disabled = false
      if (!started) return
      draft = { ...draft, text: '' }
      flash(say('started'))
      void terminal({ id: started.id }, started.title)
    }
    box.replaceChildren(
      el('label', { className: 'field', htmlFor: 'new-text' }, say('newText')),
      el('textarea', { id: 'new-text', value: draft.text, maxLength: 4000, oninput: e => (draft.text = e.target.value) }),
      ...pick('new-folder', 'folder', offer.folders.map(f => [f.cwd, f.name]), draft.cwd, v => (draft.cwd = v)),
      ...pick('new-agent', 'agent', offer.agents.map(a => [a.id, a.label]), draft.agent, v => (draft.agent = v)),
      el('div', { className: 'actions' }, start),
    )
  }

  // --- terminals ---

  async function terminals() {
    const box = el('main', {}, el('p', { className: 'small' }, say('loading')))
    const mine = show(say('terminals'), box)
    const found = await ask('terminals', {}, true)
    if (page !== mine) return
    if (found.error) return box.replaceChildren(el('p', { className: 'small' }, found.error))
    if (found.terminals.length === 0) return box.replaceChildren(el('div', { className: 'empty' }, say('noTerminals')))
    box.replaceChildren(
      el(
        'section',
        { className: 'card list' },
        found.terminals.map(one =>
          el(
            'button',
            { type: 'button', className: 'row', onclick: () => void terminal({ id: one.id }, one.title) },
            el('span', { className: 'grow' }, el('span', { className: 'name' }, one.title), el('span', { className: 'under' }, one.alive ? one.project : `${one.project}, ${say('ended')}`)),
          ),
        ),
      ),
    )
  }

  async function terminal(which, title) {
    const lines = el('pre', { className: 'screen', tabIndex: 0, 'aria-label': title })
    const note = el('p', { className: 'small', role: 'status' }, say('loading'))
    let wrap = false
    try {
      wrap = localStorage.getItem(WRAP) === '1'
    } catch {
      // Lines stay as wide as the terminal's.
    }
    const wrapping = el('button', { type: 'button', className: 'more', 'aria-pressed': String(wrap) }, say('wrap'))
    const setWrap = () => {
      lines.classList.toggle('wrap', wrap)
      wrapping.setAttribute('aria-pressed', String(wrap))
    }
    wrapping.onclick = () => {
      wrap = !wrap
      try {
        localStorage.setItem(WRAP, wrap ? '1' : '0')
      } catch {
        // For this visit only.
      }
      setWrap()
    }
    setWrap()
    const typing = el('div', { className: 'typing' })
    const mine = show(title, el('main', { className: 'terminal' }, el('div', { className: 'screen-bar' }, note, wrapping), lines, typing))
    let on = true
    let seq = -1
    let id = which.id
    mine.stop = () => (on = false)
    drawTyping(typing, () => id, () => on)

    let first = true
    while (on) {
      if (document.visibilityState === 'hidden') {
        await new Promise(resolve => setTimeout(resolve, RETRY_MS))
        continue
      }
      const got = await ask('screen', id ? { id, seq } : { ...which, seq }, true)
      if (!on) return
      if (got.error) {
        note.textContent = got.error
        await new Promise(resolve => setTimeout(resolve, RETRY_MS))
        continue
      }
      id = got.id
      note.textContent = got.alive ? got.project : say('ended')
      if (got.seq !== seq) {
        seq = got.seq
        // Whoever reads further up stays there; at the end, the end is followed.
        const atEnd = first || lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40
        const kept = got.lines.slice()
        while (kept.length > got.cursor.y + 1 && kept.at(-1) === '') kept.pop()
        drawLines(lines, kept, got.alive ? got.cursor : null)
        if (atEnd) lines.scrollTop = lines.scrollHeight
        first = false
      }
      await new Promise(resolve => setTimeout(resolve, got.alive ? SCREEN_GAP_MS : RETRY_MS))
    }
  }

  function drawLines(box, lines, cursor) {
    const line = cursor && lines[cursor.y]
    if (line === undefined || line === null) return box.replaceChildren(lines.join('\n'))
    const before = lines.slice(0, cursor.y).concat(line.slice(0, cursor.x).padEnd(cursor.x)).join('\n')
    const after = [line.slice(cursor.x + 1), ...lines.slice(cursor.y + 1)].join('\n')
    box.replaceChildren(before, el('span', { className: 'cursor' }, line[cursor.x] ?? ' '), after)
  }

  // --- typing, after the phone's face or fingerprint check ---

  const bytes = buffer => toB64(new Uint8Array(buffer))

  async function check() {
    const asked = await ask('/unlock', { step: 'ask' })
    if (!asked) return null
    const challenge = fromB64(asked.challenge)
    try {
      if (!asked.registered) {
        const made = await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { id: asked.domain, name: 'Switchboard' },
            user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Switchboard', displayName: 'Switchboard' },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
            attestation: 'none',
            timeout: 90_000,
          },
        })
        const { response } = made
        return await ask('/unlock', { step: 'register', id: bytes(made.rawId), key: bytes(response.getPublicKey()), clientData: bytes(response.clientDataJSON), authData: bytes(response.getAuthenticatorData()) })
      }
      const got = await navigator.credentials.get({
        publicKey: { challenge, rpId: asked.domain, allowCredentials: [{ type: 'public-key', id: fromB64(asked.credential) }], userVerification: 'required', timeout: 90_000 },
      })
      return await ask('/unlock', { step: 'check', id: bytes(got.rawId), clientData: bytes(got.response.clientDataJSON), authData: bytes(got.response.authenticatorData), signature: bytes(got.response.signature) })
    } catch {
      // Cancelled, timed out, or a phone without a screen lock.
      flash(say('checkFailed'), true)
      return null
    }
  }

  function drawTyping(box, id, on) {
    let words = ''
    const locked = status => {
      const button = el('button', { type: 'button', className: 'btn' }, say(status.registered ? 'unlock' : 'register'))
      button.onclick = async () => {
        button.disabled = true
        const now = await check()
        button.disabled = false
        if (now?.until && on()) open()
      }
      const words = !status.allowed ? 'typingOff' : typeof PublicKeyCredential === 'undefined' ? 'noCheck' : status.registered ? 'typingLocked' : 'typingFirst'
      box.replaceChildren(el('p', { className: 'small' }, say(words)), ...(status.allowed && typeof PublicKeyCredential !== 'undefined' ? [button] : []))
    }
    const look = async () => {
      const status = await ask('/unlock', { step: 'ask' }, true)
      if (!on() || status.error) return
      if (status.until) open()
      else locked(status)
    }
    // One after another: what is typed arrives in the order it was typed.
    let queue = Promise.resolve(true)
    const send = body => (queue = queue.then(async () => {
      if (!id()) return false
      try {
        const result = await api('POST', '/mobile/remote/type', { id: id(), ...body })
        if (result.status < 400) return true
        if (result.json?.locked) await look()
        flash(result.json?.locked ? say('locked') : say('failed', { error: result.json?.error ?? result.status }), true)
      } catch (error) {
        trouble(error)
      }
      return false
    }))
    const open = () => {
      const input = el('textarea', { id: 'type', rows: 1, value: words, maxLength: 4000, autocapitalize: 'off', autocomplete: 'off', 'aria-label': say('typeHere'), placeholder: say('typeHere'), oninput: e => (words = e.target.value) })
      input.spellcheck = false
      const button = el('button', { type: 'button', className: 'btn primary' }, say('send'))
      button.onclick = async () => {
        const text = words
        button.disabled = true
        const sent = await send(text ? { text, enter: true } : { key: 'enter' })
        button.disabled = false
        // Only what was sent goes; words typed meanwhile stay.
        if (sent && words === text) input.value = words = ''
      }
      box.replaceChildren(
        el('div', { className: 'keys' }, KEYS.map(([key, label]) => el('button', { type: 'button', className: 'key', onclick: () => void send({ key }) }, label))),
        el('div', { className: 'type-row' }, input, button),
        el('button', { type: 'button', className: 'more', onclick: async () => ((await ask('/unlock', { step: 'lock' })) ? look() : null) }, say('lock')),
      )
    }
    void look()
  }

  // --- a session's changed code ---

  async function changes(sessionId, title) {
    const box = el('main', {}, el('p', { className: 'small' }, say('loading')))
    const mine = show(say('changes'), box)
    const found = await ask('changes', { sessionId }, true)
    if (page !== mine) return
    if (found.error) return box.replaceChildren(el('p', { className: 'small' }, found.error))
    if (found.files.length === 0) return box.replaceChildren(el('div', { className: 'empty' }, say('noChanges')))
    box.replaceChildren(
      el('p', { className: 'from' }, el('b', {}, title)),
      ...found.files.map(file => {
        const fold = el(
          'details',
          { className: 'card file' },
          el('summary', {}, el('span', { className: 'path' }, file.path), file.binary ? null : el('span', { className: 'lines' }, el('span', { className: 'plus' }, `+${file.added}`), ' ', el('span', { className: 'minus' }, `-${file.removed}`))),
        )
        fold.addEventListener('toggle', async () => {
          if (!fold.open || fold.dataset.read) return
          fold.dataset.read = '1'
          const got = file.binary ? { patch: '' } : await ask('changes', { sessionId, path: file.path, from: file.from ?? '', base: found.base, now: found.now }, true)
          // A failed read is tried again at the next opening.
          if (got.error) delete fold.dataset.read
          fold.querySelector('pre')?.remove()
          fold.append(drawPatch(got.error ?? got.patch, Boolean(got.error)))
          if (got.cut) fold.append(el('p', { className: 'small' }, say('patchCut')))
        })
        return fold
      }),
    )
  }

  function drawPatch(patch, plain) {
    if (plain || !patch) return el('pre', {}, patch || say('noPreview'))
    // From the first hunk: the lines above it name the file, which is already there.
    const at = patch.search(/^@@/m)
    const rows = (at < 0 ? patch : patch.slice(at)).trimEnd().split('\n').map(line => el('span', { className: line.startsWith('+') ? 'plus' : line.startsWith('-') ? 'minus' : line.startsWith('@@') ? 'hunk' : '' }, `${line}\n`))
    return el('pre', { className: 'patch' }, rows)
  }

  return {
    current: () => page?.node ?? null,
    // A tapped notification shows a tab: the page over it goes.
    leave: () => {
      page?.stop?.()
      page = null
    },
    newSession,
    terminals,
    terminal,
    changes,
    stop: async sessionId => {
      if (await ask('stop', { sessionId })) flash(say('stopSent'))
      void ctx.refresh()
    },
  }
}
