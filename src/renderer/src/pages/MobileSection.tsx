import { useCallback, useEffect, useState } from 'react'
import qrcode from 'qrcode-generator'
import { agoText, listed, t } from '../../../shared/i18n'
import { Icon } from '../Icons'
import { useToast } from '../parts'
import { Button, Choices, Confirm, Input, MenuItem, More, Notice, Picker, SettingGroup, SettingRow, Switch } from '../ui'

// Settings: phones that open the bridge's phone page (bridge/mobile.ts). Each phone is paired
// with a QR code that carries its own key; the bridge never hands the key out again, so the
// code is shown once. The bridge is told which address the QR code links to: a key that goes
// out in a plain HTTP link may not allow or write later, so one shown key never moves to
// another address (changing the address hides it).

type Address = { address: string; kind: 'name' | 'lan' | 'tailscale' | 'https'; url: string }
type Device = { id: number; name: string; created_at: number; last_seen: number | null; strong: boolean; code: boolean; typing: boolean }
type Tailscale = { installed: boolean; domain: string; served: boolean; busy: boolean; funnel: boolean; funnelAllowed: boolean; funnelLink: string }
type Status = { enabled: boolean; listening: boolean; port: number; error: string; lan: boolean; addresses: Address[]; devices: Device[]; tailscale: Tailscale }

// The link the QR code holds: the key is in the fragment, which the browser never sends.
export function pairLink(base: string, id: number, key: string): string {
  return `${base}/#pair=${id}.${key}`
}

const KIND_LABEL = { name: 'mobile.name', https: 'mobile.https', tailscale: 'mobile.tailscale' } as const
const TAILSCALE_GET = 'https://tailscale.com/download'
const TAILSCALE_DNS = 'https://login.tailscale.com/admin/dns'

// Text with its https links made clickable (they open in the person's browser).
function LinkedText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(https:\/\/[^\s)]+)/)
  return (
    <p className={className}>
      {parts.map((part, i) =>
        /^https:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  )
}

function QrCode({ text }: { text: string }) {
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  const size = code.getModuleCount()
  const cells: string[] = []
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (code.isDark(row, col)) cells.push(`M${col + 4},${row + 4}h1v1h-1z`)
  return (
    <svg className="mobile-qr" viewBox={`0 0 ${size + 8} ${size + 8}`} role="img" aria-label="QR">
      <rect width={size + 8} height={size + 8} fill="#fff" />
      <path d={cells.join('')} fill="#000" />
    </svg>
  )
}

// Where the phone is used, which decides the address its QR code links to. `wifi`: this network's
// own addresses, nothing to install, and less allowed from the phone. `anywhere`: Tailscale's HTTPS
// address, for everything.
type Where = 'wifi' | 'anywhere'

export function MobileSection() {
  const toast = useToast()
  const [status, setStatus] = useState<Status | null>(null)
  const [picked, setPicked] = useState<Where | null>(null)
  const [address, setAddress] = useState('')
  const [name, setName] = useState('')
  // `url`: the address this key was paired for, the only one its QR code may link to.
  const [shown, setShown] = useState<{ id: number; key: string; code: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  // A Tailscale failure, kept on screen: its text often names a page to open.
  const [tailscaleError, setTailscaleError] = useState('')
  const [revoking, setRevoking] = useState<Device | null>(null)
  const [allowing, setAllowing] = useState<Device | null>(null)

  const settingUp = picked === 'anywhere' && status !== null && !status.tailscale.domain

  const load = useCallback(async () => {
    const reply = await window.ide.bridge('GET', '/mobile')
    if (reply.ok) {
      setStatus(reply.json as unknown as Status)
      setLoadError('')
    } else setLoadError(String(reply.json.error ?? reply.status))
  }, [])
  useEffect(() => {
    void load()
    // Last seen times change without an event. While the person sets Tailscale up elsewhere, each
    // step shows as done soon after it is.
    const timer = setInterval(() => void load(), settingUp ? 3000 : 15_000)
    const off = window.ide.onChange(event => event.type === 'mobile' && void load())
    return () => {
      clearInterval(timer)
      off()
    }
  }, [load, settingUp])

  // The way already on, else the one that needs nothing installed.
  const where: Where = picked ?? (status?.tailscale.served ? 'anywhere' : 'wifi')
  const addresses = status?.addresses.filter(a => (a.kind === 'https') === (where === 'anywhere')) ?? []
  const chosen = addresses.find(a => a.address === address) ?? addresses[0]
  // Another address picked (or the list changed under the QR code): that key stays with its own.
  useEffect(() => {
    if (shown && chosen?.url !== shown.url) setShown(null)
  }, [shown, chosen?.url])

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
        {t('mobile.loadFailed', { error: loadError })}
      </Notice>
    ) : (
      <p className="quiet">{t('common.loading')}</p>
    )
  const showing = shown && chosen && shown.url === chosen.url ? shown : null
  // The code goes once it is used, its phone comes with the QR code, or ten minutes pass.
  const codeOpen = showing ? (status.devices.find(d => d.id === showing.id)?.code ?? false) : false
  const setTailscale = async (body: { on: boolean; funnel?: boolean }) => {
    setBusy(true)
    const reply = await window.ide.bridge('POST', '/mobile/tailscale', body)
    setBusy(false)
    if (reply.ok) {
      setStatus(reply.json as unknown as Status)
      setTailscaleError('')
    } else setTailscaleError(String(reply.json.error ?? reply.status))
  }
  const setLan = async (lan: boolean) => {
    const reply = await post('/mobile', { lan })
    if (reply.ok) setStatus(reply.json as unknown as Status)
  }
  const toggle = async () => {
    const on = !status.enabled
    const reply = await post('/mobile', { enabled: on })
    if (reply.ok) setStatus(s => (s ? { ...s, ...(reply.json as unknown as Status) } : s))
    if (!on) setShown(null)
  }
  const pair = async () => {
    if (!chosen) return
    const reply = await post('/mobile/pair', { name: name.trim(), kind: chosen.kind })
    if (!reply.ok) return
    // The new phone in the list first, so its open code shows.
    await load()
    setAddress(chosen.address)
    setShown({ ...(reply.json as unknown as { id: number; key: string; code: string }), url: chosen.url })
    setName('')
  }
  const revoke = async (device: Device) => {
    const reply = await post(`/mobile/devices/${device.id}/revoke`)
    await load()
    if (reply.ok) toast(t('mobile.revokedDone', { name: device.name }))
  }
  const setTyping = async (device: Device, on: boolean) => {
    const reply = await post(`/mobile/devices/${device.id}/typing`, { on })
    await load()
    if (reply.ok && on) toast(t('mobile.typingNow'))
  }
  const kindLabel = (a: Address) => (a.kind === 'lan' ? undefined : t(a.kind === 'https' && status.tailscale.funnel ? 'mobile.httpsFunnel' : KIND_LABEL[a.kind]))
  const { tailscale } = status

  return (
    <>
      {revoking && (
        <Confirm title={t('mobile.revokeAsk')} action={t('mobile.revoke')} onConfirm={() => void revoke(revoking)} onClose={() => setRevoking(null)}>
          <p>
            <b>{revoking.name}</b>
          </p>
          <p>{t('mobile.revokeBody')}</p>
        </Confirm>
      )}
      {allowing && (
        <Confirm title={t('mobile.typingAsk')} action={t('mobile.typingAllow')} onConfirm={() => void setTyping(allowing, true)} onClose={() => setAllowing(null)}>
          <p>
            <b>{allowing.name}</b>
          </p>
          <p>{t('mobile.typingBody')}</p>
        </Confirm>
      )}
      <SettingGroup>
        <SettingRow title={t('mobile.enable')} hint={status.enabled && !status.listening && status.error ? <span className="error">{t('mobile.error', { error: status.error })}</span> : undefined}>
          <Switch checked={status.enabled} disabled={busy} label={t('mobile.enable')} onChange={() => void toggle()} />
        </SettingRow>
      </SettingGroup>

      {status.enabled && status.listening && (
        <SettingGroup title={t('mobile.where')}>
          <Choices<Where>
            label={t('mobile.where')}
            value={where}
            onChange={next => {
              setPicked(next)
              setShown(null)
            }}
            items={[
              { key: 'wifi', label: t('mobile.whereWifi'), hint: t('mobile.whereWifiHint') },
              { key: 'anywhere', label: t('mobile.whereAny'), hint: t('mobile.whereAnyHint') },
            ]}
          />
        </SettingGroup>
      )}

      {status.enabled && status.listening && (
        <SettingGroup title={t('mobile.pairTitle')}>
          {where === 'wifi' && (
            <SettingRow title={t('mobile.lan')} hint={t(status.lan ? 'mobile.firewall' : 'mobile.lanHint')}>
              <Switch checked={status.lan} disabled={busy} label={t('mobile.lan')} onChange={() => void setLan(!status.lan)} />
            </SettingRow>
          )}
          {where === 'anywhere' && (
            <>
              <SettingRow
                title={t('mobile.step1')}
                hint={tailscale.domain ? t('mobile.step1Done', { name: tailscale.domain }) : t(tailscale.installed ? 'mobile.tailscaleLogin' : 'mobile.outside')}
              >
                {tailscale.domain ? (
                  <Icon name="check" />
                ) : (
                  <Button size="sm" onClick={() => window.open(tailscale.installed ? TAILSCALE_DNS : TAILSCALE_GET)}>
                    {t(tailscale.installed ? 'mobile.tailscaleAdmin' : 'mobile.tailscaleGet')}
                  </Button>
                )}
              </SettingRow>
              <SettingRow title={t('mobile.step2')} hint={t(!tailscale.served && tailscale.busy ? 'mobile.tailscaleBusy' : 'mobile.tailscaleHint')}>
                <Switch
                  checked={tailscale.served}
                  disabled={busy || !tailscale.domain || (!tailscale.served && tailscale.busy)}
                  label={t('mobile.step2')}
                  onChange={() => void setTailscale({ on: !tailscale.served })}
                />
              </SettingRow>
              <SettingRow title={t('mobile.step3')} hint={t(tailscale.funnel ? 'mobile.step3Skip' : 'mobile.step3Hint')} />
              {tailscale.served && (
                <SettingRow
                  title={t('mobile.funnel')}
                  hint={
                    <>
                      {t(tailscale.funnel ? 'mobile.funnelOnNote' : 'mobile.funnelHint')}
                      {!tailscale.funnelAllowed && !tailscale.funnel && (
                        <>
                          {' '}
                          {t('mobile.funnelAllowFirst')}{' '}
                          <a href={tailscale.funnelLink} target="_blank" rel="noreferrer">
                            {t('mobile.funnelAllow')}
                          </a>
                        </>
                      )}
                    </>
                  }
                >
                  <Switch checked={tailscale.funnel} disabled={busy} label={t('mobile.funnel')} onChange={() => void setTailscale({ on: true, funnel: !tailscale.funnel })} />
                </SettingRow>
              )}
              <SettingRow title={t('mobile.step4')} hint={t(tailscale.served ? 'mobile.step4Hint' : 'mobile.step4Wait')} />
            </>
          )}
          {where === 'anywhere' && tailscaleError && (
            <div className="setting-block">
              <LinkedText className="error" text={tailscaleError} />
            </div>
          )}
          {where === 'wifi' && status.lan && addresses.length === 0 && (
            <div className="setting-block">
              <p>{t('mobile.noAddress')}</p>
            </div>
          )}
          {chosen && (
            <div className="setting-block">
              {addresses.length > 1 && (
                <div className="form-row">
                  <span>{t('mobile.address')}</span>
                  <Picker label={t('mobile.address')} value={chosen.address}>
                    {addresses.map(a => (
                      <MenuItem key={a.url} checked={a.address === chosen.address} hint={kindLabel(a)} onSelect={() => setAddress(a.address)}>
                        {a.address}
                      </MenuItem>
                    ))}
                  </Picker>
                </div>
              )}
              {chosen.kind === 'name' && <p className="quiet small">{t('mobile.nameHint')}</p>}
              {showing ? (
                <div className="mobile-shown">
                  <QrCode text={pairLink(showing.url, showing.id, showing.key)} />
                  <div>
                    <p>{t('mobile.scan')}</p>
                    {showing.code && codeOpen && <p className="quiet small">{t('mobile.code', { code: `${showing.code.slice(0, 4)}-${showing.code.slice(4)}` })}</p>}
                    {showing.code && !codeOpen && <p className="quiet small">{t('mobile.codeGone')}</p>}
                    <Button onClick={() => setShown(null)}>{t('mobile.done')}</Button>
                  </div>
                </div>
              ) : (
                <form
                  className="mobile-add actions"
                  onSubmit={event => {
                    event.preventDefault()
                    void pair()
                  }}
                >
                  <Input placeholder={t('mobile.namePlaceholder')} aria-label={t('mobile.deviceName')} value={name} maxLength={60} onChange={e => setName(e.target.value)} />
                  <Button type="submit" variant="primary" disabled={busy}>
                    {t('mobile.add')}
                  </Button>
                </form>
              )}
              {chosen.kind !== 'https' && (
                <p className="quiet small">
                  {t('mobile.strongNote')}
                  <More>{t('mobile.strongNoteMore')}</More>
                </p>
              )}
            </div>
          )}
        </SettingGroup>
      )}

      {(status.enabled || status.devices.length > 0) && (
        <SettingGroup title={t('mobile.devices')}>
          {status.devices.length === 0 && <SettingRow title={t('mobile.noDevices')} className="quiet" />}
          {status.devices.map(d => (
            <SettingRow
              key={d.id}
              title={d.name}
              hint={listed([d.last_seen ? t('mobile.lastSeen', { time: agoText(Date.now() - d.last_seen) }) : t('mobile.never'), !d.strong && t('mobile.weakDevice'), d.typing && t('mobile.typingOn')])}
            >
              {d.strong && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => (d.typing ? void setTyping(d, false) : setAllowing(d))}>
                  {t(d.typing ? 'mobile.typingStop' : 'mobile.typingAllow')}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRevoking(d)}>
                {t('mobile.revoke')}
              </Button>
            </SettingRow>
          ))}
        </SettingGroup>
      )}
    </>
  )
}
