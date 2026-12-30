import type { Task } from '../../../shared/types'
import { ago, clock } from '../model'
import { listed, t } from '../../../shared/i18n'
import { Button, EmptyState } from '../ui'

// Tasks put away once they were done, with what came of them.
export function ArchivePage({ archived, onRestore }: { archived: Task[]; onRestore: (id: number) => void }) {
  if (archived.length === 0) return <EmptyState>{t('archive.empty')}</EmptyState>
  return (
    <ul className="lines">
      {archived.map(task => (
        <li key={task.id} className="line">
          <div className="line-main">
            <span className="line-text">
              <span className="line-title">{task.title}</span>
              {task.result && <span className="line-answer">{task.result}</span>}
              <span className="line-about" title={task.archived_at ? clock(task.archived_at) : undefined}>
                {listed([task.project, task.artifact, task.archived_at && t('archive.when', { ago: ago(task.archived_at) })])}
              </span>
            </span>
          </div>
          <Button size="sm" onClick={() => onRestore(task.id)}>
            {t('sidebar.restore')}
          </Button>
        </li>
      ))}
    </ul>
  )
}
