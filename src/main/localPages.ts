import { get, type IncomingMessage } from 'node:http'
import type { LocalPage } from '../shared/types'

// The pages running on this computer now, for the browser's first screen: what answers with HTML on
// the ports dev servers use by default, and on those of the person's own dev servers. Ports are
// named one by one, so no database or other local service is spoken to.
const USUAL = [
  3000, 3001, 3002, 3003, 3333, // Next.js, Rails, Express, and the next free one
  4000, 4173, 4200, 4321, // Phoenix, Vite preview, Angular, Astro
  5000, 5173, 5174, 5175, 5500, // Flask, Vite, Live Server
  6006, // Storybook
  8000, 8001, 8080, 8081, 8888, // Django, Python, webpack, Jupyter
  1313, 1420, 9000, 19006, // Hugo, Tauri, Gatsby, Expo
]
const WAIT_MS = 800
const HEAD_BYTES = 64 * 1024

function titleOf(html: string): string {
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }
  return raw
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => named[name]!)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

function look(port: number): Promise<LocalPage | null> {
  return new Promise(resolve => {
    let done = false
    const end = (page: LocalPage | null) => {
      if (done) return
      done = true
      resolve(page)
    }
    const url = `http://localhost:${port}/`
    const read = (res: IncomingMessage) => {
      const status = res.statusCode ?? 0
      const html = /^text\/html/i.test(res.headers['content-type'] ?? '')
      // A page, or a way to one (a sign-in, a language), but not another kind of server's error.
      if (status >= 500 || (status >= 400 && status !== 404) || !(html || (status >= 300 && status < 400))) {
        res.destroy()
        return end(null)
      }
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (part: string) => {
        text += part
        if (text.length > HEAD_BYTES || /<\/title>/i.test(text)) {
          end({ url, title: titleOf(text) })
          res.destroy()
        }
      })
      res.on('end', () => end({ url, title: titleOf(text) }))
      res.on('error', () => end({ url, title: titleOf(text) }))
    }
    const request = get({ host: 'localhost', port, path: '/', timeout: WAIT_MS, headers: { accept: 'text/html' } }, read)
    request.on('timeout', () => {
      request.destroy()
      end(null)
    })
    request.on('error', () => end(null))
    // A server that takes the connection and then says nothing.
    setTimeout(() => {
      request.destroy()
      end(null)
    }, WAIT_MS * 2).unref()
  })
}

export async function localPages(more: unknown = [], usual = USUAL): Promise<LocalPage[]> {
  const own = (Array.isArray(more) ? more : []).filter((p): p is number => Number.isInteger(p) && p > 0 && p < 65_536).slice(0, 30)
  const found = await Promise.all([...new Set([...own, ...usual])].map(look))
  return found.filter((page): page is LocalPage => page !== null)
}
