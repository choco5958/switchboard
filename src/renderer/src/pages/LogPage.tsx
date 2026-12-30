import { useState } from 'react'
import type { LogEvent, Task } from '../../../shared/types'
import { LogLines } from '../parts'
import type { AgentTag } from '../../../shared/agents'
import { eventKindLabel, t } from '../../../shared/i18n'
import { Input } from '../ui'

// What every session did, the newest first.
export function LogPage({ events, tasks, agents }: { events: LogEvent[]; tasks: Task[]; agents?: Record<string, AgentTag> }) {
  const [filter, setFilter] = useState('')
  const wanted = filter.normalize('NFC').toLowerCase().trim()
  const shown = [...events].reverse().filter(e => !wanted || `${e.task_title} ${e.project} ${eventKindLabel(e.kind)} ${e.text}`.normalize('NFC').toLowerCase().includes(wanted))
  return (
    <>
      <Input type="search" aria-label={t('log.filter')} placeholder={t('log.filter')} value={filter} onChange={e => setFilter(e.target.value)} />
      <LogLines events={shown} tasks={tasks} agents={agents} empty={t(filter ? 'log.noMatch' : 'log.empty')} />
    </>
  )
}
