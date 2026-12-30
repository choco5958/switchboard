// The phone page (bridge/mobile.ts serves it). The QR code the app shows opens this page
// with "#pair=<id>.<key>"; the page keeps that pair in this browser and drops it from the
// address. A phone whose home screen app keeps its own storage (iPhone) types the code the
// app shows instead. Every request and answer is sealed with the key (aead.js), so the
// network sees neither. "/events" only says that something changed; the page then reads
// the view again.

import { fromB64, fromUtf8, open, seal, toB64, utf8 } from './aead.js'
import { createRemote } from './remote.js'

const STORE = 'switchboard-phone'
const app = document.getElementById('app')

let words = {}
// How a line joins what it says; Chinese and Japanese have a comma of their own.
const COMMA = { ja: '、', 'zh-CN': '，' }
let pairing = null
let offset = 0
let view = null
let tab = 'answer'
let state = 'loading' // loading | unpaired | revoked | weak | offline | ready
let noticeTimer = 0
let armed = null
let armTimer = 0
let target = ''
let renderLater = false
// Notifications (sw.js, bridge/push.ts): only over HTTPS, the Tailscale address.
let worker = null
let pushOn = false
let waitingCount = null
const picks = new Map()
const memos = new Map()
const denyNotes = new Map()
// The fields for words of one's own that were opened, by the data-key of their text box.
const openFields = new Set()
const drafts = new Map()

// Until the words arrive (the computer may be out of reach), the few the first screens need: the
// English of src/shared/i18n/en.ts word for word (bridge/mobile.test.ts holds them to it).
const FALLBACK = {
  notPaired: "This phone is not connected yet. In the Switchboard app on the computer, open Settings > Phone access, show a QR code and scan it with this phone's camera.",
  homeNeedsHttps: 'A home screen app on iPhone connects only at the "Anywhere" address. On the same Wi-Fi, open the QR link in Safari and use it there.',
  revoked: 'This phone was disconnected. To connect again, show a new QR code in the app.',
  offline: 'Cannot reach the computer. Check that it is on and that the phone is on the same Wi-Fi (or Tailscale). If the computer-name address does not open, show the QR code again for the IP address.',
  pairAgain: 'This phone was connected at another address, or before an update, so it cannot be used at this one. Show a new "Anywhere" QR code in the app and scan it.',
  pairAgainMore: 'A phone connected through a Wi-Fi address or a Tailscale IP cannot allow permissions or write to sessions.',
  more: 'More',
  less: 'Less',
  deny: 'Deny',
  terminal: 'Answer in the terminal',
  linkOn: 'Connected to the computer',
  linkOff: 'Cannot reach the computer',
  linkWait: 'Checking the connection',
}
const TABS = ['answer', 'sessions']
const say = (key, vars = {}) => String(words[`mobile.page.${key}`] ?? FALLBACK[key] ?? '').replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''))

// Over the Tailscale HTTPS address the page cannot have been swapped on the way, and only then may
// it allow a permission ask, write to a session or add a memo (bridge/mobile.ts). A Tailscale IP
// address is plain HTTP: with the phone's Tailscale off, the network it is on can answer for it.
const strong = () => isSecureContext && location.protocol === 'https:'
// The phone must also have been paired through that address: a key that went out in a link to
// a plain HTTP address may have been read on the way, so the bridge refuses it all three (pairedStrong).
const mayStrong = () => strong() && view?.pairedStrong !== false
// Why not, as a block: "pair again" carries its longer why behind a small toggle, open or
// closed for every place at once and kept across redraws. `where` keeps each toggle's focus key apart.
let whyOpen = false
function strongWhyBlock(className, where) {
  if (!strong()) return el('p', { className }, say('needStrong'))
  return el(
    'div',
    { className: 'why' },
    el('p', { className }, say('pairAgain')),
    el(
      'button',
      {
        type: 'button',
        className: 'more',
        'aria-expanded': String(whyOpen),
        'data-key': `why:${where}`,
        onclick: () => {
          whyOpen = !whyOpen
          render()
        },
      },
      say(whyOpen ? 'less' : 'more'),
    ),
    whyOpen ? el('p', { className: 'small' }, say('pairAgainMore')) : null,
  )
}
// The longest memo or message: the bridge refuses a request much larger (bridge/mobile.ts API_MAX).
const TEXT_MAX = 4000

// el('div', { className, onclick, ... }, ...children): strings become text, never markup.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value)
    else if (name in node) node[name] = value
    else node.setAttribute(name, String(value))
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child))
  return node
}

// The pair in the address is tried before it replaces the one kept: a link someone else made
// cannot unpair this phone.
function readPairing() {
  let kept = null
  try {
    kept = JSON.parse(localStorage.getItem(STORE) ?? 'null')
  } catch {
    kept = null
  }
  const fragment = new URLSearchParams(location.hash.slice(1)).get('pair')
  if (fragment) history.replaceState(null, '', location.pathname)
  const [id, key] = (fragment ?? '').split('.')
  return { kept, candidate: fragment && key ? { id: Number(id), key } : null }
}

function keep(pair) {
  pairing = pair
  try {
    localStorage.setItem(STORE, JSON.stringify(pair))
  } catch {
    // A browser without storage keeps the pair for this visit only.
  }
}

// Forgets the pair kept in this browser only when it is the one the computer refused.
function forget() {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? 'null')
    if (kept && pairing && kept.id === pairing.id && kept.key === pairing.key) localStorage.removeItem(STORE)
  } catch {
    // Nothing kept.
  }
  pairing = null
}

async function api(method, path, body, retried = false) {
  const key = fromB64(pairing.key)
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const n = toB64(nonce)
  const plain = utf8(JSON.stringify({ t: Date.now() + offset, method, path, body }))
  const c = toB64(seal(key, nonce, plain, utf8(`sb1:req:${pairing.id}`)))
  const res = await fetch('api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ d: pairing.id, n, c }) })
  if (res.status === 401) {
    const error = new Error('revoked')
    error.revoked = true
    throw error
  }
  if (res.status === 409 && !retried) {
    // The phone's clock is off: take the computer's and try once more.
    offset = (await res.json()).now - Date.now()
    return api(method, path, body, true)
  }
  if (res.status === 429) throw Object.assign(new Error('busy'), { busy: true })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const sealed = await res.json()
  const opened = open(key, fromB64(sealed.n), fromB64(sealed.c), utf8(`sb1:res:${pairing.id}:${n}`))
  if (!opened) throw new Error('bad reply')
  return JSON.parse(fromUtf8(opened))
}

// The notices stay outside the part that is drawn anew, so a screen reader reads each one once:
// a trouble at once (alert), the rest when it is free (status).
const said = el('div', { className: 'notice', role: 'status' })
const alarm = el('div', { className: 'notice bad', role: 'alert' })
document.body.append(said, alarm)

function flash(text, bad = false) {
  ;(bad ? alarm : said).textContent = text
  ;(bad ? said : alarm).textContent = ''
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    said.textContent = ''
    alarm.textContent = ''
  }, 2600)
  render()
}

// What went wrong, in words a person can act on.
function trouble(error) {
  if (error.revoked) return lost()
  if (error.busy) return flash(say('tooMany'), true)
  // fetch rejects with a TypeError when the computer cannot be reached.
  if (error instanceof TypeError) return flash(say('offline'), true)
  flash(say('failed', { error: error.message }), true)
}

// Requests on their way, by the data-key of the button that sent them: that button waits, so a
// second tap does not send the same answer or message twice.
const sending = new Set()

// key: the sending button's data-key. sent: what to do once the bridge took the request, such as
// forgetting the choice and text typed for it. Until then they stay: a refusal or a lost
// connection leaves them on the page to send again.
async function act(method, path, body, done, { key, sent } = {}) {
  if (key) {
    if (sending.has(key)) return
    sending.add(key)
    render()
  }
  let result
  try {
    result = await api(method, path, body)
  } catch (error) {
    sending.delete(key)
    return trouble(error)
  }
  sending.delete(key)
  if (result.json?.strong) return flash(say(result.json.pairAgain ? 'pairAgain' : 'needStrong'), true)
  if (result.json?.hidden) return flash(say('hiddenChars'), true)
  if (result.status >= 400) return flash(say('failed', { error: result.json?.error ?? result.status }), true)
  sent?.()
  if (done) flash(done)
  await refresh()
}

function lost() {
  forget()
  state = 'revoked'
  render()
}

let refreshing = null
// A change that comes while a refresh runs gets one more after it: that one may have read too early.
let again = false
async function refresh() {
  if (!pairing) return
  if (refreshing) {
    again = true
    return refreshing
  }
  refreshing = (async () => {
    if (!words.lang) await loadWords()
    try {
      const result = await api('GET', '/mobile/view')
      // Paired over plain HTTP and opened through the HTTPS address: the bridge does not hear it here.
      if (result.json?.strong) {
        view = null
        state = 'weak'
      } else if (result.status < 400) {
        view = result.json
        state = 'ready'
        // Something new while the page is open: a buzz (where phones allow it) and the count in the title.
        const count = waiting().length
        if (waitingCount !== null && count > waitingCount) navigator.vibrate?.(200)
        waitingCount = count
        document.title = count > 0 ? `(${count}) Switchboard` : 'Switchboard'
      }
    } catch (error) {
      if (error.revoked) return lost()
      state = 'offline'
    } finally {
      refreshing = null
    }
    render(true)
    if (again) {
      again = false
      void refresh()
    }
  })()
  return refreshing
}

async function loadWords() {
  try {
    words = await (await fetch('strings')).json()
    document.documentElement.lang = words.lang ?? 'en'
  } catch {
    // Tried again with the next refresh.
  }
}

// --- drawing ---

const typing = () => ['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName ?? '')

// `soft`: a redraw nobody asked for (new data). It would take the text box from under the
// person's fingers, so it waits until they leave it. A tap redraws at once.
// The page is drawn anew each time: the control the person was on (its data-key) gets the focus
// back, with the caret where it was. One that went (an answered question) leaves it on the tab.
function render(soft = false) {
  if (soft && typing() && state === 'ready') {
    renderLater = true
    return
  }
  renderLater = false
  // A page over the tabs (remote.js) changes itself; nothing here draws it anew.
  const over = state === 'ready' || state === 'offline' ? remote.current() : null
  if (over) {
    if (!app.contains(over)) app.replaceChildren(over)
    return
  }
  const was = document.activeElement
  const inside = app.contains(was)
  const key = inside ? was.dataset.key : undefined
  const caret = inside && typeof was.selectionStart === 'number' ? [was.selectionStart, was.selectionEnd] : null
  app.replaceChildren(...draw())
  if (!inside) return
  const back = (key && app.querySelector(`[data-key="${CSS.escape(key)}"]`)) || app.querySelector('[role="tab"][aria-selected="true"]')
  back?.focus({ preventScroll: true })
  if (caret && back?.setSelectionRange) back.setSelectionRange(caret[0], caret[1])
}

const remote = createRemote({ el, say, api, flash, trouble, render, refresh })

// The tabs as a screen reader and a keyboard expect them: the arrows, Home and End move between them.
function tabKeys(event) {
  const at = TABS.indexOf(tab)
  const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  pickTab(TABS[(next + TABS.length) % TABS.length])
  app.querySelector(`[data-key="tab:${tab}"]`)?.focus()
}

function draw() {
  if (state === 'unpaired' || state === 'revoked' || state === 'weak') {
    return [
      el(
        'div',
        { className: 'welcome' },
        el('img', { src: 'icon.png', alt: '' }),
        el('h1', {}, 'Switchboard'),
        state === 'weak' ? strongWhyBlock('', 'welcome') : el('p', {}, say(state === 'revoked' ? 'revoked' : 'notPaired')),
        strong() ? drawCode() : standalone() ? el('p', { className: 'small' }, say('homeNeedsHttps')) : null,
      ),
    ]
  }
  // Counts once the view is in; until then a dash, not a zero that reads as "nothing waits".
  const counts = view ? { answer: waiting().length, sessions: view.sessions.filter(s => s.live).length } : { answer: '-', sessions: '-' }
  // The dot says in words too what its colour says.
  const link = say(state === 'ready' ? 'linkOn' : state === 'offline' ? 'linkOff' : 'linkWait')
  const top = el(
    'header',
    { className: 'top' },
    el(
      'div',
      { className: 'brand' },
      el('img', { src: 'icon.png', alt: '' }),
      el('h1', {}, 'Switchboard'),
      el('span', { className: `dot ${state === 'ready' ? 'on' : state === 'offline' ? 'off' : ''}`, role: 'img', 'aria-label': link, title: link }),
    ),
    el(
      'div',
      { className: 'tabs', role: 'tablist', onkeydown: tabKeys },
      TABS.map(name =>
        el(
          'button',
          {
            className: tab === name ? 'on' : '',
            id: `tab-${name}`,
            role: 'tab',
            'aria-selected': String(tab === name),
            'aria-controls': 'panel',
            tabIndex: tab === name ? 0 : -1,
            'data-key': `tab:${name}`,
            onclick: () => pickTab(name),
          },
          say(name),
          // The number that lights is of what waits; how many sessions there are stays quiet.
          el('span', { className: `count ${name === 'answer' && counts.answer > 0 ? 'lit' : ''}` }, String(counts[name])),
        ),
      ),
    ),
  )
  const parts = [top]
  if (state === 'offline') parts.push(el('div', { className: 'banner', role: 'status' }, say('offline')))
  const main = el('main', { id: 'panel', role: 'tabpanel', 'aria-labelledby': `tab-${tab}` })
  if (view) {
    main.append(...(tab === 'answer' ? [askNotify(), limits(), ...drawAnswer()] : drawSessions()).filter(Boolean))
    main.append(
      el(
        'footer',
        {},
        pushOn ? el('button', { type: 'button', className: 'more', 'data-key': 'notify', onclick: () => void notifyOff() }, say('notifyOff')) : null,
        pushOn ? el('br') : null,
        say('refreshed', { time: new Date(view.now).toLocaleTimeString(view.lang, { hour: '2-digit', minute: '2-digit' }) }),
        homeHint() ? el('br') : null,
        homeHint() ? (install ? el('button', { type: 'button', className: 'more', 'data-key': 'install', onclick: () => void installApp() }, say('install')) : say(ios() ? 'homeHintIos' : 'homeHint')) : null,
      ),
    )
  }
  parts.push(main)
  return parts
}

const empty = key => [el('div', { className: 'empty' }, say(key))]

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
// An iPhone home screen app keeps storage of its own and pairs with a code, which only HTTPS hands out.
const homeHint = () => !standalone() && (strong() || !ios())

// Where the browser can put the page on the home screen itself (Chrome, Edge, Samsung), it says
// so once, and a button does it; elsewhere the hint says how.
let install = null
addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  install = event
  render(true)
})
addEventListener('appinstalled', () => {
  install = null
  flash(say('installed'))
})
async function installApp() {
  const asked = install
  install = null
  await asked.prompt()
  render()
}

// The code the app shows next to the QR code, for a home screen app that cannot open the QR link itself.
let codeDraft = ''
function drawCode() {
  return el(
    'div',
    { className: 'code' },
    el('label', { className: 'small', htmlFor: 'code' }, say('codeHint')),
    el('input', { className: 'code-input', id: 'code', 'data-key': 'code', placeholder: 'ABCD-EFGH', value: codeDraft, autocapitalize: 'characters', autocomplete: 'off', oninput: e => (codeDraft = e.target.value) }),
    el(
      'button',
      {
        className: 'btn primary',
        'data-key': 'connect',
        onclick: async () => {
          try {
            const res = await fetch('claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: codeDraft }) })
            if (!res.ok) return flash(say(res.status === 429 ? 'tooMany' : 'codeWrong'), true)
            keep(await res.json())
            codeDraft = ''
            location.reload()
          } catch (error) {
            trouble(error)
          }
        },
      },
      say('connect'),
    ),
  )
}
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

// Notifications are what brings the person back here, so turning them on comes first while they
// are off, or why they cannot be.
function askNotify() {
  if (pushOn) return null
  if (worker && 'PushManager' in window) {
    return el(
      'div',
      { className: 'notify' },
      el('p', {}, say('notifyLead')),
      el('button', { className: 'btn', 'data-key': 'notify', onclick: () => void notifyOn() }, say('notifyOn')),
    )
  }
  if (isSecureContext && apple() && !standalone()) return el('p', { className: 'notify' }, say('notifyIos'))
  if (!isSecureContext) return el('p', { className: 'notify' }, say('notifyHttps'))
  return null
}

async function notifyOn() {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return flash(say('notifyDenied'), true)
    const key = (await api('GET', '/push-key')).json.key
    const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(key) })
    const result = await api('POST', '/push', { subscription: subscription.toJSON() })
    if (result.status >= 400) return flash(say('failed', { error: result.json?.error ?? result.status }), true)
    pushOn = true
    flash(say('notifyOnDone'))
  } catch (error) {
    trouble(error)
  }
}

async function notifyOff() {
  try {
    await (await worker.pushManager.getSubscription())?.unsubscribe()
    await api('POST', '/push', { subscription: null })
    pushOn = false
    flash(say('notifyOffDone'))
  } catch (error) {
    trouble(error)
  }
}

// What this phone cannot do at this address, said once above the cards that miss it.
const limits = () => (mayStrong() || view.questions.length + view.approvals.length === 0 ? null : el('div', { className: 'limits' }, strongWhyBlock('small', 'answer')))

// What waits for an answer now, the longest waiting first; a question put off is not in the count.
const waiting = () => [...view.questions.filter(q => !q.held), ...view.approvals].sort((a, b) => a.createdAt - b.createdAt)

// Which session it comes from, by the name the app calls it.
const where = item => el('p', { className: 'from' }, el('b', {}, item.name), item.name === item.project ? null : el('span', {}, item.project))

function drawAnswer() {
  const held = view.questions.filter(q => q.held)
  return [
    ...waiting().map(one => ('options' in one ? drawQuestion(one) : drawApproval(one))),
    ...(waiting().length === 0 ? empty('noAnswer') : []),
    held.length > 0 ? el('h2', {}, say('held')) : null,
    ...held.map(drawQuestion),
  ]
}

// A box for words of one's own: a small button until it is wanted, so the answers stay in sight.
function drawField(key, label, add, value, onText, open = false) {
  if (!open && !value && !openFields.has(key)) {
    const show = () => {
      openFields.add(key)
      render()
      app.querySelector(`[data-key="${key}"]`)?.focus()
    }
    return el('button', { type: 'button', className: 'more', 'data-key': `add:${key}`, onclick: show }, say(add))
  }
  return [
    el('label', { className: 'field', htmlFor: key }, say(label)),
    el('textarea', { id: key, 'data-key': key, value, maxLength: TEXT_MAX, oninput: e => onText(e.target.value), onblur: () => renderLater && setTimeout(render) }),
  ]
}

function drawQuestion(q) {
  const picked = picks.get(q.id) ?? ''
  const memo = memos.get(q.id) ?? ''
  return el(
    'section',
    { className: 'card' },
    where(q),
    el('p', { className: 'title' }, q.question),
    q.body ? el('p', { className: 'body' }, q.body) : null,
    q.reason ? el('p', { className: 'small' }, say('reason', { reason: q.reason })) : null,
    q.options.length > 0
      ? el(
          'div',
          { className: 'options' },
          q.options.map(o =>
            el(
              'button',
              {
                className: `option ${o.key === q.recommend ? 'rec' : ''} ${o.key === picked ? 'picked' : ''}`,
                'aria-pressed': String(o.key === picked),
                'data-key': `option:${q.id}:${o.key}`,
                onclick: () => (picks.set(q.id, o.key === picked ? '' : o.key), render()),
              },
              el('span', { className: 'key' }, o.key),
              el('span', { className: 'grow' }, o.label),
              o.key === q.recommend ? el('span', { className: 'rec-tag' }, say('recommend')) : null,
            ),
          ),
        )
      : null,
    // A memo goes into the session's prompt, as a message would: the same address only.
    mayStrong() ? drawField(`memo:${q.id}`, 'memo', 'addMemo', memo, text => memos.set(q.id, text), q.options.length === 0) : null,
    el(
      'div',
      { className: 'actions' },
      el(
        'button',
        {
          className: 'btn primary',
          'data-key': `send:${q.id}`,
          disabled: sending.has(`send:${q.id}`),
          onclick: () => {
            const choice = picks.get(q.id) ?? ''
            const text = mayStrong() ? (memos.get(q.id) ?? '').trim() : ''
            if (!choice && !text) return flash(say('needChoice'), true)
            const sent = () => (picks.delete(q.id), memos.delete(q.id))
            void act('POST', `/questions/${q.id}/answer`, { choice, memo: text }, say('answered'), { key: `send:${q.id}`, sent })
          },
        },
        say('send'),
      ),
      q.held ? null : el('button', { className: 'btn', 'data-key': `hold:${q.id}`, onclick: () => void act('POST', `/questions/${q.id}/hold`, {}) }, say('hold')),
    ),
  )
}

function drawApproval(a) {
  // Allowing runs the command: the first tap only arms the button for five seconds. A command
  // with characters that hide or reorder text (shown by the bridge as [U+...]) is allowed
  // in the app or the terminal only.
  const allow = a.hidden || !mayStrong()
    ? null
    : el(
        'button',
        {
          className: `btn ${armed === a.id ? 'armed' : 'allow'}`,
          'data-key': `allow:${a.id}`,
          onclick: () => {
            if (armed !== a.id) {
              armed = a.id
              clearTimeout(armTimer)
              armTimer = setTimeout(() => ((armed = null), render(true)), 5000)
              return render()
            }
            armed = null
            void act('POST', `/approvals/${a.id}/answer`, { decision: 'allow' })
          },
        },
        armed === a.id ? say('allowAgain') : say('allow'),
      )
  return el(
    'section',
    { className: 'card' },
    where(a),
    el('p', { className: 'title' }, a.ask),
    el('pre', {}, a.summary),
    a.hidden ? el('p', { className: 'small warn' }, say('hiddenChars')) : null,
    a.reason ? el('p', { className: 'small' }, say('reason', { reason: a.reason })) : null,
    a.cwd ? el('p', { className: 'small' }, a.cwd) : null,
    // A reason goes to the session with the deny, as a memo does: the same address only.
    mayStrong()
      ? drawField(`denyNote:${a.id}`, 'denyNote', 'addDenyNote', denyNotes.get(a.id) ?? '', text => denyNotes.set(a.id, text))
      : null,
    el(
      'div',
      { className: 'actions' },
      allow,
      el(
        'button',
        {
          className: 'btn deny',
          'data-key': `deny:${a.id}`,
          disabled: sending.has(`deny:${a.id}`),
          onclick: () => {
            const note = mayStrong() ? (denyNotes.get(a.id) ?? '').trim() : ''
            const sent = () => denyNotes.delete(a.id)
            void act('POST', `/approvals/${a.id}/answer`, note ? { decision: 'deny', note } : { decision: 'deny' }, undefined, { key: `deny:${a.id}`, sent })
          },
        },
        say('deny'),
      ),
    ),
    el('div', {}, el('button', { type: 'button', className: 'more', 'data-key': `terminal:${a.id}`, onclick: () => void act('POST', `/approvals/${a.id}/answer`, { decision: 'terminal' }) }, say('terminal'))),
  )
}

// The sessions, what needs the person first. The order is made when the tab opens and kept while it
// is read, so a row does not move from under the finger; one that is new comes on top.
const ORDER = ['ask', 'stopped', 'done', 'working', 'idle', 'ended']
let order = []
function inOrder() {
  if (order.length === 0) order = [...view.sessions].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map(s => s.id)
  order = [...view.sessions.filter(s => !order.includes(s.id)).map(s => s.id), ...order]
  return order.map(id => view.sessions.find(s => s.id === id)).filter(Boolean)
}

function pickTab(name) {
  if (name !== tab) order = []
  tab = name
  render()
}

// An answer as it reads best on a phone: its code in boxes of its own, the rest as plain lines.
const readable = text =>
  text.split(/^```[^\n]*$/m).map((part, i) => (part.trim() === '' ? null : i % 2 === 1 ? el('pre', {}, part.replace(/^\n|\n$/g, '')) : el('p', { className: 'body' }, part.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+ /gm, '').trim())))

function drawSessions() {
  const tools = mayStrong()
    ? el(
        'div',
        { className: 'actions tools' },
        el('button', { type: 'button', className: 'btn primary', 'data-key': 'new', onclick: () => void remote.newSession() }, say('newSession')),
        el('button', { type: 'button', className: 'btn', 'data-key': 'terminals', onclick: () => void remote.terminals() }, say('terminals')),
      )
    : null
  if (view.sessions.length === 0) return [tools, ...empty('noSessions')]
  const rows = inOrder().map(s => {
    const open = target === s.id
    // The first line of what it said stands for the answer until the row is opened.
    const first = s.said.split('\n').find(l => l.trim())?.replace(/[*#`]/g, '').trim().replace(/[.。]$/, '')
    // How it is and where, then in a line of its own (often a whole sentence) why, or what it does.
    const line = [s.word, s.name === s.project ? '' : s.project].filter(Boolean)
    const about = open ? '' : s.note || (s.state === 'done' ? first : '')
    const row = el(
      'button',
      { className: 'row', 'aria-expanded': String(open), 'aria-controls': open ? `open-${s.id}` : undefined, 'data-key': `session:${s.id}`, onclick: () => ((target = open ? '' : s.id), render()) },
      el('span', { className: 'dot', 'data-state': s.state, 'aria-hidden': 'true' }),
      el(
        'span',
        { className: 'grow' },
        el('span', { className: 'name' }, s.name),
        line.length > 0 ? el('span', { className: `under ${s.state}` }, line.join(COMMA[words.lang] ?? ', ')) : null,
        about ? el('span', { className: 'under' }, about) : null,
      ),
    )
    if (!open) return [row]
    const card = waiting().some(one => one.sessionId === s.id)
    return [
      row,
      el(
        'div',
        { className: 'composer', id: `open-${s.id}` },
        s.note ? el('p', { className: 'small' }, s.note) : null,
        s.said ? el('div', { className: 'said' }, readable(s.said)) : null,
        card ? el('button', { className: 'btn primary', 'data-key': `go:${s.id}`, onclick: () => (pickTab('answer'), scrollTo(0, 0)) }, say('goAnswer')) : drawComposer(s),
        mayStrong()
          ? el(
              'div',
              { className: 'links' },
              s.terminal ? el('button', { type: 'button', className: 'more', 'data-key': `term:${s.id}`, onclick: () => void remote.terminal({ sessionId: s.id }, s.name) }, say('seeTerminal')) : null,
              el('button', { type: 'button', className: 'more', 'data-key': `changes:${s.id}`, onclick: () => void remote.changes(s.id, s.name) }, say('changes')),
              s.terminal && s.state === 'working' ? el('button', { type: 'button', className: 'more', 'data-key': `stop:${s.id}`, onclick: () => void remote.stop(s.id) }, say('stop')) : null,
            )
          : null,
      ),
    ]
  })
  return [tools, el('section', { className: 'card list' }, rows.flat())]
}

function drawComposer(s) {
  if (!mayStrong()) return strongWhyBlock('small', `session:${s.id}`)
  return el(
    'div',
    {},
    el('label', { className: 'field', htmlFor: `message-${s.id}` }, say(s.live ? 'message' : 'messageLater')),
    el('textarea', { id: `message-${s.id}`, 'data-key': `message:${s.id}`, value: drafts.get(s.id) ?? '', maxLength: TEXT_MAX, oninput: e => drafts.set(s.id, e.target.value), onblur: () => renderLater && setTimeout(render) }),
    el(
      'div',
      { className: 'actions' },
      el(
        'button',
        {
          className: 'btn primary',
          'data-key': `post:${s.id}`,
          disabled: sending.has(`post:${s.id}`),
          onclick: () => {
            const text = (drafts.get(s.id) ?? '').trim()
            if (!text) return
            void act('POST', '/outbox', { sessionId: s.id, text }, say('messageSent'), { key: `post:${s.id}`, sent: () => drafts.delete(s.id) })
          },
        },
        say('send'),
      ),
    ),
  )
}

// --- start ---

// A new QR code opened over this page only changes the fragment: start again with its pair.
addEventListener('hashchange', () => {
  if (location.hash.includes('pair=')) return location.reload()
  openFrom(new URLSearchParams(location.hash.slice(1)))
})

// A tapped notification names the tab to show, and of a session that is done which one (tag 's<id>').
function openFrom(link) {
  const name = link.get('tab')
  if (!TABS.includes(name)) return
  if (name === 'sessions' && link.get('tag')?.startsWith('s')) target = link.get('tag').slice(1)
  history.replaceState(null, '', location.pathname)
  remote.leave()
  pickTab(name)
}

// The live stream's link carries a sealed time, used once: each (re)connection makes a new one.
function eventsLink() {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const c = toB64(seal(fromB64(pairing.key), nonce, utf8(JSON.stringify({ t: Date.now() + offset })), utf8(`sb1:ev:${pairing.id}`)))
  return `events?d=${encodeURIComponent(pairing.id)}&n=${toB64(nonce)}&c=${c}`
}

function listen() {
  if (!pairing || state === 'weak') return
  const events = new EventSource(eventsLink())
  let soon = 0
  events.addEventListener('changed', () => {
    clearTimeout(soon)
    soon = setTimeout(() => void refresh(), 250)
  })
  events.addEventListener('error', () => {
    if (state === 'ready') void refresh()
    // The browser gives up on a link the bridge refused: open a new one in a moment.
    if (events.readyState === EventSource.CLOSED) setTimeout(listen, 3000)
  })
}

async function tryPair(pair) {
  pairing = pair
  state = 'loading'
  await refresh()
  return state === 'ready'
}

async function start() {
  await loadWords()
  const { kept, candidate } = readPairing()
  openFrom(new URLSearchParams(location.hash.slice(1)))
  if (candidate && ((await tryPair(candidate)) || (!kept && state === 'offline'))) keep(candidate)
  else if (kept) await tryPair(kept)
  if (!pairing) {
    if (state !== 'revoked') state = 'unpaired'
    return render()
  }
  if (isSecureContext && 'serviceWorker' in navigator) {
    try {
      worker = await navigator.serviceWorker.register('sw.js')
      pushOn = Boolean(await worker.pushManager?.getSubscription())
      navigator.serviceWorker.addEventListener('message', event => openFrom(new URLSearchParams(event.data ?? {})))
    } catch {
      worker = null
    }
  }
  render()
  listen()
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refresh())
  setInterval(() => document.visibilityState === 'visible' && void refresh(), 20_000)
}

void start()
