// Which addresses the app opens, and where: for a link a CLI opens through BROWSER
// (src/main/openUrl.ts, whose script embeds the source of both functions, so each stands alone)
// and for one pressed in a terminal (src/renderer/src/termLinks.ts).

// Only a web address opens: open and xdg-open would take another scheme to whatever app owns it
// (or a file), and a word that starts with '-' as an option of their own. The address the
// browser gets is the one URL wrote out again, which always starts with its scheme.
// A server that takes connections on every address of this computer says so as 0.0.0.0 or [::]
// ("Listening on http://0.0.0.0:8000"). That is where it listens and no place to go: WebKit, so
// the in-app browser and Safari, refuses it, and Windows cannot connect to it. It opens as
// localhost, which reaches the server over IPv4 and IPv6 alike.
export function webAddress(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.hostname === '0.0.0.0' || url.hostname === '[::]') url.hostname = 'localhost'
    return url.href
  } catch {
    return null
  }
}

// The same change for an address that otherwise stays as it was written (the in-app browser's
// field, a dev server's entry).
export function ownHost(address: string): string {
  return address.replace(/^(https?:\/\/)(?:0\.0\.0\.0|\[::\])(?=[:/?#]|$)/i, '$1localhost')
}

// An address on this computer, which opens in the in-app browser.
export function isLocalAddress(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
  const parts = host.split('.').map(Number)
  return parts.length === 4 && parts[0] === 127 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
}
