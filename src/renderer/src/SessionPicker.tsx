import type { Session } from '../../shared/types'
import { sessionName } from '../../shared/sessionName'
import { t } from '../../shared/i18n'
import { MenuItem, Picker } from './ui'

// What a session is called where one is picked to send to.
export const sessionLabel = (session: Session): string => sessionName(session) || session.project

// Which session gets what is sent from this screen: a comment on a page, words, a Linear issue.
export function SessionPicker({ sessions, value, onChange, className }: { sessions: Session[]; value?: Session; onChange: (id: string) => void; className?: string }) {
  return (
    <Picker label={t('send.to')} named value={value && sessionLabel(value)} placeholder={t('send.noSession')} disabled={sessions.length === 0} className={className}>
      {sessions.map(session => (
        <MenuItem key={session.id} checked={session.id === value?.id} hint={sessionName(session) ? session.project : undefined} onSelect={() => onChange(session.id)}>
          {sessionLabel(session)}
        </MenuItem>
      ))}
    </Picker>
  )
}
