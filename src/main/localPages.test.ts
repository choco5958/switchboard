import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { localPages } from './localPages'

const open: Server[] = []
const serve = async (answer: RequestListener): Promise<number> => {
  const server = createServer(answer)
  open.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}
afterEach(() => {
  for (const server of open.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
})

test('finds what answers with a page, by its title, and nothing else', async () => {
  const page = await serve((_req, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end('<html><head><title>\n Shop &amp; more </title></head>'))
  const untitled = await serve((_req, res) => res.setHeader('content-type', 'text/html').end('<p>hello'))
  const api = await serve((_req, res) => res.setHeader('content-type', 'application/json').end('{}'))
  const refused = await serve((_req, res) => res.writeHead(401, { 'content-type': 'text/html' }).end('<title>no</title>'))
  const moved = await serve((_req, res) => res.writeHead(302, { location: '/login' }).end())
  const found = await localPages([page, untitled, api, refused, moved], [])
  expect(found).toEqual([
    { url: `http://localhost:${page}/`, title: 'Shop & more' },
    { url: `http://localhost:${untitled}/`, title: '' },
    { url: `http://localhost:${moved}/`, title: '' },
  ])
})

test('a server that never answers does not hold the rest up, and odd ports are left out', async () => {
  const silent = await serve(() => undefined)
  const page = await serve((_req, res) => res.setHeader('content-type', 'text/html').end('<title>Up</title>'))
  const began = Date.now()
  const found = await localPages([silent, page, 0, -1, 70_000, '3000', null], [])
  expect(found.map(p => p.title)).toEqual(['Up'])
  expect(Date.now() - began).toBeLessThan(5_000)
  expect(await localPages('3000', [])).toEqual([])
})
