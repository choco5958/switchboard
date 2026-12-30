import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { t, type Key } from '../../../shared/i18n'
import { useToast } from '../parts'
import { Icon } from '../Icons'
import { Button, Input, Notice, Segmented, SettingGroup, SettingRow } from '../ui'

// Settings: the person's own bot in Telegram, Discord or Slack for answering decisions away from
// the desk (bridge/chat.ts). The tokens go to the bridge and never come back to this screen.

type Status = { configured: boolean; bot: string; paired: boolean; name: string; link?: string; invite?: string; problem?: string }
type Service = 'telegram' | 'discord' | 'slack'

const DISCORD_PAGE = 'https://discord.com/developers/applications'
const SERVICES: { key: Service; label: string; steps: Key[]; fields: { key: 'token' | 'app'; label: Key; example: string }[] }[] = [
  { key: 'telegram', label: 'Telegram', steps: ['telegram.step1', 'telegram.step2', 'telegram.step3'], fields: [{ key: 'token', label: 'telegram.tokenLabel', example: '123456:ABC...' }] },
  { key: 'discord', label: 'Discord', steps: ['chat.discordStep1', 'chat.discordStep2'], fields: [{ key: 'token', label: 'telegram.tokenLabel', example: 'MTIz....' }] },
  { key: 'slack', label: 'Slack', steps: ['chat.slackStep1', 'chat.slackStep2', 'chat.slackStep3'], fields: [{ key: 'token', label: 'chat.slackBotToken', example: 'xoxb-...' }, { key: 'app', label: 'chat.slackAppToken', example: 'xapp-...' }] },
]

export function MessengerSection() {
  const [picked, setPicked] = useState<Service | null>(null)
  const [statuses, setStatuses] = useState<Partial<Record<Service, Status>>>({})
  // A read that failed shows why and a retry (the bridge is down, or answered with an error).
  const [errors, setErrors] = useState<Partial<Record<Service, string>>>({})
  const load = useCallback(async (service: Service) => {
    const failed = (error: string) => setErrors(all => ({ ...all, [service]: error }))
    try {
      const reply = await window.ide.bridge('GET', `/${service}`)
      if (!reply.ok) return failed(String(reply.json.error ?? reply.status))
      setStatuses(all => ({ ...all, [service]: reply.json as unknown as Status }))
      failed('')
    } catch (error) {
      failed(error instanceof Error ? error.message : String(error))
    }
  }, [])
  useEffect(() => {
    for (const one of SERVICES) void load(one.key)
    return window.ide.onChange(event => {
      const one = SERVICES.find(s => s.key === event.type)
      if (one) void load(one.key)
    })
  }, [load])

  // Opens on the one already in use; decided once, when all three have answered.
  const known = SERVICES.every(one => statuses[one.key] || errors[one.key])
  if (!known) return <p className="quiet">{t('common.loading')}</p>
  const now = picked ?? SERVICES.find(one => statuses[one.key]?.paired)?.key ?? SERVICES.find(one => statuses[one.key]?.configured)?.key ?? 'telegram'
  const service = SERVICES.find(one => one.key === now)!
  const status = statuses[now]
  const error = errors[now]
  return (
    <>
      <Segmented
        label={t('chat.pick')}
        className="messenger-pick"
        value={now}
        onChange={setPicked}
        items={SERVICES.map(one => ({
          key: one.key,
          label: statuses[one.key]?.paired ? (
            <>
              {one.label}
              <Icon name="check" size="sm" />
              <span className="sr-only">{t('chat.linked')}</span>
            </>
          ) : (
            one.label
          ),
        }))}
      />
      {error ? (
        <Notice
          tone="error"
          action={
            <Button size="sm" onClick={() => void load(now)}>
              {t('common.retry')}
            </Button>
          }
        >
          {t('chat.loadFailed', { name: service.label, error })}
        </Notice>
      ) : (
        status && <Messenger key={now} service={service} status={status} reload={() => load(now)} />
      )}
    </>
  )
}

function Outside({ href, children, main }: { href: string; children: ReactNode; main?: boolean }) {
  return (
    <a className={`btn${main ? ' btn-primary' : ''}`} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

function Messenger({ service, status, reload }: { service: (typeof SERVICES)[number]; status: Status; reload: () => Promise<void> }) {
  const toast = useToast()
  const [values, setValues] = useState<{ token: string; app: string }>({ token: '', app: '' })
  const [pair, setPair] = useState<{ code: string; link: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const path = `/${service.key}`

  const post = async (what: string, body?: unknown) => {
    setBusy(true)
    const reply = await window.ide.bridge('POST', `${path}/${what}`, body)
    setBusy(false)
    if (!reply.ok) toast(String(reply.json.error ?? reply.status), 'bad')
    return reply
  }

  if (!status.configured)
    return (
      <SettingGroup>
        <div className="setting-block">
          <ol className="telegram-steps">
            {service.steps.map(step => (
              <li key={step}>{t(step)}</li>
            ))}
          </ol>
          {service.key === 'discord' && (
            <div className="actions">
              <Outside href={DISCORD_PAGE}>{t('chat.discordOpen')}</Outside>
            </div>
          )}
          {service.key === 'slack' && status.invite && (
            <div className="actions">
              <Outside href={status.invite}>{t('chat.slackOpen')}</Outside>
            </div>
          )}
          <form
            className="telegram-token"
            onSubmit={async event => {
              event.preventDefault()
              const reply = await post('token', { token: values.token.trim(), app: values.app.trim() })
              if (reply.ok) setValues({ token: '', app: '' })
              void reload()
            }}
          >
            {service.fields.map(field => (
              <Input
                key={field.key}
                type="password"
                autoComplete="off"
                aria-label={t(field.label)}
                placeholder={service.fields.length > 1 ? t(field.label) : field.example}
                value={values[field.key]}
                onChange={e => setValues({ ...values, [field.key]: e.target.value })}
              />
            ))}
            <Button type="submit" variant="primary" disabled={busy || service.fields.some(field => !values[field.key].trim())}>
              {t('telegram.connectBot')}
            </Button>
          </form>
        </div>
      </SettingGroup>
    )
  const waiting = !status.paired ? pair : null
  return (
    <>
      {status.problem && <Notice tone="error">{status.problem}</Notice>}
      <SettingGroup>
        {service.key === 'discord' && !status.paired && status.invite && (
          <SettingRow title={t('chat.discordInvite')} hint={t('chat.discordInviteHint')}>
            <Outside href={status.invite}>{t('chat.discordInvite')}</Outside>
          </SettingRow>
        )}
        <SettingRow
          title={t('telegram.bot', { bot: status.bot ? `@${status.bot}` : '-' })}
          hint={status.paired ? t(service.key === 'slack' ? 'chat.slackWorkspace' : 'telegram.pairedWith', { name: status.name || '-' }) : t('telegram.notPaired')}
        >
          {!status.paired && !pair && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                // A failed request answers with { error }, which post() shows; only a code is kept.
                const reply = await post('pair')
                if (reply.ok && typeof reply.json.code === 'string') setPair(reply.json as { code: string; link: string })
              }}
            >
              {t('telegram.getCode')}
            </Button>
          )}
          {status.paired && (
            <Button disabled={busy} onClick={() => void post('test').then(r => r.ok && toast(t('telegram.testSent')))}>
              {t('telegram.sendTest')}
            </Button>
          )}
        </SettingRow>
        {waiting && service.key === 'telegram' && (
          <div className="setting-block">
            <p>
              {waiting.link ? (
                <>
                  {t('telegram.openLink')}{' '}
                  <a href={waiting.link} target="_blank" rel="noreferrer">
                    {waiting.link}
                  </a>
                </>
              ) : (
                t('telegram.sendCode', { code: waiting.code })
              )}
            </p>
          </div>
        )}
        {waiting && service.key !== 'telegram' && (
          <div className="setting-block">
            <p>{t(service.key === 'slack' ? 'chat.slackSend' : 'chat.discordSend')}</p>
            <div className="actions messenger-code">
              <code>{waiting.code}</code>
              <Button size="sm" onClick={() => void navigator.clipboard.writeText(waiting.code).then(() => toast(t('chat.copied')))}>
                {t('chat.copyCode')}
              </Button>
              {waiting.link && <Outside href={waiting.link}>{t('chat.openBot')}</Outside>}
            </div>
          </div>
        )}
        <div className="setting-block">
          <div className="actions">
            {status.paired && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void post('unpair')}>
                {t('telegram.unpair')}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void post('token', { token: null }).then(() => reload())}>
              {t('telegram.forget')}
            </Button>
          </div>
        </div>
      </SettingGroup>
    </>
  )
}
