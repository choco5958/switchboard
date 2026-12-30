import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { checkCommands, createUntilPass, gist, promptFor, runCommand, type Ran } from './untilPass'

const dir = mkdtempSync(join(tmpdir(), 'until-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// A bridge with one session, and a command whose runs end as listed.
function world(runs: Ran[], state: 'idle' | 'working' = 'idle') {
  const shown: unknown[] = []
  const sent: string[] = []
  const ran: string[] = []
  const until = createUntilPass({
    call: async (method, path, body) => {
      const b = (body ?? {}) as { loop?: { state: string; tries: number; why?: string } | null; text?: string }
      if (path === '/sessions/loop') shown.push(b.loop ? [b.loop.state, b.loop.tries, ...(b.loop.why ? [b.loop.why] : [])] : null)
      if (path === '/outbox') sent.push(b.text!)
      return { ok: true, status: 200, proven: true, json: { sessions: [{ id: 's1', cwd: dir }], activity: { s1: { state } } } }
    },
    run: (command, cwd) => {
      ran.push(`${cwd === dir}:${command}`)
      return { done: Promise.resolve(runs.shift() ?? { code: 0, out: '' }), stop: () => undefined }
    },
  })
  const settle = () => new Promise(resolve => setTimeout(resolve, 5))
  return { until, shown, sent, ran, settle }
}

describe('until it passes', () => {
  test('a failing run goes to the session, and a pass ends it', async () => {
    const w = world([{ code: 1, out: '2 failed' }, { code: 0, out: 'ok' }])
    expect(await w.until.start('s1', ' pnpm test ', 5)).toEqual({ ok: true })
    await w.settle()
    expect(w.ran).toEqual(['true:pnpm test'])
    expect(w.sent).toHaveLength(1)
    expect(w.sent[0]).toContain('2 failed')
    await w.until.check('s1')
    expect(w.shown).toEqual([['working', 0], ['checking', 0], ['working', 1], ['checking', 1], ['passed', 1]])
    // Over: the session's next turns are its own again.
    await w.until.check('s1')
    expect(w.ran).toHaveLength(2)
  })

  test('a session at work is checked once it is done', async () => {
    const w = world([{ code: 1, out: 'x' }], 'working')
    await w.until.start('s1', 'pnpm test', 5)
    await w.settle()
    expect(w.ran).toEqual([])
    await w.until.check('s1')
    expect(w.ran).toHaveLength(1)
  })

  test('it gives up after so many tries, or when a try changed nothing', async () => {
    const many = world([{ code: 1, out: 'a failed' }, { code: 1, out: 'b failed' }, { code: 1, out: 'c failed' }])
    await many.until.start('s1', 'pnpm test', 2)
    await many.settle()
    await many.until.check('s1')
    await many.until.check('s1')
    expect(many.shown.at(-1)).toEqual(['gaveUp', 2, 'max'])
    expect(many.sent).toHaveLength(2)
    const same = world([{ code: 1, out: 'a failed in 12ms' }, { code: 1, out: 'a failed in 9ms' }])
    await same.until.start('s1', 'pnpm test', 5)
    await same.settle()
    await same.until.check('s1')
    expect(same.shown.at(-1)).toEqual(['gaveUp', 1, 'same'])
  })

  test('the person stops it, also while the command runs', async () => {
    let end: (ran: Ran) => void = () => undefined
    let stopped = 0
    const sent: string[] = []
    const until = createUntilPass({
      call: async (_method, path) => {
        if (path === '/outbox') sent.push('x')
        return { ok: true, status: 200, proven: true, json: { sessions: [{ id: 's1', cwd: dir }], activity: {} } }
      },
      run: () => ({ done: new Promise(resolve => (end = resolve)), stop: () => stopped++ }),
    })
    await until.start('s1', 'pnpm test', 5)
    await until.stop('s1')
    end({ code: 1, out: 'late' })
    await new Promise(resolve => setTimeout(resolve, 5))
    expect([stopped, sent]).toEqual([1, []])
  })

  test('only for a session a proven bridge lists, and with a command', async () => {
    const until = createUntilPass({ call: async () => ({ ok: true, status: 200, proven: false, json: { sessions: [{ id: 's1', cwd: dir }] } }) })
    expect((await until.start('s1', 'pnpm test', 5)).ok).toBe(false)
    const w = world([])
    expect((await w.until.start('s1', '  ', 5)).ok).toBe(false)
    expect((await w.until.start('nobody', 'pnpm test', 5)).ok).toBe(false)
  })
})

test('what the session is told holds the end of the output, in a fence it cannot close', () => {
  const text = promptFor('pnpm test', { code: 1, out: `\u001b[31m${'x\n'.repeat(5000)}\`\`\`\nlast line\u001b[0m\n` })
  expect(text).not.toContain('\u001b')
  expect(text.length).toBeLessThan(6500)
  expect(text.trimEnd().endsWith('last line\n````')).toBe(true)
  expect(gist('Done in 1.2s\n 3 failed')).toBe(gist('Done in 9.9s\n4 failed'))
})

test('a command runs in the folder, with its exit code; one that hangs is ended', async () => {
  if (process.platform === 'win32') return
  const ok = await runCommand('pwd; exit 3', dir).done
  expect([ok.code, ok.out.trim().endsWith(dir.split('/').at(-1)!)]).toEqual([3, true])
  const late = await runCommand('sleep 30', dir, 200).done
  expect(late.code).toBe(124)
})

test('the checks a folder has are offered', () => {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest', typecheck: 'tsc', dev: 'vite' } }))
  expect(checkCommands(dir)).toEqual(['npm test', 'npm run typecheck'])
  writeFileSync(join(dir, 'pnpm-lock.yaml'), '')
  expect(checkCommands(dir)).toEqual(['pnpm test', 'pnpm typecheck'])
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }))
  writeFileSync(join(dir, 'Cargo.toml'), '')
  expect(checkCommands(dir)).toEqual(['cargo test'])
  expect(checkCommands(join(dir, 'nowhere'))).toEqual([])
})
