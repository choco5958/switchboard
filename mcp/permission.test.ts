import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBridge, listen } from '../bridge/server.ts'
import { askServer, runHook } from './hook.ts'
import { ADAPTERS, PASS, copilotAnswer, crushSafe, hookSocket, opencodeAsk, sameTerminal } from './permission.ts'
import { bridgeCall, createSession, listenForHooks, type Reply } from './server.ts'

// Short: a socket path has a limit of about 104 bytes, and the hook socket sits under HOME.
const dir = mkdtempSync(process.platform === 'win32' ? join(tmpdir(), 'sbh-') : '/tmp/sbh-')
const socketPath = join(dir, 'bridge.sock')
const APP = 'a'.repeat(64)
const bridge = createBridge(join(dir, 'ide.db'), undefined, { appKey: APP })
await listen(bridge.server, socketPath)

after(() => {
  bridge.close()
  rmSync(dir, { recursive: true, force: true })
})

function app(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, method, path, headers: { 'content-type': 'application/json', 'x-switchboard-app': APP } }, res => {
      let text = ''
      res.on('data', chunk => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(text) }))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(JSON.stringify(body))
    req.end()
  })
}

const patch = (turn = 't1') => ({
  session_id: 's',
  turn_id: turn,
  cwd: '/w',
  hook_event_name: 'PermissionRequest',
  tool_name: 'apply_patch',
  tool_input: { command: '*** Begin Patch\n*** Add File: a.txt\n+hi\n*** End Patch', description: 'Add a.txt' },
})

describe('Codex adapter', () => {
  const codex = ADAPTERS.codex!

  test('a file change goes away from the terminal, with the patch as its summary', () => {
    const ask = codex.ask(patch())!
    assert.equal(ask.tool, 'apply_patch')
    assert.match(ask.summary, /Add File: a\.txt/)
    assert.equal(ask.complete, true)
    assert.equal(ask.reason, 'Add a.txt')
    assert.equal(ask.requestKey, codex.ask(patch())!.requestKey)
    assert.notEqual(ask.requestKey, codex.ask(patch('t2'))!.requestKey)
  })

  test('a command (outside the sandbox) and other events stay in the terminal', () => {
    assert.equal(codex.ask({ ...patch(), tool_name: 'Bash', tool_input: { command: 'touch x' } }), null)
    assert.equal(codex.ask({ ...patch(), hook_event_name: 'PreToolUse' }), null)
  })

  test('the reply is Codex hookSpecificOutput; no decision prints nothing', () => {
    assert.deepEqual(JSON.parse(codex.reply({ answer: 'allow', message: 'ok' })), { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } })
    assert.deepEqual(JSON.parse(codex.reply({ answer: 'deny', message: 'no' })).hookSpecificOutput.decision, { behavior: 'deny', message: 'no' })
    assert.equal(codex.reply(PASS), '')
  })
})

describe('Qwen adapter', () => {
  const qwen = ADAPTERS.qwen!
  const base = { hook_event_name: 'PermissionRequest', session_id: 's1', prompt_id: 'p1', cwd: '/w' }

  test('a command, a new file and an edit go away with what they do as the summary', () => {
    const run = qwen.ask({ ...base, tool_name: 'run_shell_command', tool_input: { command: 'npm test', description: 'Run the  tests' } })!
    assert.deepEqual([run.tool, run.summary, run.complete, run.cwd], ['run_shell_command', 'npm test\n# Run the tests', true, '/w'])
    assert.match(run.requestKey, /^p1:[0-9a-f]{24}$/)
    const write = qwen.ask({ ...base, tool_name: 'write_file', tool_input: { file_path: '/w/a.txt', content: 'hi' } })!
    assert.equal(write.summary, '/w/a.txt\nhi')
    const edit = qwen.ask({ ...base, tool_name: 'edit', tool_input: { file_path: '/w/a.txt', old_string: 'a', new_string: 'b' } })!
    assert.equal(edit.summary, '/w/a.txt\n- a\n+ b')
  })

  test('a field the summary would leave out shows the whole input; other events stay in the terminal', () => {
    const run = qwen.ask({ ...base, tool_name: 'run_shell_command', tool_input: { command: 'make', directory: '/etc' } })!
    assert.match(run.summary, /"directory": "\/etc"/)
    assert.equal(qwen.ask({ ...base, hook_event_name: 'PreToolUse', tool_name: 'edit', tool_input: {} }), null)
    assert.equal(qwen.reply({ answer: 'allow', message: '' }), JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }))
    assert.equal(qwen.reply(PASS), '')
  })
})

describe('Copilot adapter', () => {
  const copilot = ADAPTERS.copilot!
  // As Copilot 1.0.105 sent them.
  const base = { hookName: 'permissionRequest', sessionId: 's1', timestamp: 1793926529399, cwd: '/w', permissionSuggestions: [] }

  test('a command and a file change go away with what they do as the summary', () => {
    const run = copilot.ask({ ...base, toolName: 'bash', toolInput: { command: 'echo hi > a.txt && rm -rf /tmp/x' } })!
    assert.deepEqual([run.tool, run.summary, run.complete, run.cwd], ['bash', 'echo hi > a.txt && rm -rf /tmp/x', true, '/w'])
    assert.match(run.requestKey, /^s1:1793926529399:[0-9a-f]{24}$/)
    const diff = '\ndiff --git a/w/a.txt b/w/a.txt\ncreate file mode 100644\n--- a/dev/null\n+++ b/w/a.txt\n@@ -1,0 +1,1 @@\n+hi\n'
    const edit = copilot.ask({ ...base, toolName: 'edit', toolInput: { file_path: '/w/a.txt', diff } })!
    assert.equal(edit.summary, `/w/a.txt\n${diff.slice(1)}`)
    assert.equal(edit.complete, true)
  })

  test('leaving the sandbox, a field the summary leaves out and other events stay with the terminal or show whole', () => {
    const out = copilot.ask({ ...base, toolName: 'bash', toolInput: { command: 'make', requestSandboxBypass: true } })!
    assert.equal(out.complete, false)
    assert.match(out.summary, /"requestSandboxBypass": true/)
    assert.equal(copilot.ask({ ...base, hookName: 'preToolUse', toolName: 'bash', toolInput: { command: 'ls' } }), null)
    assert.equal(copilot.reply({ answer: 'allow', message: '' }), '{"behavior":"allow"}')
    assert.equal(copilot.reply({ answer: 'deny', message: 'no' }), '{"behavior":"deny","message":"no"}')
    assert.equal(copilot.reply(PASS), '')
  })
})

describe('Crush adapter', () => {
  const crush = ADAPTERS.crush!
  // As Crush 0.99 sent them (tested).
  const pre = (tool_name: string, tool_input: object, tool_use_id = 'call_1') => ({ event: 'PreToolUse', hook_event_name: 'PreToolUse', session_id: 's1', cwd: '/w', tool_name, tool_input, tool_use_id })

  test('a command and a file change go away from PreToolUse, with what they do as the summary', () => {
    const run = crush.ask(pre('bash', { command: 'npm test', description: 'Run tests', working_dir: '/w/app' }))!
    assert.deepEqual([run.tool, run.summary, run.complete, run.cwd], ['bash', 'npm test\n# in /w/app\n# Run tests', true, '/w'])
    assert.match(run.requestKey, /^s1:call_1:\d+$/)
    assert.equal(crush.ask(pre('write', { file_path: '/w/a.txt', content: 'hi' }))!.summary, '/w/a.txt\nhi')
    assert.equal(crush.ask(pre('edit', { file_path: '/w/a.txt', old_string: 'a', new_string: 'b' }))!.summary, '/w/a.txt\n- a\n+ b')
    const multi = crush.ask(pre('multiedit', { file_path: '/w/a.txt', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd', replace_all: true }] }))!
    assert.equal(multi.summary, '/w/a.txt\n- a\n+ b\n(all)\n- c\n+ d')
  })

  test('what Crush runs without asking stays, and a field the summary leaves out shows whole', () => {
    assert.equal(crush.ask(pre('bash', { command: 'git status' })), null)
    assert.equal(crush.ask(pre('view', { file_path: '/w/a.txt' })), null)
    assert.equal(crush.ask({ hook_event_name: 'TurnStart', session_id: 's1' }), null)
    assert.match(crush.ask(pre('write', { file_path: '/w/a.txt', content: 'hi', mode: 'x' }))!.summary, /"mode": "x"/)
    assert.match(crush.ask(pre('multiedit', { file_path: '/w/a.txt', edits: [{ old_string: 'a', new_string: 'b', at: 3 }] }))!.summary, /"at": 3/)
    // A model that gives every call the same id: two asks, not one answer for both.
    assert.notEqual(crush.ask(pre('write', { file_path: '/w/a.txt', content: 'hi' }))!.requestKey, '')
    assert.equal(crush.reply({ answer: 'allow', message: '' }), '{"decision":"allow"}')
    assert.equal(crush.reply({ answer: 'deny', message: 'no' }), '{"decision":"deny","reason":"no"}')
    assert.equal(crush.reply(PASS), '')
  })

  test('its list of commands it runs without asking, as Crush reads it', () => {
    for (const ok of ['ls', 'ls -la', 'git status', 'git log --oneline', 'echo hi > a.txt', 'PWD']) assert.ok(crushSafe(ok), ok)
    for (const asks of ['ls; rm -rf /', 'git status && make', 'echo $(rm x)', 'lsof', 'git push', 'rm a', 'cat a | sh']) assert.ok(!crushSafe(asks), asks)
  })

  test('its turn: one of TurnEnd, Interrupt and StopFailure ends it', () => {
    assert.deepEqual(crush.event!({ hook_event_name: 'TurnStart' }), { kind: 'turnStart' })
    assert.deepEqual(crush.event!(pre('bash', { command: 'ls' })), { kind: 'toolStart' })
    assert.deepEqual(crush.event!({ hook_event_name: 'PostToolUseFailure' }), { kind: 'toolEnd' })
    assert.deepEqual(crush.event!({ hook_event_name: 'TurnEnd', last_assistant_message: 'done' }), { kind: 'turnEnd', answer: 'done' })
    assert.deepEqual(crush.event!({ hook_event_name: 'Interrupt' }), { kind: 'turnEnd', answer: '', aborted: true })
    assert.deepEqual(crush.event!({ hook_event_name: 'StopFailure', error: 'x' }), { kind: 'turnEnd', answer: '' })
    assert.equal(crush.event!({ hook_event_name: 'PermissionRequest' }), null)
    assert.equal(crush.eventReply, undefined)
  })
})

describe('Gemini adapter', () => {
  const gemini = ADAPTERS.gemini!
  test('its turn only: no ask goes away, and the prompt takes added context', () => {
    assert.equal(gemini.ask({ hook_event_name: 'BeforeTool', tool_name: 'write_file', tool_input: {} }), null)
    assert.deepEqual(gemini.event!({ hook_event_name: 'BeforeAgent', prompt: 'hi' }), { kind: 'turnStart', prompt: 'hi' })
    assert.deepEqual(gemini.event!({ hook_event_name: 'BeforeTool' }), { kind: 'toolStart' })
    assert.deepEqual(gemini.event!({ hook_event_name: 'AfterTool' }), { kind: 'toolEnd' })
    assert.deepEqual(gemini.event!({ hook_event_name: 'AfterAgent', prompt_response: 'done' }), { kind: 'turnEnd', answer: 'done' })
    assert.equal(gemini.event!({ hook_event_name: 'SessionStart' }), null)
    assert.equal(gemini.eventReply!({ kind: 'turnStart' }, { context: 'Q1' }), JSON.stringify({ hookSpecificOutput: { hookEventName: 'BeforeAgent', additionalContext: 'Q1' } }))
    assert.equal(gemini.eventReply!({ kind: 'turnEnd', answer: '' }, {}), '')
  })
})

describe('turn events from hooks', () => {
  test('Qwen and Codex use the Claude Code names; Copilot its own, with the answer in its event log', () => {
    const qwen = ADAPTERS.qwen!
    assert.deepEqual(qwen.event!({ hook_event_name: 'UserPromptSubmit', prompt: 'x' }), { kind: 'turnStart', prompt: 'x' })
    assert.deepEqual(qwen.event!({ hook_event_name: 'PostToolUse' }), { kind: 'toolEnd' })
    assert.deepEqual(qwen.event!({ hook_event_name: 'Stop', last_assistant_message: 'done' }), { kind: 'turnEnd', answer: 'done' })
    assert.equal(qwen.event!({ hook_event_name: 'PermissionRequest' }), null)
    // A turn's start takes the context as Codex and Qwen read it; other events print nothing.
    assert.equal(qwen.eventReply!({ kind: 'turnStart' }, { context: 'Q1' }), JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'Q1' } }))
    assert.equal(qwen.eventReply!({ kind: 'turnEnd', answer: '' }, {}), '')
    const copilot = ADAPTERS.copilot!
    assert.deepEqual(copilot.event!({ hookName: 'agentStop', transcriptPath: '/c/events.jsonl', stopReason: 'end_turn' }), { kind: 'turnEnd', answer: '', transcript: '/c/events.jsonl', aborted: false })
    assert.deepEqual(copilot.event!({ hookName: 'preToolUse' }), { kind: 'toolStart' })
    assert.equal(copilot.event!({ hookName: 'sessionStart' }), null)
    assert.equal(copilot.eventReply, undefined)
    const log = [
      JSON.stringify({ type: 'assistant.message', data: { content: '작업 중' } }),
      JSON.stringify({ type: 'assistant.message', data: { content: '다 했습니다', toolRequests: [] } }),
      JSON.stringify({ type: 'assistant.message', data: { content: '' } }),
      JSON.stringify({ type: 'assistant.turn_end', data: {} }),
    ].join('\n')
    assert.equal(copilotAnswer(`partial line}\n${log}\n`), '다 했습니다')
    assert.equal(copilotAnswer(''), '')
    // A new turn whose answer is not written yet gives nothing, not the turn before's.
    assert.equal(copilotAnswer(`${log}\n${JSON.stringify({ type: 'user.message', data: { content: '다음' } })}\n`), '')
  })
})

describe('OpenCode asks', () => {
  test('a file change carries its diff; a command stays in the terminal', () => {
    // As OpenCode 2.2.5 sends a new file.
    const patch = 'Index: hello.txt\n===\n--- hello.txt\n+++ hello.txt\n@@ -0,0 +1,1 @@\n+hi\n'
    const files = [{ file: 'hello.txt', patch, status: 'added', additions: 1, deletions: 0 }]
    const edit = opencodeAsk({ id: 'per_1', sessionID: 'ses_1', action: 'edit', resources: ['hello.txt'], metadata: { files } })!
    assert.deepEqual([edit.tool, edit.summary, edit.complete, edit.requestKey], ['edit', patch, true, 'ses_1:per_1'])
    const joined = opencodeAsk({ id: 'per_4', sessionID: 'ses_1', action: 'edit', resources: ['a.txt'], metadata: { filepath: 'a.txt', diff: '-a\n+b\n' } })!
    assert.equal(joined.summary, '-a\n+b\n')
    const shell = opencodeAsk({ id: 'per_2', sessionID: 'ses_1', action: 'shell', resources: ['rm -rf build'] })!
    assert.equal(shell.complete, false)
    const fetch = opencodeAsk({ id: 'per_3', sessionID: 'ses_1', action: 'webfetch', resources: ['https://x.test'], metadata: { url: 'https://x.test' } })!
    assert.match(fetch.summary, /https:\/\/x\.test/)
    assert.equal(opencodeAsk({ action: 'edit' }), null)
  })
})

describe('the hook socket', () => {
  test('its name hides the key; only the same key matches', () => {
    const path = hookSocket('/h', 'r-secret', 'darwin')
    assert.match(path, /^\/h\/\.claude-ide\/agents\/h-[0-9a-f]{16}\.sock$/)
    assert.ok(!path.includes('secret'))
    assert.match(hookSocket('C:\\h', 'r-secret', 'win32'), /^\\\\\.\\pipe\\switchboard-hook-[0-9a-f]{16}$/)
    assert.ok(sameTerminal('r-1', 'r-1'))
    assert.ok(!sameTerminal('r-1', 'r-2'))
    assert.ok(!sameTerminal('', ''))
  })

  test('a hook with another key gets no decision, and no server prints nothing', async () => {
    const path = join(dir, 'other.sock')
    const listener = listenForHooks(path, 'r-right', async () => ({ answer: 'allow', message: '' }))
    await new Promise(resolve => listener.once('listening', resolve))
    assert.deepEqual(await askServer(path, 'r-wrong', ADAPTERS.codex!.ask(patch())!), PASS)
    assert.deepEqual(await askServer(path, 'r-right', ADAPTERS.codex!.ask(patch())!), { answer: 'allow', message: '' })
    listener.close()
    assert.deepEqual(await askServer(join(dir, 'none.sock'), 'r-right', ADAPTERS.codex!.ask(patch())!), PASS)
    assert.equal(await runHook('codex', JSON.stringify(patch()), { HOME: dir }), '')
  })
})

describe('events through the hook command', () => {
  test('each CLI event reaches the run server, also for a CLI with no reply to print', async () => {
    const terminal = 'r-events'
    const seen: string[] = []
    const listener = listenForHooks(hookSocket(dir, terminal), terminal, async () => PASS, async event => {
      seen.push(event.kind === 'turnEnd' ? `turnEnd:${event.transcript ?? event.answer}` : event.kind)
      return event.kind === 'turnStart' ? { context: 'Q1 waits' } : {}
    })
    await new Promise(resolve => listener.once('listening', resolve))
    const env = { HOME: dir, SWITCHBOARD_TERMINAL: terminal }
    // Copilot names the event on the command line only (its input has no hookName but for permissionRequest).
    assert.equal(await runHook('copilot', JSON.stringify({ sessionId: 's', prompt: 'hi' }), env, 'userPromptSubmitted'), '')
    assert.equal(await runHook('copilot', JSON.stringify({ sessionId: 's', transcriptPath: '/c/events.jsonl' }), env, 'agentStop'), '')
    // Qwen prints the context it was given for the prompt.
    const qwen = await runHook('qwen', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' }), env)
    assert.equal(JSON.parse(qwen).hookSpecificOutput.additionalContext, 'Q1 waits')
    assert.deepEqual(seen, ['turnStart', 'turnEnd:/c/events.jsonl', 'turnStart'])
    // Gemini's hooks come with its extension in every run: only one the app opened through it counts.
    assert.equal(await runHook('gemini', JSON.stringify({ hook_event_name: 'BeforeAgent', prompt: 'hi' }), env), '')
    const gemini = await runHook('gemini', JSON.stringify({ hook_event_name: 'BeforeAgent', prompt: 'hi' }), { ...env, SWITCHBOARD_EXTENSION: '1' })
    assert.equal(JSON.parse(gemini).hookSpecificOutput.additionalContext, 'Q1 waits')
    assert.deepEqual(seen, ['turnStart', 'turnEnd:/c/events.jsonl', 'turnStart', 'turnStart'])
    listener.close()
  })

  test('an ask from the hook a tool starts with (Crush) starts the tool once it is not denied', async () => {
    const terminal = 'r-crush'
    const seen: string[] = []
    let answer: 'allow' | 'deny' | 'ask' = 'allow'
    const listener = listenForHooks(hookSocket(dir, terminal), terminal, async () => ({ answer, message: 'm' }), async event => {
      seen.push(event.kind)
      return {}
    })
    await new Promise(resolve => listener.once('listening', resolve))
    const env = { HOME: dir, SWITCHBOARD_TERMINAL: terminal }
    const write = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'write', tool_input: { file_path: '/w/a', content: 'x' }, tool_use_id: 'c1' })
    assert.equal(await runHook('crush', write, env), '{"decision":"allow"}')
    answer = 'deny'
    assert.equal(await runHook('crush', write, env), '{"decision":"deny","reason":"m"}')
    answer = 'ask'
    assert.equal(await runHook('crush', write, env), '')
    // A tool it does not ask about only starts.
    assert.equal(await runHook('crush', JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'view', tool_input: {} }), env), '')
    assert.deepEqual(seen, ['toolStart', 'toolStart', 'toolStart'])
    listener.close()
  })
})

describe('the relay through the bridge', () => {
  test('away: the ask waits in the bridge, and the person allows or denies it', async () => {
    const terminal = 'r-relay'
    const session = createSession(
      { agent: 'codex', terminal, cwd: '/w', socket: socketPath, home: dir, cli: '', abilities: [] },
      { call: bridgeCall(socketPath), startBridge: async () => false, run: async () => ({ code: 1, stdout: '', stderr: '' }), log: () => undefined },
    )
    assert.ok(await session.ready())
    const listener = listenForHooks(hookSocket(dir, terminal), terminal, session.approve)
    await new Promise(resolve => listener.once('listening', resolve))
    const env = { HOME: dir, SWITCHBOARD_TERMINAL: terminal }

    const answer = async (decision: string, note = '') => {
      for (;;) {
        const pending = (await app('GET', '/state')).json.approvals?.find((a: any) => a.status === 'pending')
        if (pending) return app('POST', `/approvals/${pending.id}/answer`, { decision, note })
        await new Promise(resolve => setTimeout(resolve, 50))
      }
    }

    const allowed = runHook('codex', JSON.stringify(patch('a1')), env)
    await answer('allow')
    assert.equal(JSON.parse(await allowed).hookSpecificOutput.decision.behavior, 'allow')

    const denied = runHook('codex', JSON.stringify(patch('a2')), env)
    await answer('deny', 'not now')
    const decision = JSON.parse(await denied).hookSpecificOutput.decision
    assert.equal(decision.behavior, 'deny')
    assert.match(decision.message, /not now/)

    // 'terminal': the person answers in the terminal, and the hook decides nothing.
    const handed = runHook('codex', JSON.stringify(patch('a3')), env)
    await answer('terminal')
    assert.equal(await handed, '')
    listener.close()
    session.stop()
  })

  test('at the desk, or with a summary the person could not see in full, nothing is posted', async () => {
    const posted: string[] = []
    const deps = (away: boolean) => ({
      call: async (method: string, path: string): Promise<Reply> => {
        posted.push(`${method} ${path}`)
        if (path === '/presence') return { ok: true, status: 200, json: { away } }
        return { ok: true, status: 200, json: { token: 't' } }
      },
      startBridge: async () => false,
      run: async () => ({ code: 1, stdout: '', stderr: '' }),
      log: () => undefined,
    })
    const ask = ADAPTERS.codex!.ask(patch())!
    const options = { agent: 'codex', terminal: 'r-x', cwd: '/w', socket: '/none', home: dir, cli: '', abilities: [] }
    assert.deepEqual(await createSession(options, deps(false)).approve(ask, () => false), PASS)
    assert.deepEqual(await createSession(options, deps(true)).approve({ ...ask, complete: false }, () => false), PASS)
    assert.ok(!posted.includes('POST /approvals'))
  })
})
