import { useEffect, useState } from 'react'
import type { AgentDetect } from '../../../shared/types'
import { CLOSE_TERMINALS_KEY, CODEX_APPROVALS_KEY, GEMINI_EXTENSION_KEY, AGENTS, CUSTOM_AGENTS_KEY, PLACEHOLDERS, SHOW_OTHER_AGENTS_KEY, TRUST_FOLDERS_KEY, customAgents, showOtherAgents, trustFolders, validateCustom } from '../../../shared/agents'
import { AGENTS_FOUND } from '../Dock'
import { useToast } from '../parts'
import { InstallCommand } from '../StartBox'
import { Badge, Button, Field, Input, More, SettingGroup, SettingRow, Switch } from '../ui'
import { Icon } from '../Icons'
import { listed, t } from '../../../shared/i18n'
import { saveSetting } from '../settings'
import { BROWSER_LAN_KEY, FIND_QUESTIONS_KEY } from '../agentBrowser'
import { RiskyConfirm } from '../flows'

// Settings for agent CLIs other than Claude Code: which presets are installed, and
// the person's own entries. Saving an entry runs nothing; its dock button does.
// `part`: the CLIs (the dock, the list, the person's own) or what lets sessions reach further.
export function AgentSettings({ settings, part = 'cli' }: { settings: Record<string, unknown>; part?: 'cli' | 'safety' }) {
  const toast = useToast()
  const customs = customAgents(settings[CUSTOM_AGENTS_KEY])
  const showOthers = showOtherAgents(settings[SHOW_OTHER_AGENTS_KEY])
  const trusting = trustFolders(settings[TRUST_FOLDERS_KEY])
  const closeOnQuit = settings[CLOSE_TERMINALS_KEY] === true
  const codexApprovals = settings[CODEX_APPROVALS_KEY] === true
  const geminiExtension = settings[GEMINI_EXTENSION_KEY] === true
  const browserLan = settings[BROWSER_LAN_KEY] === true
  const findQuestions = settings[FIND_QUESTIONS_KEY] === true
  const resumeLimited = settings.resumeLimited !== false
  // null until known: where no terminal host runs (Windows), terminals always close with the app.
  const [keeps, setKeeps] = useState<boolean | null>(null)
  const [found, setFound] = useState<AgentDetect | null>(null)
  const [looking, setLooking] = useState(false)
  const [form, setForm] = useState({ name: '', command: '', mcp: '' })
  const [error, setError] = useState('')

  const look = async (force: boolean) => {
    setLooking(true)
    const result = await window.ide.detectAgents(force)
    setLooking(false)
    setFound(result)
    window.dispatchEvent(new CustomEvent(AGENTS_FOUND, { detail: result }))
  }

  useEffect(() => {
    void look(false)
    void window.ide.termKeeps().then(setKeeps, () => setKeeps(false))
  }, [])

  const save = async (list: typeof customs) => {
    const reply = await saveSetting(CUSTOM_AGENTS_KEY, list.length > 0 ? list : null)
    if (!reply.ok) toast(t('common.saveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    return reply.ok
  }

  // A switch of this screen: on writes the value, off takes it out again (or the other way round).
  const set = async (key: string, value: unknown) => {
    const reply = await saveSetting(key, value)
    if (!reply.ok) toast(t('common.saveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
  }

  // The two settings that let sessions reach past the default (a folder's own MCP servers and
  // hooks, the local network) turn on only through a second step (flows.tsx RiskyConfirm); off is one click.
  const [confirming, setConfirming] = useState<'trust' | 'lan' | null>(null)

  const add = async () => {
    const checked = validateCustom(form, customs)
    if ('error' in checked) return setError(checked.error)
    setError('')
    if (await save([...customs, checked.entry])) {
      setForm({ name: '', command: '', mcp: '' })
      toast(t('agents.added', { name: checked.entry.name }))
    }
  }

  if (part === 'safety')
    return (
      <>
        {confirming && (
          <RiskyConfirm
            title={t(confirming === 'trust' ? 'agents.trustFolders' : 'agents.browserLan')}
            onClose={() => setConfirming(null)}
            onConfirm={() => void set(confirming === 'trust' ? TRUST_FOLDERS_KEY : BROWSER_LAN_KEY, true)}
          >
            <p>{t(confirming === 'trust' ? 'risky.trustWhat' : 'risky.lanWhat')}</p>
            <p className="warn-text">{t(confirming === 'trust' ? 'risky.trustRisk' : 'risky.lanRisk')}</p>
            <p className="quiet">{t('risky.undo')}</p>
          </RiskyConfirm>
        )}
        <SettingGroup>
          <SettingRow title={t('agents.trustFolders')} hint={t('agents.trustFoldersHint')} more={t('agents.trustFoldersHintMore')}>
            <Switch checked={trusting} onChange={() => (trusting ? void set(TRUST_FOLDERS_KEY, null) : setConfirming('trust'))} label={t('agents.trustFolders')} />
          </SettingRow>
          <SettingRow title={t('agents.codexApprovals')} hint={t('agents.codexApprovalsHint')} more={t('agents.codexApprovalsHintMore')}>
            <Switch checked={codexApprovals} onChange={() => void set(CODEX_APPROVALS_KEY, codexApprovals ? null : true)} label={t('agents.codexApprovals')} />
          </SettingRow>
          <SettingRow title={t('agents.geminiExtension')} hint={t('agents.geminiExtensionHint')} more={t('agents.geminiExtensionHintMore')}>
            <Switch checked={geminiExtension} onChange={() => void set(GEMINI_EXTENSION_KEY, geminiExtension ? null : true)} label={t('agents.geminiExtension')} />
          </SettingRow>
          <SettingRow title={t('agents.browserLan')} hint={t('agents.browserLanHint')} more={t('agents.browserLanHintMore')}>
            <Switch checked={browserLan} onChange={() => (browserLan ? void set(BROWSER_LAN_KEY, null) : setConfirming('lan'))} label={t('agents.browserLan')} />
          </SettingRow>
        </SettingGroup>
      </>
    )

  // The ones on this computer first; the rest are there to be installed.
  const cards = [...AGENTS].sort((a, b) => Number(!!found?.found[b.bin]) - Number(!!found?.found[a.bin]))
  return (
    <>
      <SettingGroup title={t('agents.secCli')}>
        {cards.map(p => {
          const path = found?.found[p.bin]
          return (
            <details key={p.id} className="agent-card">
              <summary>
                <span className="setting-title">{p.label}</span>
                <span className="agent-card-tags">
                  {p.via !== 'mod' && p.mcp === null && <span>{t('agents.terminalOnly')}</span>}
                  {found === null ? (
                    <span>{t('agents.looking')}</span>
                  ) : path ? (
                    <Badge tone="good" fill="soft" title={path}>
                      {t('agents.installed')}
                    </Badge>
                  ) : (
                    <span>{t('agents.missing')}</span>
                  )}
                </span>
                <span className="agent-card-open">
                  <Icon name="chevronDown" size="sm" />
                </span>
              </summary>
              <div className="agent-card-body">
                {found !== null && !path && (
                  <div className="agent-install">
                    <InstallCommand label={p.label} command={p.install} />
                  </div>
                )}
                <p className="quiet">{p.mcp || p.via === 'mod' ? t('agents.via', { how: t(p.how) }) : t(p.how)}</p>
                <a href={p.docs} target="_blank" rel="noreferrer">
                  {t('agents.docs')}
                </a>
              </div>
            </details>
          )
        })}
        <SettingRow title={t('agents.lookAgain')} hint={t('agents.lookNote')}>
          <Button size="sm" disabled={looking} onClick={() => void look(true)}>
            {looking ? t('agents.looking') : t('agents.look')}
          </Button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title={t('agents.secDock')}>
        <SettingRow title={t('agents.findQuestions')} hint={t('agents.findQuestionsHint')} more={t('agents.findQuestionsHintMore')}>
          <Switch checked={findQuestions} onChange={() => void set(FIND_QUESTIONS_KEY, findQuestions ? null : true)} label={t('agents.findQuestions')} />
        </SettingRow>
        <SettingRow title={t('agents.resumeLimited')} hint={t('agents.resumeLimitedHint')}>
          <Switch checked={resumeLimited} onChange={() => void set('resumeLimited', resumeLimited ? false : null)} label={t('agents.resumeLimited')} />
        </SettingRow>
        <SettingRow title={t('agents.showOthers')} hint={t('agents.showOthersHint')}>
          <Switch checked={showOthers} onChange={() => void set(SHOW_OTHER_AGENTS_KEY, showOthers ? false : null)} label={t('agents.showOthers')} />
        </SettingRow>
        {keeps === true && (
          <SettingRow title={t('agents.closeOnQuit')} hint={t('agents.closeOnQuitHint')} more={t('agents.closeOnQuitHintMore')}>
            <Switch checked={closeOnQuit} onChange={() => void set(CLOSE_TERMINALS_KEY, closeOnQuit ? null : true)} label={t('agents.closeOnQuit')} />
          </SettingRow>
        )}
        {keeps === false && <SettingRow title={t('agents.closeOnQuit')} hint={t('agents.closeOnQuitOff')} />}
      </SettingGroup>

      <SettingGroup title={t('agents.customTitle')}>
        {customs.map(c => (
          <SettingRow
            key={c.id}
            title={c.name}
            hint={
              <>
                <span className="mono">{c.command}</span>
                <span className="block-line">{c.mcp === 'none' ? t('agents.customPlain') : t('agents.via', { how: c.mcp })}</span>
              </>
            }
          >
            <Button size="sm" variant="ghost" onClick={() => void save(customs.filter(o => o.id !== c.id))}>
              {t('agents.remove')}
            </Button>
          </SettingRow>
        ))}
        <details className="agent-add">
          <summary>
            <span className="setting-title">{t('agents.secAdd')}</span>
            <span className="agent-card-open">
              <Icon name="chevronDown" size="sm" />
            </span>
          </summary>
          <div className="agent-form">
            <Field label={t('agents.name')}>
              <Input placeholder={t('agents.namePlaceholder')} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={t('agents.command')}>
              <Input mono placeholder={t('agents.commandPlaceholder')} value={form.command} onChange={e => setForm({ ...form, command: e.target.value })} />
            </Field>
            <Field label={t('agents.mcp')}>
              <Input mono placeholder={t('agents.mcpPlaceholder', { example: '{server}' })} value={form.mcp} onChange={e => setForm({ ...form, mcp: e.target.value })} />
            </Field>
            <p className="quiet small">
              {t('agents.mcpHelp', { list: listed(PLACEHOLDERS.map(p => `{${p}}`)) })}
              <More>
                {t('agents.mcpHelpMore', { file: '{config_file}' })} {t('agents.llama')} {t('agents.llamaMore', { example: '{server}' })}
              </More>
            </p>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              <Button variant="primary" disabled={!form.name.trim() || !form.command.trim()} onClick={() => void add()}>
                {t('agents.add')}
              </Button>
            </div>
          </div>
        </details>
      </SettingGroup>
    </>
  )
}
