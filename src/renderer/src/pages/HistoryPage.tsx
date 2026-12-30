import { useState } from 'react'
import type { Question } from '../../../shared/types'
import { listed, t } from '../../../shared/i18n'
import { ago, clock, optionsOf } from '../model'
import { EmptyState, Input } from '../ui'

const answerOf = (q: Question) => optionsOf(q).find(o => o.key === q.choice)?.label ?? q.choice ?? ''

// The questions answered lately, the newest first: what was asked, what was said and when.
export function HistoryPage({ questions, onOpen }: { questions: Question[]; onOpen: (id: number) => void }) {
  const [filter, setFilter] = useState('')
  const answered = questions.filter(q => q.status === 'answered').sort((a, b) => (b.answered_at ?? 0) - (a.answered_at ?? 0))
  const wanted = filter.normalize('NFC').toLowerCase().trim()
  const shown = wanted ? answered.filter(q => [q.question, answerOf(q), q.memo, q.task_title, q.project].join(' ').normalize('NFC').toLowerCase().includes(wanted)) : answered
  if (answered.length === 0) return <EmptyState>{t('history.empty')}</EmptyState>
  return (
    <>
      <Input type="search" value={filter} placeholder={t('history.search')} aria-label={t('history.search')} onChange={event => setFilter(event.target.value)} />
      {shown.length === 0 && <EmptyState>{t('history.noMatch')}</EmptyState>}
      <ul className="lines">
        {shown.map(q => (
          <li key={q.id} className="line">
            <button type="button" className="line-main" onClick={() => onOpen(q.id)}>
              <span className="line-text">
                <span className="line-title">{q.question}</span>
                <span className="line-answer">{listed([answerOf(q), q.memo])}</span>
                <span className="line-about" title={q.answered_at ? clock(q.answered_at) : undefined}>
                  {listed([q.task_title, q.project, q.answered_at && ago(q.answered_at)])}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
