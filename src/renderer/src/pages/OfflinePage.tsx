import { t } from '../../../shared/i18n'
import { Button } from '../ui'

export type Problem = { log: string; last: string }

// Home before the app reached its background server for the first time: it says so and keeps trying.
// `problem` comes once that takes longer than a start does, with what the server last said.
export function OfflinePage({ problem }: { problem: Problem | null }) {
  return (
    <div className="home offline" role="status">
      <h1>{t(problem ? 'app.offlineLongTitle' : 'app.offlineTitle')}</h1>
      <p className="quiet">{t(problem ? 'app.offlineLong' : 'app.offline')}</p>
      {problem && <ProblemLine problem={problem} />}
    </div>
  )
}

export function ProblemLine({ problem }: { problem: Problem }) {
  return (
    <div className="offline-problem">
      {problem.last && <code>{problem.last}</code>}
      <Button size="sm" onClick={() => void window.ide.openBridgeLog()}>
        {t('app.openBridgeLog')}
      </Button>
    </div>
  )
}
