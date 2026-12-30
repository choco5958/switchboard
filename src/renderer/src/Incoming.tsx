import { useEffect, useRef, useState } from 'react'
import type { Question } from '../../shared/types'
import { t } from '../../shared/i18n'
import { sendAnswer } from './answer'
import { useToast } from './parts'
import { AskOptions } from './QuestionCard'
import { Button, IconButton } from './ui'

// A question that arrives while the person looks at something else (another session, home is
// excluded since it lists every question) comes up in the corner, answerable with one press or
// opened in its session. Questions there before the app started never pop up; "Later" puts one
// away, and it still waits in home and in its sidebar row.
export function Incoming({
  pending,
  ready,
  watching,
  quiet,
  where,
  onOpen,
}: {
  pending: Question[]
  ready: boolean // the first state has come: what is there then is not new
  watching: string | null // the session on screen: its own questions show there
  quiet: boolean // home is on screen and lists every question
  where: (q: Question) => string
  onOpen: (q: Question) => void
}) {
  const toast = useToast()
  const seen = useRef<Set<number> | null>(null)
  const [shown, setShown] = useState<Question | null>(null)

  useEffect(() => {
    if (!ready) return
    if (seen.current === null) {
      seen.current = new Set(pending.map(q => q.id))
      return
    }
    const fresh = pending.filter(q => !seen.current!.has(q.id))
    for (const q of fresh) seen.current.add(q.id)
    const latest = fresh.filter(q => q.session_id !== watching).at(-1)
    if (latest) setShown(latest)
  }, [pending, watching, ready])

  // Gone once answered elsewhere, or once the person opened its session.
  const current = !quiet && shown && pending.some(q => q.id === shown.id) && shown.session_id !== watching ? shown : null
  if (!current) return null
  return (
    <aside className="incoming" role="alertdialog" aria-label={t('incoming.label', { where: where(current) })}>
      <header className="ask-head">
        <span className="state-dot" data-state="question" aria-hidden="true" />
        <b className="ask-kind">{t('incoming.title')}</b>
        <span className="ask-from">{where(current)}</span>
        <span className="spacer" />
        <IconButton icon="close" size="sm" label={t('incoming.later')} onClick={() => setShown(null)} />
      </header>
      <h2 className="ask-title">{current.question}</h2>
      <AskOptions
        q={current}
        onPick={key => {
          sendAnswer(current.id, key, '', toast)
          setShown(null)
        }}
      />
      <footer className="ask-foot">
        <Button variant="ghost" size="sm" onClick={() => onOpen(current)}>
          {t('incoming.open')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setShown(null)}>
          {t('incoming.later')}
        </Button>
      </footer>
    </aside>
  )
}
