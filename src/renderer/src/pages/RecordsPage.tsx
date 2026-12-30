import type { BridgeState } from '../../../shared/types'
import type { AgentTag } from '../../../shared/agents'
import { t, type Key } from '../../../shared/i18n'
import { RECORDS, type RecordKind } from '../tabs'
import { Page, Segmented } from '../ui'
import { ArchivePage } from './ArchivePage'
import { HistoryPage } from './HistoryPage'
import { LogPage } from './LogPage'
import { SessionsPage } from './SessionsPage'

const TITLE: Record<RecordKind, Key> = { sessions: 'records.sessions', history: 'records.answers', archive: 'records.tasks', log: 'records.log' }

// What is kept of the work so far: past sessions to go on with, the questions answered, the tasks
// put away and what happened when.
export function RecordsPage({
  kind,
  state,
  tasks,
  agents,
  onPick,
  onOpenQuestion,
  onRestore,
}: {
  kind: RecordKind
  state: BridgeState
  tasks: BridgeState['tasks'] // the archived ones too, for the names in the log
  agents: Record<string, AgentTag>
  onPick: (kind: RecordKind) => void
  onOpenQuestion: (id: number) => void
  onRestore: (id: number) => void
}) {
  return (
    <Page title={t('rail.records')}>
      <Segmented label={t('rail.records')} items={RECORDS.map(one => ({ key: one, label: t(TITLE[one]) }))} value={kind} onChange={onPick} />
      {kind === 'sessions' && <SessionsPage running={state.live ?? []} />}
      {kind === 'history' && <HistoryPage questions={state.questions} onOpen={onOpenQuestion} />}
      {kind === 'archive' && <ArchivePage archived={state.archived} onRestore={onRestore} />}
      {kind === 'log' && <LogPage events={state.events} tasks={tasks} agents={agents} />}
    </Page>
  )
}
