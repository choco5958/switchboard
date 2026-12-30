import { useRef, useState } from 'react'
import type { Agent, GraphNode } from '../../shared/types'
import { ago, clock } from './model'
import { listed, t, type Key } from '../../shared/i18n'
import { composing } from './ime'
import { Button, Dialog, IconButton, Input, Menu, MenuItem } from './ui'

const STATUS: Record<Agent['status'], Key> = {
  pending: 'agent.pending',
  running: 'agent.running',
  waiting: 'agent.waiting',
  idle: 'agent.idle',
  completed: 'agent.completed',
  failed: 'agent.failed',
  killed: 'agent.killed',
  paused: 'agent.paused',
  stopped: 'agent.stopped',
}

const COMMAND = { pause: 'worker.pause', resume: 'worker.resume', stop: 'worker.stop', message: 'worker.message' } as const

type Transcript = { role: string; text: string }[]

// Poll a command until the mod answers it (transcripts come back this way).
async function resultOf(id: number): Promise<{ messages?: Transcript; error?: string } | null> {
  for (let i = 0; i < 40; i++) {
    const reply = await window.ide.commandResult(id)
    if (reply.ok && reply.json.done_at) return (reply.json.result ?? null) as { messages?: Transcript; error?: string } | null
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  return { error: t('worker.noAnswer') }
}

// The subagents on a task's steps: how each is doing, and a word to one, a pause or its transcript.
export function WorkerLane({ sessionId, agents, nodes }: { sessionId: string; agents: Agent[]; nodes: GraphNode[] }) {
  const [talking, setTalking] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [transcript, setTranscript] = useState<{ agent: Agent; lines: Transcript | null; error?: string } | null>(null)
  // What the last command did, per agent: sent, done, or why it failed.
  const [feedback, setFeedback] = useState<Record<string, { text: string; bad: boolean }>>({})
  const nodeTitle = (key: string) => nodes.find(n => n.key === key)?.title ?? key

  const send = async (kind: 'pause' | 'resume' | 'stop' | 'message', agent: Agent, payload: Record<string, unknown> = {}) => {
    const say = (text: string, bad = false) => setFeedback(current => ({ ...current, [agent.id]: { text, bad } }))
    const command = t(COMMAND[kind])
    say(t('worker.sent', { command }))
    const reply = await window.ide.command(sessionId, kind, { agentId: agent.id, ...payload })
    if (!reply.ok) return say(t('worker.sendFailed', { command, error: String(reply.json.error ?? reply.status) }), true)
    const result = await resultOf(Number(reply.json.id))
    if (result?.error) return say(t('worker.failed', { command, error: result.error }), true)
    say(t('worker.done', { command, time: clock(Date.now()) }))
  }

  const openTranscript = async (agent: Agent) => {
    setTranscript({ agent, lines: null })
    const reply = await window.ide.command(sessionId, 'transcript', { agentId: agent.id })
    if (!reply.ok) return setTranscript({ agent, lines: [], error: String(reply.json.error ?? '') })
    const result = await resultOf(Number(reply.json.id))
    setTranscript({ agent, lines: result?.messages ?? [], error: result?.error })
  }

  return (
    <section className="page-section">
      <h2>{t('worker.count', { n: agents.length })}</h2>
      <ul className="lines">
        {agents.map(agent => {
          const live = ['running', 'waiting', 'idle', 'pending', 'paused'].includes(agent.status)
          const talk = talking === agent.id
          return (
            <li key={agent.id} className="line" data-state={agent.status === 'running' ? 'working' : agent.status === 'failed' ? 'stalled' : 'idle'}>
              <div className="line-main">
                <span className="state-dot" aria-hidden="true" />
                <span className="line-text">
                  <span className="line-title">{agent.description.replace(/^\[[^\]]+\]\s*/, '')}</span>
                  <span className="line-about">
                    {listed([STATUS[agent.status] ? t(STATUS[agent.status]) : agent.status, agent.node_key && nodeTitle(agent.node_key), ago(agent.updated_at)])}
                  </span>
                  {feedback[agent.id] && <span className={feedback[agent.id]!.bad ? 'line-note strong' : 'line-note'}>{feedback[agent.id]!.text}</span>}
                </span>
              </div>
              <span className="worker-actions">
                <Button size="sm" aria-expanded={talk} onClick={() => setTalking(talk ? null : agent.id)}>
                  {t('worker.message')}
                </Button>
                <WorkerMenu agent={agent} live={live} onSend={kind => void send(kind, agent)} onTranscript={() => void openTranscript(agent)} />
              </span>
              {talk && (
                <Input
                  autoFocus
                  className="worker-talk"
                  aria-label={t('worker.messagePlaceholder')}
                  value={text}
                  placeholder={t('worker.messagePlaceholder')}
                  onChange={event => setText(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !composing(event) && text.trim()) {
                      void send('message', agent, { text: text.trim() })
                      setText('')
                      setTalking(null)
                    }
                    if (event.key === 'Escape') setTalking(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      {transcript && (
        <Dialog label={transcript.agent.description} onClose={() => setTranscript(null)} className="transcript" scrimClassName="transcript-scrim">
          <div className="card-head">
            <b>{transcript.agent.description}</b>
            <span className="spacer" />
            <Button size="sm" onClick={() => setTranscript(null)}>
              {t('common.close')}
            </Button>
          </div>
          {transcript.lines === null && <p className="quiet">{t('worker.loading')}</p>}
          {transcript.error && <p className="error">{transcript.error}</p>}
          {transcript.lines?.map((line, i) => (
            <div key={i} className={`transcript-line role-${line.role}`}>
              <span className="quiet small">{line.role === 'user' ? t('worker.roleUser') : t('worker.roleAgent')}</span>
              <pre>{line.text}</pre>
            </div>
          ))}
        </Dialog>
      )}
    </section>
  )
}

function WorkerMenu({ agent, live, onSend, onTranscript }: { agent: Agent; live: boolean; onSend: (kind: 'pause' | 'resume' | 'stop') => void; onTranscript: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  return (
    <span ref={box}>
      <IconButton icon="more" size="sm" label={t('worker.menu')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(on => !on)} />
      {open && (
        <Menu label={t('worker.menu')} within={box} end onClose={() => setOpen(false)}>
          <MenuItem onSelect={onTranscript}>{t('worker.transcript')}</MenuItem>
          {agent.status === 'paused' && <MenuItem onSelect={() => onSend('resume')}>{t('worker.resume')}</MenuItem>}
          {live && agent.status !== 'paused' && <MenuItem onSelect={() => onSend('pause')}>{t('worker.pause')}</MenuItem>}
          {live && <MenuItem onSelect={() => onSend('stop')}>{t('worker.stop')}</MenuItem>}
        </Menu>
      )}
    </span>
  )
}
