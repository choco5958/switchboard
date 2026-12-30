import { useEffect, useRef, useState } from 'react'
import type { Approval, BridgeState, GraphNode, Loop, Session, TaskChanges as Changes } from '../../shared/types'
import type { CustomAgent } from '../../shared/agents'
import { listed, t } from '../../shared/i18n'
import { QuestionCard } from './QuestionCard'
import { ApprovalItem, LogLines, ResumeButton, TrustAsk, useToast } from './parts'
import type { Reach } from './model'
import { rowAgent, rowNote, rowStateText } from './Sidebar'
import { homeShort } from './StartBox'
import { needsAnswer, needsLook, type SessionRow } from './sessions'
import { TaskChanges, sessionChangesPath } from './TaskChanges'
import { Button, IconButton, Menu, MenuItem, MenuSeparator, cx } from './ui'

// How often the changed code is counted again while the session works; it is also when a turn ends.
const COUNT_MS = 30_000

// The files and lines this session changed so far, for the button that opens them.
function useChanged(session: Session | undefined, working: boolean, since: number): { files: number; added: number; removed: number } | null {
  const [count, setCount] = useState<{ files: number; added: number; removed: number } | null>(null)
  const id = session?.tracked ? session.id : ''
  useEffect(() => {
    if (!id) return setCount(null)
    let gone = false
    const look = () =>
      void window.ide.bridge('GET', sessionChangesPath(id)).then(reply => {
        if (gone || !reply.ok) return
        const { files } = reply.json as unknown as Changes
        setCount({ files: files.length, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) })
      })
    look()
    const timer = working ? setInterval(() => document.visibilityState === 'visible' && look(), COUNT_MS) : undefined
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [id, working, since])
  return count
}

// How the session's loop goes (src/main/untilPass.ts): what runs, which try it is, and at its end how it came out.
function LoopStrip({ loop, onStop, onAgain }: { loop: Loop; onStop: () => void; onAgain: () => void }) {
  const over = loop.state === 'passed' || loop.state === 'gaveUp'
  const text =
    loop.state === 'passed'
      ? t('loop.passed', { command: loop.command })
      : loop.state === 'gaveUp'
        ? t(`loop.gaveUp.${loop.why ?? 'max'}`, { command: loop.command, n: loop.tries })
        : t(loop.state === 'checking' ? 'loop.checking' : 'loop.working', { command: loop.command, n: Math.max(loop.tries, 1), max: loop.max })
  return (
    <p className="session-strip" data-tone={loop.state === 'passed' ? 'done' : loop.state === 'gaveUp' ? 'ask' : undefined} role="status">
      <span>{text}</span>
      {loop.state === 'gaveUp' && (
        <Button size="sm" onClick={onAgain}>
          {t('loop.again')}
        </Button>
      )}
      <Button size="sm" onClick={onStop}>
        {t(over ? 'common.close' : 'loop.stop')}
      </Button>
    </p>
  )
}

// One session in the main area: its header, its terminal (App places TerminalStage between the
// header and the answer area, so terminals stay mounted while the view changes), or for a session
// outside the app its latest log lines, and under it whatever it asks the person.
export function SessionView({
  row,
  customs,
  nodes,
  events,
  reach,
  resume,
  peers,
  left,
  loop,
  keysAnywhere,
  onOpenTask,
  onLoop,
  onRename,
  onClose,
  onAnswerApproval,
  onLeftDone,
}: {
  row: SessionRow
  customs: CustomAgent[]
  nodes: GraphNode[] // the nodes of the row's task
  events: BridgeState['events']
  reach: Reach
  resume?: Session // the gone session, when the app can open it again (model.ts resumable)
  peers: { id: string; name: string; label: string }[]
  loop?: Loop // the command it is kept at until it passes
  left?: string // a first instruction that could not go in (src/main/firstPrompt.ts)
  keysAnywhere: boolean
  onOpenTask: (id: number) => void
  onLoop: () => void
  onRename: () => void
  onClose: () => void
  onAnswerApproval: (a: Approval, decision: 'allow' | 'deny' | 'terminal', note?: string) => void
  onLeftDone: () => void
}) {
  const toast = useToast()
  const [menu, setMenu] = useState(false)
  const [changesOpen, setChangesOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const more = useRef<HTMLSpanElement>(null)
  const { session, term } = row
  const changed = useChanged(session, row.state === 'working', row.since)

  const done = nodes.filter(n => n.status === '끝').length
  const question = row.questions[0] ?? (heldOpen ? row.held[0] : undefined)
  const own = session ? events.filter(e => e.session_id === session.id).slice(-80) : []
  const about = listed([rowAgent(row, customs), row.project, row.apart ? t('work.apart') : ''])
  const waits = needsAnswer(row.state) || needsLook(row.state)
  const state = rowStateText(row)
  // The session knows what it did: it commits, merges into the original folder and settles conflicts.
  const merge = () => {
    const { repo, base, branch } = row.apart!
    void window.ide.command(session!.id, 'message', { text: t('work.mergePrompt', { repo, base, branch }) }).then(reply => {
      if (reply.ok) toast(t('work.mergeAsked'))
      else toast(t('app.requestFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    })
  }
  return (
    <>
      <header className="session-head">
        <span className="state-dot" data-state={row.state} aria-hidden="true" />
        <div className="session-titles">
          <h1 className="session-name">{row.title}</h1>
          <p className="session-about">
            <span title={homeShort(row.cwd)}>{about}</span>
            {state && (
              <span className={cx('session-state', waits && 'strong')} data-state={row.state}>
                {state}
              </span>
            )}
          </p>
        </div>
        <span className="spacer" />
        {resume && <ResumeButton session={resume} primary />}
        {changed && changed.files > 0 && (
          <Button size="sm" title={t('session.changesTitle', { n: changed.files })} onClick={() => setChangesOpen(true)}>
            {t('changes.title')}
            {changed.added + changed.removed > 0 && (
              <>
                {' '}
                <span className="added">+{changed.added}</span> <span className="removed">-{changed.removed}</span>
              </>
            )}
          </Button>
        )}
        {row.task && (
          <Button size="sm" onClick={() => onOpenTask(row.task!.id)}>
            {nodes.length > 0 ? t('session.progress', { done, total: nodes.length }) : t('session.openTask')}
          </Button>
        )}
        <span ref={more}>
          <IconButton icon="more" label={t('session.menu')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(on => !on)} />
          {menu && (
            <Menu label={t('session.menu')} within={more} end onClose={() => setMenu(false)}>
              {session && reach === 'live' && row.apart?.base && (
                <MenuItem hint={t('work.mergeHint')} onSelect={merge}>
                  {t('work.merge')}
                </MenuItem>
              )}
              {session && reach === 'live' && <MenuItem onSelect={onLoop}>{t('loop.menu')}</MenuItem>}
              {session && <MenuItem onSelect={onRename}>{t('session.rename')}</MenuItem>}
              <MenuItem hint={homeShort(row.cwd)} onSelect={() => void window.ide.openFolder(row.cwd)}>
                {t('session.openFolder')}
              </MenuItem>
              {term && (
                <>
                  <MenuSeparator />
                  <MenuItem onSelect={onClose}>{t('session.closeTerm')}</MenuItem>
                </>
              )}
            </Menu>
          )}
        </span>
      </header>

      {/* Where every question of a session is answered, laid over the end of the terminal: taking its
          room would redraw the menu that is being answered. */}
      {term?.asking === 'trust' && (
        <section className="session-answer over" aria-label={t('session.answerArea')}>
          <TrustAsk term={term} onClose={onClose} />
        </section>
      )}
      <div className="session-strips">
        {loop && session && (
          <LoopStrip
            loop={loop}
            onStop={() => void window.ide.loopStop(session.id)}
            onAgain={() =>
              void window.ide.loopStart(session.id, loop.command, loop.max).then(reply => {
                if (!reply.ok) toast(reply.error ?? '', 'bad')
              })
            }
          />
        )}
        {row.state === 'limited' && session && (
          <p className="session-strip" data-tone="ask" role="status">
            <span>{rowNote(row, true)}</span>
            <Button
              size="sm"
              onClick={() =>
                void window.ide.bridge('POST', '/sessions/resume', { sessionId: session.id, on: !row.goesOn }).then(reply => {
                  if (!reply.ok) toast(t('common.saveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
                })
              }
            >
              {t(row.goesOn ? 'limit.dontGoOn' : 'limit.doGoOn')}
            </Button>
          </p>
        )}
        {left && (
          <p className="session-strip" data-tone="ask" role="status">
            <span>{t('session.promptLeft')}</span>
            <Button
              size="sm"
              onClick={() =>
                void navigator.clipboard.writeText(left).then(() => {
                  toast(t('start.copied'))
                  onLeftDone()
                })
              }
            >
              {t('start.copy')}
            </Button>
          </p>
        )}
      </div>

      {!term && (
        <section className="session-outside" aria-label={t('session.outsideLog')}>
          <p className="quiet">{t(row.state === 'offline' || row.state === 'ended' ? 'session.gone' : 'session.outside')}</p>
          <div className="worklog-body">
            <LogLines events={own} empty={t('session.noLog')} />
          </div>
        </section>
      )}

      <section className={cx('session-answer', !question && row.approvals.length === 0 && row.held.length === 0 && 'empty')} aria-label={t('session.answerArea')}>
        {question && (
          <QuestionCard
            key={question.id}
            q={question}
            place="session"
            from={row.questions.length > 1 ? t('session.moreQuestions', { n: row.questions.length }) : undefined}
            reach={reach}
            resume={undefined}
            peers={peers}
            onOpenTask={row.task ? () => onOpenTask(row.task!.id) : null}
            keysAnywhere={keysAnywhere}
          />
        )}
        {!question && row.approvals.map(a => <ApprovalItem key={a.id} a={a} onAnswer={(decision, note) => onAnswerApproval(a, decision, note)} />)}
        {!question && row.approvals.length === 0 && row.held.length > 0 && (
          <p className="held-line">
            <span>{t('session.held', { n: row.held.length })}</span>
            <span className="spacer" />
            <Button size="sm" onClick={() => setHeldOpen(true)}>
              {t('session.answerHeld')}
            </Button>
          </p>
        )}
      </section>

      {changesOpen && session && (
        <TaskChanges of="session" from={sessionChangesPath(session.id)} sessionId={session.id} taskTitle={row.task?.title ?? ''} live={reach === 'live'} onClose={() => setChangesOpen(false)} />
      )}
    </>
  )
}
