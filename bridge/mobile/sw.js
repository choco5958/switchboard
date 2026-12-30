// The phone page's service worker: it shows the notifications the bridge sends (bridge/push.ts)
// and opens the page at what one is about when it is tapped. Browsers run it only over HTTPS,
// which the page has when it is opened at the Tailscale HTTPS address.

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
