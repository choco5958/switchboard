// The phone page's service worker: it shows the notifications the bridge sends (bridge/push.ts)
// and opens the page at what one is about when it is tapped. Browsers run it only over HTTPS,
// which the page has when it is opened at the Tailscale HTTPS address.
//
// It also keeps the page's own files, so the app on the home screen opens and says that the
// computer is out of reach instead of showing the browser's error. The computer's copy always
// comes first: the kept one is only for when it does not answer.

const KEPT = 'page-1'
const FILES = ['./', 'app.js', 'remote.js', 'aead.js', 'style.css', 'icon.png', 'icon-192.png', 'manifest.webmanifest', 'strings']
const WAIT_MS = 4000

self.addEventListener('install', event => {
  self.skipWaiting()
  event.waitUntil(caches.open(KEPT).then(kept => kept.addAll(FILES)).catch(() => undefined))
})

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== KEPT) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})

const ours = new Set(FILES.map(file => new URL(file, self.registration.scope).href))
self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET' || !ours.has(request.url.split(/[?#]/)[0])) return
  event.respondWith(
    (async () => {
      const kept = await caches.open(KEPT)
      try {
        const answer = await fetch(request, { signal: AbortSignal.timeout(WAIT_MS) })
        // A proxy's error page in between is not the page.
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
        event.waitUntil(kept.put(request, answer.clone()).catch(() => undefined))
        return answer
      } catch (error) {
        const copy = await kept.match(request, { ignoreSearch: true })
        if (copy) return copy
        throw error
      }
    })(),
  )
})

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    // A message without JSON still says that something waits.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Switchboard', {
      body: data.body || '',
      tag: data.tag || 'switchboard',
      icon: 'icon.png',
      badge: 'icon.png',
      data: { tab: data.tab || '', tag: data.tag || '' },
    }),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const { tab = '', tag = '' } = event.notification.data ?? {}
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (open[0]) {
        open[0].postMessage({ tab, tag })
        return open[0].focus()
      }
      return self.clients.openWindow(tab ? `./#${new URLSearchParams({ tab, tag })}` : './')
    })(),
  )
})
