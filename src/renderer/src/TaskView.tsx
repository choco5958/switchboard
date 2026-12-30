import { useEffect, useState, type ReactNode } from 'react'
import type { Agent, GraphNode, LogEvent, Question, Session, Task, TermInfo } from '../../shared/types'
import { TaskChanges, taskChangesPath } from './TaskChanges'
import { WorkerLane } from './WorkerLane'
import { STAGES, ago, clock, layoutGraph, reviewLoops } from './model'
import { LogLines, ResumeButton, onPress } from './parts'
import type { AgentTag } from '../../shared/agents'
import { taskState, taskStateLabel } from '../../shared/projects'
import { labelled, listed, nodeKindLabel, nodeOwnerLabel, nodeStatusLabel, nodeStatusSlug, stageLabel, t } from '../../shared/i18n'
import { artifactFromNotes, nodeDetailKey, runningAgents, taskEvents, taskQuestions, terminalOf, testsFromNotes } from './taskInfo'
import { Icon } from './Icons'
import { SHOW_TERMINAL, TERMS_CHANGED } from './Dock'
import { NodeWorktree } from './NodeWorktree'
import { homeShort } from './StartBox'
import { Button, EmptyState, Page, Segmented, VisuallyHidden, cx } from './ui'

// How the steps show: a list to read, or a picture of what comes after what. Kept per viewer.
type Shape = 'list' | 'graph'
const SHAPE_KEY = 'switchboard:steps-shape'
function savedShape(): Shape {
  try {
    return localStorage.getItem(SHAPE_KEY) === 'graph' ? 'graph' : 'list'
  } catch {
    return 'list'
  }
}

// One task: what it is about, how far along it is and what is left, its steps, the subagents on
// them and what happened lately.
export function TaskView({
  task,
  agent,
  nodes,
  questions,
  events,
  agents,
  session,
  resume,
  onQuestion,
  onOpenSession,
}: {
  task: Task
  agent?: AgentTag // the agent CLI of the task's session, once other agents than Claude are around
  nodes: GraphNode[]
  questions: Question[]
  events: LogEvent[]
  agents: Agent[]
  session?: Session // the task's session while it is connected
  resume?: Session // the task's session once it is gone, when the app can open it again (model.ts resumable)
  onQuestion: (id: number) => void
  onOpenSession?: () => void
}) {
  // The app's terminals, to find the one this task's session runs in (taskInfo.ts terminalOf).
  const [terms, setTerms] = useState<TermInfo[]>([])
  useEffect(() => {
    void window.ide.termList().then(setTerms)
    const changed = (event: Event) => setTerms((event as CustomEvent<TermInfo[]>).detail)
    window.addEventListener(TERMS_CHANGED, changed)
    return () => window.removeEventListener(TERMS_CHANGED, changed)
  }, [])
  const [changes, setChanges] = useState<{ nodeId?: number } | null>(null)
  const [shape, setShape] = useState<Shape>(savedShape)
  const pickShape = (next: Shape) => {
    setShape(next)
    try {
      localStorage.setItem(SHAPE_KEY, next)
    } catch {
      // per-viewer convenience only
    }
  }
  const terminal = terminalOf(session, terms)
  const open = taskQuestions(questions, task)
  const recent = taskEvents(events, task)
  const state = taskState(task)
  // What the session left empty is filled from the steps and their notes.
  const nowSteps = nodes.filter(n => n.status === '지금').map(n => n.title)
  const lastDone = nodes.filter(n => n.status === '끝' && n.note).sort((a, b) => b.updated_at - a.updated_at)[0]
  const running = runningAgents(agents)
  const facts: [string, string][] = [
    [t('taskView.why'), task.why],
    [t('taskView.what'), task.what],
    [t('taskView.now'), listed([task.now || listed(nowSteps), running > 0 ? t('taskView.runningAgents', { n: running }) : ''])],
    [t('taskView.result'), task.result || (lastDone ? labelled(lastDone.title, lastDone.note) : '')],
    [t('taskView.artifact'), task.artifact || artifactFromNotes(nodes)],
    [t('taskView.tests'), task.tests || testsFromNotes(nodes)],
    [t('props.branch'), task.branch],
  ]
  const known = facts.filter(([, value]) => value)
  const done = nodes.filter(n => n.status === '끝').length
  const toSession = onOpenSession ?? (terminal ? () => window.dispatchEvent(new CustomEvent(SHOW_TERMINAL, { detail: terminal.id })) : undefined)

  return (
    <Page
      wide
      title={task.title}
      lead={listed([taskStateLabel(state), task.project, agent?.label, t('taskView.updated', { ago: ago(task.updated_at) })])}
      actions={
        <>
          {task.tracked === 1 && <Button onClick={() => setChanges({})}>{t('changes.title')}</Button>}
          {toSession && (
            <Button variant="primary" onClick={toSession}>
              {t('home.openSession')}
            </Button>
          )}
          {!toSession && resume && state !== 'done' && <ResumeButton session={resume} />}
        </>
      }
    >
      <ol className="stages" aria-label={t('taskView.stagesLabel')}>
        {STAGES.map((stage, i) => {
          // What comes before the stage it is in is behind it; a finished task has them all behind it.
          const at = STAGES.indexOf(task.stage as (typeof STAGES)[number])
          const past = i < at || (i === at && state === 'done')
          const now = i === at && !past
          return (
            <li key={stage} className={now ? 'now' : past ? 'done' : ''} aria-current={now ? 'step' : undefined}>
              {past && <Icon name="check" size="sm" />}
              {stageLabel(stage)}
              {now && <VisuallyHidden>{`, ${t('taskView.currentStage')}`}</VisuallyHidden>}
            </li>
          )
        })}
      </ol>

      {open.length > 0 && (
        <ul className="lines">
          {open.map(q => (
            <li key={q.id} className="line" data-state="question">
              <button type="button" className="line-main" onClick={() => onQuestion(q.id)}>
                <span className="state-dot" aria-hidden="true" />
                <span className="line-text">
                  <span className="line-title">{q.question}</span>
                  <span className="line-about">{t(q.status === 'held' ? 'question.held' : 'row.question')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {known.length > 0 && (
        <dl className="facts">
          {known.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <section className="page-section">
        <div className="section-head">
          <h2>{nodes.length > 0 ? t('taskView.steps', { done, total: nodes.length }) : t('taskView.stepsNone')}</h2>
          {nodes.length > 1 && (
            <Segmented
              label={t('taskView.shape')}
              items={[
                { key: 'list', label: t('taskView.asList') },
                { key: 'graph', label: t('taskView.asGraph') },
              ]}
              value={shape}
              onChange={pickShape}
            />
          )}
        </div>
        {nodes.length === 0 && <EmptyState>{t('taskView.noPlan')}</EmptyState>}
        {nodes.length > 0 && (shape === 'list' || nodes.length === 1) && (
          <ol className="steps">
            {nodes.map(node => (
              <Step key={node.id} node={node} onChanges={node.worktree ? () => setChanges({ nodeId: node.id }) : undefined} />
            ))}
          </ol>
        )}
        {nodes.length > 1 && shape === 'graph' && <Graph nodes={nodes} />}
      </section>

      {agents.length > 0 && <WorkerLane sessionId={task.session_id} agents={agents} nodes={nodes} />}

      {recent.length > 0 && (
        <section className="page-section">
          <h2>{t('taskView.recent')}</h2>
          <LogLines events={recent} />
        </section>
      )}
      {changes && (
        <TaskChanges
          from={taskChangesPath(task.id, changes.nodeId)}
          of={changes.nodeId === undefined ? 'task' : 'node'}
          sessionId={task.session_id}
          taskTitle={task.title}
          live={session !== undefined}
          onClose={() => setChanges(null)}
        />
      )}
    </Page>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

// One step of the plan: its state, what it is and the last note on a line; the rest under it.
function Step({ node, onChanges }: { node: GraphNode; onChanges?: () => void }) {
  const slug = nodeStatusSlug(node.status)
  return (
    <li className="step" data-status={slug}>
      <details>
        <summary>
          <span className="step-mark" aria-hidden="true">
            {slug === 'done' ? <Icon name="check" size="sm" /> : slug === 'failed' ? <Icon name="close" size="sm" /> : null}
          </span>
          <span className="line-text">
            <span className="step-title">{node.title}</span>
            {node.note && <span className="step-note">{node.note}</span>}
          </span>
          <span className="step-state">{nodeStatusLabel(node.status)}</span>
        </summary>
        <dl className="facts">
          <Fact label={t('taskView.colKind')}>{nodeKindLabel(node.kind)}</Fact>
          <Fact label={t('taskView.colOwner')}>{nodeOwnerLabel(node.owner)}</Fact>
          {node.round > 1 && <Fact label={t('taskView.colRound')}>{t('taskView.round', { n: node.round })}</Fact>}
          {node.note && <Fact label={t('taskView.note')}>{node.note}</Fact>}
          <Fact label={t('props.updated')}>{clock(node.updated_at)}</Fact>
          {node.branch && <Fact label={t('props.branch')}>{node.branch}</Fact>}
          {node.worktree && (
            <Fact label={t('taskView.worktree')}>
              <span title={node.worktree}>{homeShort(node.worktree)}</span>
            </Fact>
          )}
        </dl>
        {node.worktree && (
          <div className="step-actions">
            {onChanges && (
              <Button size="sm" onClick={onChanges}>
                {t('changes.nodeTitle')}
              </Button>
            )}
            <NodeWorktree key={nodeDetailKey(node)} node={node} />
          </div>
        )}
      </details>
    </li>
  )
}

const COL_W = 220
const COL_GAP = 36
const ROW_H = 92
const BOX_H = 72
const PAD = 16

// The steps as a picture, left to right by what comes after what; a dashed line back is a round
// taken again after a review. A press on a step shows it in full under the picture.
function Graph({ nodes }: { nodes: GraphNode[] }) {
  const [selected, setSelected] = useState<string | null>(null)
  const layout = layoutGraph(nodes)
  const width = PAD * 2 + layout.cols * COL_W + Math.max(0, layout.cols - 1) * COL_GAP
  const height = PAD * 2 + Math.max(1, layout.rows) * ROW_H + 12
  const at = new Map(layout.placed.map(p => [p.node.key, p]))
  const x = (col: number) => PAD + col * (COL_W + COL_GAP)
  const y = (row: number) => PAD + row * ROW_H
  const loops = reviewLoops(nodes)
  const node = nodes.find(n => n.key === selected)
  return (
    <>
      <div className="graph-scroll">
        <div className="graph" style={{ width, height }}>
          <svg className="edges" width={width} height={height} aria-hidden="true">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0 0L10 5L0 10z" fill="currentColor" />
              </marker>
            </defs>
            {loops.map(({ from, to, round }) => {
              const a = at.get(from)
              const b = at.get(to)
              if (!a || !b) return null
              const x1 = x(a.col) + COL_W / 2
              const y1 = y(a.row) + BOX_H
              const x2 = x(b.col) + COL_W / 2
              const y2 = y(b.row) + BOX_H
              const dip = Math.max(y1, y2) + 14
              return (
                <g key={`loop-${from}-${to}`} className="loop">
                  <path d={`M${x1} ${y1} C${x1} ${dip}, ${x2} ${dip}, ${x2} ${y2 + 2}`} markerEnd="url(#arrow)" />
                  <text x={(x1 + x2) / 2} y={dip - 2} textAnchor="middle">
                    {t('taskView.round', { n: round })}
                  </text>
                </g>
              )
            })}
            {layout.edges.map(([from, to]) => {
              const a = at.get(from)
              const b = at.get(to)
              if (!a || !b) return null
              const x1 = x(a.col) + COL_W
              const y1 = y(a.row) + BOX_H / 2
              const x2 = x(b.col)
              const y2 = y(b.row) + BOX_H / 2
              const bend = Math.max(24, (x2 - x1) / 2)
              return (
                <path
                  key={`${from}-${to}`}
                  d={`M${x1} ${y1} C${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2 - 2} ${y2}`}
                  className={cx('edge', a.node.status === '끝' && 'done')}
                  markerEnd="url(#arrow)"
                />
              )
            })}
          </svg>
          {layout.placed.map(({ node: one, col, row }) => (
            <div
              key={one.key}
              className={cx('node', one.key === selected && 'node-selected')}
              data-status={nodeStatusSlug(one.status)}
              role="button"
              tabIndex={0}
              aria-pressed={one.key === selected}
              onClick={() => setSelected(key => (key === one.key ? null : one.key))}
              onKeyDown={onPress(() => setSelected(key => (key === one.key ? null : one.key)))}
              style={{ left: x(col), top: y(row), width: COL_W, height: BOX_H }}
              title={one.note ? `${one.title}\n${one.note}` : one.title}
            >
              <div className="node-title">{one.title}</div>
              <div className="node-about">
                {nodeStatusLabel(one.status)}
                {one.round > 1 ? `, ${t('taskView.round', { n: one.round })}` : ''}
                {one.note ? `, ${one.note}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>
      {loops.length > 0 && <p className="quiet">{t('taskView.graphHintMore')}</p>}
      {node && (
        <ol className="steps">
          <Step key={node.id} node={node} />
        </ol>
      )}
    </>
  )
}
