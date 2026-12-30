import { useEffect, useState, type ReactNode } from 'react'
import type { Approval, BridgeState, LastTerminal, PastSession, Question, Session } from '../../../shared/types'
import { agentLabel, type CustomAgent } from '../../../shared/agents'
import { listed, t } from '../../../shared/i18n'
import { ago, queueOf } from '../model'
import { ApprovalItem, ResumeButton, TrustAsk, resumeSession, useToast } from '../parts'
import { QuestionCard } from '../QuestionCard'
import { rowAgent, rowNote, rowStateText } from '../Sidebar'
import { needsLook, type SessionRow } from '../sessions'
import { StartBox, homeShort } from '../StartBox'
import { AwayTip } from '../flows'
import { Button, EmptyState, Fold, cx } from '../ui'

// How many past conversations home offers when nothing is open; the records screen has the rest.
const RECENT = 5

// One session in a list: a press anywhere on it opens it; `children` are more to do with it.
export function SessionLine({ row, customs, note, strong, children, onOpen }: { row: SessionRow; customs: CustomAgent[]; note?: string; strong?: boolean; children?: ReactNode; onOpen: () => void }) {
  return (
    <li className="line" data-state={row.state}>
      <button type="button" className="line-main" onClick={onOpen}>
        <span className="state-dot" aria-hidden="true" />
        <span className="line-text">
          <span className="line-title">{row.title}</span>
          <span className="line-about">{listed([row.project, rowAgent(row, customs)])}</span>
          {note && <span className={cx('line-note', strong && 'strong')}>{note}</span>}
        </span>
      </button>
      {children}
    </li>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="home-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  )
}

// What was being done here before, to go on with: only asked for when nothing is open.
function Recent({ running, onMore }: { running: readonly string[]; onMore: () => void }) {
  const [list, setList] = useState<PastSession[] | null>(null)
  useEffect(() => {
    let gone = false
    void window.ide.sessionHistory('').then(
      reply => !gone && setList(reply.sessions.filter(s => s.cwd && !running.includes(s.id)).slice(0, RECENT)),
      () => !gone && setList([]),
    )
    return () => {
      gone = true
    }
    // Asked once: the list stays as it was while the person reads it.
  }, [])
  if (!list?.length) return null
  return (
    <Section id="home-recent" title={t('home.recent')}>
      <ul className="lines">
        {list.map(s => (
          <li key={`${s.agent}:${s.id}`} className="line">
            <div className="line-main">
              <Dot />
              <span className="line-text">
                <span className="line-title">{s.title || t('sessions.untitled')}</span>
                <span className="line-about" title={homeShort(s.cwd)}>
                  {listed([s.project, agentLabel(s.agent), ago(s.updatedAt)])}
                </span>
              </span>
            </div>
            <Button size="sm" onClick={() => resumeSession({ cwd: s.cwd, session: s.id, agent: s.agent, title: s.title })}>
              {t('session.resume')}
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" className="home-more" onClick={onMore}>
        {t('home.allRecent')}
      </Button>
    </Section>
  )
}

// The sessions open when the app or the computer last went down, to open them all again in one go.
// `onList`: how many there are, so home does not also show the recent conversations.
function LastOpen({ customs, onList }: { customs: CustomAgent[]; onList: (n: number) => void }) {
  const toast = useToast()
  const [list, setList] = useState<LastTerminal[]>([])
  const [busy, setBusy] = useState(false)
  const show = (next: LastTerminal[]) => {
    setList(next)
    onList(next.length)
  }
  useEffect(() => {
    void window.ide.lastList().then(show)
    // Asked once: opened or put away here, it changes here.
  }, [])
  const open = async (ids: string[]) => {
    setBusy(true)
    const { failed } = await window.ide.lastOpen(ids)
    setBusy(false)
    show(await window.ide.lastList())
    if (failed.length > 0) toast(t('last.failed', { list: listed(failed) }), 'bad')
  }
  if (list.length === 0) return null
  return (
    <Section id="home-last" title={t('last.title', { n: list.length })}>
      <p className="quiet">{t('last.lead')}</p>
      <ul className="lines">
        {list.map(one => (
          <li key={one.id} className="line">
            <div className="line-main">
              <Dot />
              <span className="line-text">
                <span className="line-title">{one.title}</span>
                <span className="line-about" title={homeShort(one.cwd)}>
                  {listed([one.cwd.split(/[\\/]/).filter(Boolean).at(-1), agentLabel(one.agent, customs), one.working ? t('last.working') : ''])}
                </span>
              </span>
            </div>
            <Button size="sm" disabled={busy} onClick={() => void open([one.id])}>
              {t('session.resume')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="home-last-actions">
        <Button variant="primary" disabled={busy} onClick={() => void open(list.map(one => one.id))}>
          {t(busy ? 'last.opening' : 'last.openAll')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void window.ide.lastDrop().then(() => show([]))}>
          {t('last.drop')}
        </Button>
      </div>
    </Section>
  )
}

const Dot = () => <span className="state-dot" aria-hidden="true" />

export function HomePage({
  state,
  rows,
  customs,
  start,
  resumeOf,
  peersOf,
  onOpenRow,
  onCloseRow,
  onOpenQuestion,
  onOpenTask,
  onOpenRecords,
  onAnswerApproval,
}: {
  state: BridgeState
  rows: SessionRow[]
  customs: CustomAgent[]
  start: Omit<Parameters<typeof StartBox>[0], 'big' | 'examples'>
  resumeOf: (sessionId: string) => Session | undefined
  peersOf: (sessionId: string) => { id: string; name: string; label: string }[]
  onOpenRow: (row: SessionRow) => void
  onCloseRow: (row: SessionRow) => void
  onOpenQuestion: (id: number) => void
  onOpenTask: (id: number) => void
  onOpenRecords: () => void
  onAnswerApproval: (a: Approval, decision: 'allow' | 'deny' | 'terminal', note?: string) => void
}) {
  const rowOf = (sessionId: string) => rows.find(r => r.session?.id === sessionId)
  // How many sessions of the last run can be opened again (LastOpen).
  const [left, setLeft] = useState(0)
  const { pending, held } = queueOf(state.questions)
  const approvals = (state.approvals ?? []).filter(a => a.status === 'pending')
  // A folder to trust is answered here; any other menu of a CLI's own on its terminal.
  const trusting = rows.filter(r => r.state === 'asking' && r.term?.asking === 'trust')
  const asking = rows.filter(r => r.state === 'asking' && !trusting.includes(r))
  const look = rows.filter(r => needsLook(r.state))
  const done = rows.filter(r => r.state === 'done').sort((a, b) => b.since - a.since)
  const working = rows.filter(r => r.state === 'working')
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000
  const finished = state.tasks.filter(task => task.stage === '완료' && task.updated_at > dayAgo)
  const answers = pending.length + approvals.length + trusting.length + asking.length
  // Nobody has run a session here yet: the box alone, with something to try.
  const fresh = state.sessions.length === 0 && rows.length === 0 && state.tasks.length === 0 && answers === 0
  const still = answers + look.length + done.length + working.length === 0

  const from = (sessionId: string, project: string) => {
    const row = rowOf(sessionId)
    return row ? listed([row.title, row.project !== row.title && row.project]) : project
  }
  const opener = (sessionId: string, questionId?: number) => {
    const row = rowOf(sessionId)
    if (row) return () => onOpenRow(row)
    return questionId === undefined ? undefined : () => onOpenQuestion(questionId)
  }
  const question = (q: Question) => (
    <QuestionCard key={q.id} q={q} place="home" from={from(q.session_id, q.project)} resume={resumeOf(q.session_id)} peers={peersOf(q.session_id)} onOpenSession={opener(q.session_id, q.id)} />
  )

  return (
    <div className={cx('home', fresh && 'home-fresh')}>
      <header className="home-head">
        <h1>{t('start.title')}</h1>
        {fresh && <p>{t('home.lead')}</p>}
      </header>
      <StartBox {...start} big={fresh} examples={fresh} />
      <LastOpen customs={customs} onList={setLeft} />

      {answers > 0 && (
        <Section id="home-answers" title={t('home.toAnswer', { n: answers })}>
          <div className="asks">
            {trusting.map(row => (
              <TrustAsk key={row.key} term={row.term!} from={listed([row.title, row.project !== row.title && row.project])} onOpenSession={() => onOpenRow(row)} onClose={() => onCloseRow(row)} />
            ))}
            {pending.map(question)}
            {approvals.map(a => (
              <ApprovalItem key={a.id} a={a} from={from(a.session_id, a.project)} onAnswer={(decision, note) => onAnswerApproval(a, decision, note)} onOpenSession={opener(a.session_id)} />
            ))}
          </div>
          {asking.length > 0 && (
            <ul className="lines">
              {asking.map(row => (
                <SessionLine key={row.key} row={row} customs={customs} note={rowNote(row)} strong onOpen={() => onOpenRow(row)}>
                  <Button size="sm" variant="primary" onClick={() => onOpenRow(row)}>
                    {t('home.toTerminal')}
                  </Button>
                </SessionLine>
              ))}
            </ul>
          )}
        </Section>
      )}

      {look.length > 0 && (
        <Section id="home-look" title={t('home.toLook', { n: look.length })}>
          <ul className="lines">
            {look.map(row => {
              const resume = row.session ? resumeOf(row.session.id) : undefined
              return (
                <SessionLine key={row.key} row={row} customs={customs} note={rowNote(row, true)} strong onOpen={() => onOpenRow(row)}>
                  {resume ? (
                    <ResumeButton session={resume} />
                  ) : (
                    <Button size="sm" onClick={() => onOpenRow(row)}>
                      {t('home.openSession')}
                    </Button>
                  )}
                </SessionLine>
              )
            })}
          </ul>
        </Section>
      )}

      {done.length > 0 && (
        <Section id="home-done" title={t('home.newlyDone', { n: done.length })}>
          <ul className="lines">
            {done.map(row => (
              <SessionLine key={row.key} row={row} customs={customs} note={row.said} onOpen={() => onOpenRow(row)}>
                <span className="session-state">{rowStateText(row)}</span>
              </SessionLine>
            ))}
          </ul>
        </Section>
      )}

      {working.length > 0 && (
        <Section id="home-working" title={t('home.working', { n: working.length })}>
          <ul className="lines">
            {working.map(row => (
              <SessionLine key={row.key} row={row} customs={customs} note={rowNote(row)} onOpen={() => onOpenRow(row)}>
                <span className="session-state">{rowStateText(row)}</span>
              </SessionLine>
            ))}
          </ul>
        </Section>
      )}

      {held.length > 0 && (
        <Fold title={t('home.held', { n: held.length })}>
          <div className="asks">{held.map(question)}</div>
        </Fold>
      )}

      {finished.length > 0 && (
        <Fold title={t('home.finished', { n: finished.length })}>
          <ul className="lines">
            {finished.map(task => (
              <li key={task.id} className="line">
                <button type="button" className="line-main" onClick={() => onOpenTask(task.id)}>
                  <Dot />
                  <span className="line-text">
                    <span className="line-title">{task.title}</span>
                    <span className="line-about">{listed([t('home.doneAt', { ago: ago(task.updated_at) }), task.project, task.artifact])}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      {!fresh && still && (
        <>
          <EmptyState>{t(rows.length > 0 ? 'home.allQuiet' : 'home.nothingOpen')}</EmptyState>
          {left === 0 && <Recent running={state.live ?? []} onMore={onOpenRecords} />}
        </>
      )}
      {!fresh && <AwayTip />}
    </div>
  )
}
