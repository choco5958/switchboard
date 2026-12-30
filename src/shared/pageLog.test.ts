import { expect, test } from 'vitest'
import { consoleEntry, logText, maskSecrets, netEntry, pushEntry, type PageLogEntry } from './pageLog'

test('only warnings and errors from the console are kept, with where they came from', () => {
  expect(consoleEntry(1, 1, 'hello')).toBe(null)
  expect(consoleEntry(1, 'info', 'hello')).toBe(null)
  expect(consoleEntry(1, 3, 'TypeError: x is undefined', 'http://localhost:5173/src/App.tsx', 42)).toEqual({
    at: 1, kind: 'console', level: 'error', text: 'TypeError: x is undefined (App.tsx:42)',
  })
  expect(consoleEntry(1, 'warning', 'slow')?.level).toBe('warning')
  expect(consoleEntry(1, 2, 'Electron Security Warning (Insecure Content-Security-Policy) ...')).toBe(null)
  expect(consoleEntry(1, 3, 'boom', 'http://localhost:8977/', 6)?.text).toBe('boom')
})

test('a request counts when it failed, not when it was only cancelled', () => {
  expect(netEntry(1, { method: 'GET', url: '/a', statusCode: 200 })).toBe(null)
  expect(netEntry(1, { method: 'GET', url: '/a', error: 'net::ERR_ABORTED' })).toBe(null)
  expect(netEntry(1, { method: 'POST', url: '/api', statusCode: 404 })?.level).toBe('warning')
  expect(netEntry(1, { method: 'POST', url: '/api', statusCode: 502 })?.text).toBe('POST /api 502')
  expect(netEntry(1, { method: 'GET', url: '/b', error: 'net::ERR_CONNECTION_REFUSED' })?.level).toBe('error')
})

test('credentials are masked as they come in', () => {
  expect(maskSecrets('Authorization: Bearer abc.def.ghijkl')).toBe('Authorization: Bearer ***')
  expect(maskSecrets('GET /cb?code=1&access_token=s3cr3t&x=2')).toBe('GET /cb?code=1&access_token=***&x=2')
  expect(maskSecrets('key sk-ant-api03-abcdefghijklmnop')).toBe('key sk-***')
  for (const [raw, masked] of [
    ['DB_PASSWORD=hunter22 npm start', 'DB_PASSWORD=*** npm start'],
    ['export AWS_SECRET_ACCESS_KEY=abcd1234', 'export AWS_SECRET_ACCESS_KEY=***'],
    ['{"token":"t0ps3cret","n":1}', '{"token":"***","n":1}'],
    ['X-Api-Key: zzz999', 'X-Api-Key: ***'],
    ['postgres://admin:pa55word@db:5432/app', 'postgres://admin:***@db:5432/app'],
    ['id AKIAABCDEFGHIJKLMNOP', 'id AKIA***'],
    ['github_pat_11ABCDEFG0123456789abcdef', 'github_pat-***'],
    ['glpat-abcdefghij0123456789', 'glpat-***'],
    ['jwt eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijklmn', 'jwt eyJ***'],
    ['-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----', '-----BEGIN PRIVATE KEY----- *** -----END PRIVATE KEY-----'],
  ] as const) expect(maskSecrets(raw), raw).toBe(masked)
  // Words that only start like a name stay: keyboard, monkey business.
  expect(maskSecrets('keyboard shortcuts: 12')).toBe('keyboard shortcuts: 12')
})

test('a password typed on a command line is masked, a variable or a prompt is not', () => {
  for (const [raw, masked] of [
    ['sshpass -p hunter22 ssh me@host', 'sshpass -p *** ssh me@host'],
    ["sshpass -p 'two words' ssh me@host", 'sshpass -p *** ssh me@host'],
    ['mysql -u root -phunter22 app', 'mysql -u root -p*** app'],
    ['mysqldump \\\n  -h db -phunter22 app', 'mysqldump \\\n  -h db -p*** app'],
    ['redis-cli -h cache -a hunter22 ping', 'redis-cli -h cache -a *** ping'],
    ['curl -s -u admin:hunter22 https://x.example', 'curl -s -u admin:*** https://x.example'],
    ['tool login --password hunter22', 'tool login --password ***'],
    ['tool --auth-token "abc def" run', 'tool --auth-token *** run'],
  ] as const) expect(maskSecrets(raw), raw).toBe(masked)
  for (const same of [
    'sshpass -p "$PW" ssh me@host',
    'mysql -u root -p app',
    'docker run --name mysql -p3306:3306 mysql:8',
    'curl -u "$USER:$PASS" https://x.example',
    'redis-cli -h cache ping',
    'pass --token to log in',
    'tool --password --verbose',
  ]) expect(maskSecrets(same), same).toBe(same)
})

test("a person's numbers are masked, other long numbers stay", () => {
  for (const [raw, masked] of [
    ['주민번호 900101-1234567 확인', '주민번호 *** 확인'],
    ['카드 4242 4242 4242 4242', '카드 ***'],
    ['card 4242424242424242', 'card ***'],
    ['010-1234-5678로 보낼까요?', '***-5678로 보낼까요?'],
    ['+82 10-1234-5678', '***-5678'],
    ['01012345678', '***-5678'],
  ] as const) expect(maskSecrets(raw), raw).toBe(masked)
  for (const same of ['4242 4242 4242 4243', '1798593334000', '20261230-1234567', 'id 3f01012345678a', '2026-12-30 10:15', '02-123-4567']) {
    expect(maskSecrets(same), same).toBe(same)
  }
})

test('masking stays fast on long hostile input', () => {
  for (const hostile of ['key='.repeat(50_000), `${'a'.repeat(40)}token`.repeat(5000), `${'x://'.repeat(30_000)}`, `-----BEGIN PRIVATE KEY-----${'a'.repeat(200_000)}`, 'mysql '.repeat(20_000), 'curl -u '.repeat(20_000), ' --a-b-c-password'.repeat(10_000), '4242 '.repeat(40_000), '010-'.repeat(50_000)]) {
    const started = performance.now()
    maskSecrets(hostile)
    expect(performance.now() - started).toBeLessThan(500)
  }
})

test('the list keeps the newest, and a comment carries the newest of each kind', () => {
  let list: PageLogEntry[] = []
  for (let i = 0; i < 5; i++) list = pushEntry(list, consoleEntry(i, 3, `e${i}`), 3)
  expect(list.map(e => e.text)).toEqual(['e2', 'e3', 'e4'])
  list = pushEntry(list, netEntry(10, { method: 'GET', url: '/x', statusCode: 500 }))
  const text = logText(list, 2)
  expect(text.split('\n')).toHaveLength(3)
  expect(text).toMatch(/console error: e3/)
  expect(text).not.toMatch(/e2/)
  expect(text).toMatch(/net error: GET \/x 500$/)
})
