import { useEffect, useState } from 'react'
import type { PastSession, PastSessions } from '../../../shared/types'
import { ago } from '../model'
import { resumeSession } from '../parts'
import { homeShort } from '../StartBox'
import { listed, t } from '../../../shared/i18n'
import { Button, EmptyState, Input, Notice } from '../ui'
import { agentLabel } from '../../../shared/agents'

// Asks again after a short pause in typing, not at every key.
const TYPING_PAUSE_MS = 150

function SessionItem({ session, running }: { session: PastSession; running: boolean }) {
  const title = session.title || t('sessions.untitled')
  return (
    <li className="line">
      <div className="line-main">
        <span className="line-text">
          <span className="line-title">{title}</span>
          {session.snippet && session.snippet !== session.title && <span className="line-answer">{session.snippet}</span>}
          <span className="line-about" title={session.cwd || session.folder}>
            {listed([
              session.project,
              agentLabel(session.agent),
              session.branch,
              ago(session.updatedAt),
              session.messages > 0 && t(session.approximate ? 'sessions.messagesApprox' : 'sessions.messages', { n: session.messages }),
            ])}
          </span>
        </span>
      </div>
      {running ? (
        <span className="session-state" title={t('sessions.runningTitle')}>
          {t('sessions.running')}
        </span>
      ) : (
        <Button
          size="sm"
          disabled={!session.cwd}
          title={session.cwd ? t('sessions.resumeTitle', { cwd: homeShort(session.cwd), agent: agentLabel(session.agent) }) : t('sessions.noCwd')}
          onClick={() => resumeSession({ cwd: session.cwd, session: session.id, agent: session.agent, title: session.title })}
        >
          {t('session.resume')}
        </Button>
      )}
    </li>
  )
}

// Past conversations on this computer (Claude Code's and the CLIs' that resume by id), to find one and continue it in the dock
// (Dock.tsx handles RESUME_SESSION). running: ids of Claude Code sessions connected now, which
// show as running instead of offering a second copy of the same conversation. Optional.
export function SessionsPage({ running = [] }: { running?: readonly string[] }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<PastSessions | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    // A newer query asked before the last answer came back: that late answer is for the old query.
    let stale = false
    const timer = setTimeout(
      () => {
        window.ide.sessionHistory(query).then(
          reply => {
            if (stale) return
            setResult(reply)
            setError('')
          },
          (err: unknown) => {
            if (!stale) setError(err instanceof Error ? err.message : String(err))
          },
        )
      },
      query ? TYPING_PAUSE_MS : 0,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const sessions = result?.sessions ?? []
  return (
    <>
      <Input
        autoFocus
        type="search"
        value={query}
        maxLength={200}
        placeholder={t('sessions.search')}
        aria-label={t('sessions.search')}
        onChange={event => setQuery(event.target.value)}
      />
      {error && <Notice tone="error" title={t('sessions.error', { error })} />}
      {!result && !error && <p className="quiet">{t('sessions.loading')}</p>}
      {result && sessions.length === 0 && (
        <EmptyState>{result.total === 0 || !query.trim() ? t('sessions.none') : t('sessions.noMatch', { query: query.trim() })}</EmptyState>
      )}
      {sessions.length > 0 && (
        <>
          <ul className="lines">
            {sessions.map(session => (
              <SessionItem key={`${session.agent}:${session.id}`} session={session} running={session.agent === 'claude' && running.includes(session.id)} />
            ))}
          </ul>
          <p className="quiet page-foot" aria-live="polite">
            {t('sessions.shown', { shown: sessions.length, total: result?.total ?? 0 })}
          </p>
        </>
      )}
    </>
  )
}
