import { useEffect, useState } from 'react'
import type { LinearIssue, Session } from '../../../shared/types'
import { pickSession } from '../../../shared/projects'
import { useToast } from '../parts'
import { listed, t, type Key } from '../../../shared/i18n'
import { SessionPicker, sessionLabel } from '../SessionPicker'
import { Button, EmptyState, Notice, Page, Segmented } from '../ui'

type Filter = 'assigned' | 'open' | 'created' | 'all'
const FILTERS: [Filter, Key][] = [
  ['assigned', 'linear.assigned'],
  ['open', 'linear.open'],
  ['created', 'linear.created'],
  ['all', 'linear.all'],
]

function nameOf(value: { name?: string } | string | null | undefined): string {
  if (!value) return ''
  return typeof value === 'string' ? value : (value.name ?? '')
}

// The prompt a session gets when the person picks a Linear issue as a task.
export function linearPrompt(issue: LinearIssue): string {
  const lines = [t('prompt.linear.head', { id: issue.identifier ?? '' }), t('prompt.linear.title', { title: issue.title ?? '' })]
  if (issue.url) lines.push(t('prompt.comments.url', { url: issue.url }))
  if (issue.description) lines.push(t('prompt.linear.description', { text: issue.description.slice(0, 2000) }))
  lines.push(t('prompt.linear.ask', { id: issue.identifier ?? '', title: issue.title ?? '' }))
  return lines.join('\n')
}

// Linear issues to hand to a session as work. The newest session gets them unless another is picked.
export function LinearPage({ sessions }: { sessions: Session[] }) {
  const toast = useToast()
  const [filter, setFilter] = useState<Filter>('assigned')
  const [issues, setIssues] = useState<LinearIssue[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [again, setAgain] = useState(0)
  const [target, setTarget] = useState('')
  const [sent, setSent] = useState<string[]>([])
  const session = sessions.find(s => s.id === target) ?? pickSession(sessions, null)

  useEffect(() => {
    // A filter changed before the last list came back: that late answer is for the old filter.
    let stale = false
    setLoading(true)
    void window.ide.linearList(filter).then(reply => {
      if (stale) return
      setIssues(reply.issues)
      setError(reply.error ?? '')
      setLoading(false)
    })
    return () => {
      stale = true
    }
  }, [filter, again])

  const send = async (issue: LinearIssue) => {
    if (!session) return
    const reply = await window.ide.send(session.id, linearPrompt(issue), 'Linear', '')
    if (!reply.ok) return toast(t('linear.sendFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    setSent(list => [...list, issue.identifier ?? issue.id ?? ''])
    toast(t('linear.sent', { id: issue.identifier ?? '', session: sessionLabel(session) }))
  }

  return (
    <Page title={t('linear.title')} lead={t('linear.intro')}>
      <div className="section-head">
        <Segmented<Filter> label={t('linear.filter')} value={filter} onChange={setFilter} items={FILTERS.map(([key, label]) => ({ key, label: t(label) }))} />
        {session && <SessionPicker sessions={sessions} value={session} onChange={setTarget} />}
      </div>
      {!session && <Notice tone="info">{t('linear.noSession')}</Notice>}
      {error ? (
        <Notice
          tone="error"
          title={t('linear.error')}
          action={
            <Button size="sm" onClick={() => setAgain(n => n + 1)}>
              {t('common.retry')}
            </Button>
          }
        >
          {error}
        </Notice>
      ) : issues.length === 0 ? (
        <EmptyState>{t(loading ? 'common.loading' : 'linear.empty')}</EmptyState>
      ) : (
        <ul className="lines" aria-busy={loading}>
          {issues.map(issue => {
            const key = issue.identifier ?? issue.id ?? ''
            const done = sent.includes(key)
            return (
              <li key={key} className="line">
                <div className="line-main">
                  <span className="line-text">
                    <span className="line-title">{issue.title}</span>
                    <span className="line-about">{listed([issue.identifier, nameOf(issue.state), nameOf(issue.team), nameOf(issue.assignee)])}</span>
                  </span>
                </div>
                <Button size="sm" disabled={!session || done} onClick={() => void send(issue)}>
                  {t(done ? 'linear.sentShort' : 'linear.send')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </Page>
  )
}
