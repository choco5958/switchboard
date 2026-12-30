// One WebSocket to a messenger (discord.ts, slack.ts), as the two calls they need. The computer
// calls out: nothing listens here. `closed` comes once, also when this side closes it: a
// connection that died silently would never answer the closing handshake.

export type Sock = { send: (value: unknown) => void; close: (code?: number) => void }
export type Connect = (url: string, on: { message: (value: any) => void; closed: (code: number) => void }) => Sock

export const connectSocket: Connect = (url, on) => {
  const socket = new WebSocket(url)
  let over = false
  const end = (code: number) => {
    if (over) return
    over = true
    on.closed(code)
  }
  socket.addEventListener('message', event => {
    if (over || typeof event.data !== 'string') return
    let value: unknown
    try {
      value = JSON.parse(event.data)
    } catch {
      return
    }
    on.message(value)
  })
  socket.addEventListener('close', event => end(event.code))
  socket.addEventListener('error', () => end(1006))
  return {
    send: value => {
      if (!over && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value))
    },
    close: (code = 1000) => {
      try {
        socket.close(code)
      } catch {
        // Never opened: there is nothing to close.
      }
      end(code)
    },
  }
}

// A call to a messenger's web API, given up when nothing answers. Told to slow down (429), it
// waits as long as it was told, once, when that is short.
export const STALL_MS = 15_000
const SLOW_MS = 10_000
export async function askApi(fetcher: typeof fetch, url: string, init: RequestInit, stallMs = STALL_MS): Promise<{ status: number; json: any }> {
  for (let again = false; ; again = true) {
    const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(stallMs) })
    const wait = Number(res.headers.get('retry-after')) * 1000
    if (res.status === 429 && !again && wait >= 0 && wait <= SLOW_MS) {
      await res.arrayBuffer().catch(() => undefined)
      await new Promise(resolve => setTimeout(resolve, wait))
      continue
    }
    const text = await res.text()
    let json: any = {}
    try {
      json = text ? JSON.parse(text) : {}
    } catch {
      // A page of a proxy's, say: the status tells.
    }
    return { status: res.status, json }
  }
}

// A code as a person types or pastes it, alone in a message.
export const looksLikeCode = (text: string): boolean => /^[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}$/.test(text.trim())
