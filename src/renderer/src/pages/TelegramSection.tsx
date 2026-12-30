import { useCallback, useEffect, useState } from 'react'
import { t } from '../../../shared/i18n'
import { useToast } from '../parts'
import { Button, Input, Notice, SettingGroup, SettingRow } from '../ui'

// Settings: the person's own Telegram bot for answering decisions away from the desk
// (bridge/telegram.ts). The token goes to the bridge and never comes back to this screen.

type Status = { configured: boolean; bot: string; paired: boolean; name: string; code: string }

export function TelegramSection() {
  const toast = useToast()
  const [status, setStatus] = useState<Status | null>(null)
  const [token, setToken] = useState('')
  const [pair, setPair] = useState<{ code: string; link: string } | null>(null)
  const [busy, setBusy] = useState(false)

  // A read that failed shows why and a retry (the bridge is down, or answered with an error).
  const [loadError, setLoadError] = useState('')
  const load = useCallback(async () => {
    try {
      const reply = await window.ide.bridge('GET', '/telegram')
      if (reply.ok) {
        setStatus(reply.json as unknown as Status)
        setLoadError('')
      } else setLoadError(String(reply.json.error ?? reply.status))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error))
    }
  }, [])
  useEffect(() => {
    void load()
    return window.ide.onChange(event => {
      if (event.type === 'telegram') {
        setPair(null)
        void load()
      }
    })
  }, [load])

  const post = async (path: string, body?: unknown) => {
    setBusy(true)
    const reply = await window.ide.bridge('POST', path, body)
    setBusy(false)
    if (!reply.ok) toast(String(reply.json.error ?? reply.status), 'bad')
    return reply
  }

  if (!status)
    return loadError ? (
      <Notice
        tone="error"
        action={
          <Button size="sm" onClick={() => void load()}>
            {t('common.retry')}
          </Button>
        }
      >
        {t('telegram.loadFailed', { error: loadError })}
      </Notice>
    ) : (
      <p className="quiet">{t('common.loading')}</p>
    )
  if (!status.configured)
    return (
      <SettingGroup>
        <div className="setting-block">
          <ol className="telegram-steps">
            <li>{t('telegram.step1')}</li>
            <li>{t('telegram.step2')}</li>
            <li>{t('telegram.step3')}</li>
          </ol>
          <form
            className="telegram-token"
            onSubmit={async event => {
              event.preventDefault()
              const reply = await post('/telegram/token', { token: token.trim() })
              if (reply.ok) setToken('')
              void load()
            }}
          >
            <Input type="password" autoComplete="off" aria-label={t('telegram.tokenLabel')} placeholder="123456:ABC..." value={token} onChange={e => setToken(e.target.value)} />
            <Button type="submit" variant="primary" disabled={busy || !token.trim()}>
              {t('telegram.connectBot')}
            </Button>
          </form>
        </div>
      </SettingGroup>
    )
  return (
    <SettingGroup>
      <SettingRow
        title={t('telegram.bot', { bot: status.bot ? `@${status.bot}` : '-' })}
        hint={status.paired ? t('telegram.pairedWith', { name: status.name || '-' }) : t('telegram.notPaired')}
      >
        {!status.paired && !pair && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              // A failed request answers with { error }, which post() shows; only a code is kept.
              const reply = await post('/telegram/pair')
              if (reply.ok && typeof reply.json.code === 'string') setPair(reply.json as { code: string; link: string })
            }}
          >
            {t('telegram.getCode')}
          </Button>
        )}
        {status.paired && (
          <Button disabled={busy} onClick={() => void post('/telegram/test').then(r => r.ok && toast(t('telegram.testSent')))}>
            {t('telegram.sendTest')}
          </Button>
        )}
      </SettingRow>
      {!status.paired && pair && (
        <div className="setting-block">
          <p>
            {pair.link ? (
              <>
                {t('telegram.openLink')}{' '}
                <a href={pair.link} target="_blank" rel="noreferrer">
                  {pair.link}
                </a>
              </>
            ) : (
              t('telegram.sendCode', { code: pair.code })
            )}
          </p>
        </div>
      )}
      <div className="setting-block">
        <div className="actions">
          {status.paired && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void post('/telegram/unpair')}>
              {t('telegram.unpair')}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void post('/telegram/token', { token: null }).then(() => load())}>
            {t('telegram.forget')}
          </Button>
        </div>
      </div>
    </SettingGroup>
  )
}
