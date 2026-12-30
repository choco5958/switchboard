import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_LIGHT, DEFAULT_THEME, SYSTEM, THEMES, themeChoice, themeLabel } from '../theme'
import { LANGS, isLang, resolveLang, t, type Key } from '../../../shared/i18n'
import { useToast } from '../parts'
import { AgentSettings } from './AgentSettings'
import { AccountsSection } from './AccountsSection'
import { TelegramSection } from './TelegramSection'
import { MobileSection } from './MobileSection'
import { UpdateSection } from './UpdateSection'
import { saveSetting } from '../settings'
import { DECISION_KEYS_KEY } from '../QuestionCard'
import { ShortcutList } from '../flows'
import { WorkFoldersSection } from '../WorkFolders'
import { WORK_FOLDERS_KEY, workFolders } from '../../../shared/workFolders'
import { Button, Choices, Fold, More, SettingGroup, SettingRow, Switch, cx } from '../ui'
import { Icon } from '../Icons'

// The settings screen: a menu of sections in groups (with a search) where the sidebar was, and the
// one section picked beside it, its title and what it is for above its rows.
export type SettingsSection = { id: string; title: Key; hint?: Key; more?: Key; words: Key[] }
export type SettingsGroup = { title: Key; sections: SettingsSection[] }

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    title: 'settings.groupLook',
    sections: [
      { id: 'settings-theme', title: 'settings.theme', hint: 'settings.themeHint', words: ['settings.themeSystem', 'theme.a3', 'theme.a3light', 'settings.themeMore'] },
      { id: 'settings-lang', title: 'settings.language', hint: 'settings.languageHint', words: ['settings.languageSystem'] },
    ],
  },
  {
    title: 'settings.groupAnswer',
    sections: [
      { id: 'settings-notify', title: 'settings.notify', hint: 'settings.notifyHint', words: ['settings.notifyDone', 'settings.notifyTest'] },
      { id: 'settings-telegram', title: 'telegram.title', hint: 'telegram.hint', more: 'telegram.hintMore', words: ['telegram.connectBot', 'telegram.getCode'] },
      { id: 'settings-mobile', title: 'mobile.title', hint: 'mobile.hint', more: 'mobile.hintMore', words: ['mobile.enable', 'mobile.whereWifi', 'mobile.whereAny', 'mobile.devices'] },
    ],
  },
  {
    title: 'settings.groupAgents',
    sections: [
      { id: 'settings-agents', title: 'agents.title', hint: 'agents.intro', more: 'agents.introMore', words: ['agents.showOthers', 'agents.findQuestions', 'agents.resumeLimited', 'agents.closeOnQuit', 'agents.secCli', 'agents.customTitle', 'agents.secAdd'] },
      { id: 'settings-accounts', title: 'accounts.title', hint: 'accounts.intro', more: 'accounts.introMore', words: ['accounts.add', 'accounts.active', 'accounts.login', 'accounts.default'] },
      { id: 'settings-work', title: 'work.title', hint: 'work.hint', words: ['start.apart', 'work.remove'] },
      { id: 'settings-safety', title: 'settings.safety', hint: 'settings.safetyHint', words: ['agents.trustFolders', 'agents.codexApprovals', 'agents.geminiExtension', 'agents.browserLan'] },
    ],
  },
  {
    title: 'settings.groupApp',
    sections: [
      { id: 'settings-keys', title: 'settings.keys', hint: 'settings.keysHint', words: ['settings.decisionKeysAnywhere', 'keys.new', 'keys.next', 'keys.palette'] },
      { id: 'settings-update', title: 'updates.title', hint: 'settings.updateHint', words: [] },
      { id: 'settings-dev', title: 'settings.dev', hint: 'settings.devHint', words: ['settings.devMenu'] },
    ],
  },
]

export const FIRST_SECTION = 'settings-theme'
const ALL = SETTINGS_GROUPS.flatMap(group => group.sections)

// A section that matches every word of the query in its title, its line or the names of its rows.
export function sectionMatches(section: SettingsSection, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = [section.title, section.hint, ...section.words]
    .filter((key): key is Key => !!key)
    .map(key => t(key))
    .join(' ')
    .toLowerCase()
  return words.every(word => text.includes(word))
}

// The section a link names, or the first; a name from before the safety section had its own page
// still lands where its rows are.
export function sectionOf(id: string | undefined): string {
  return ALL.some(s => s.id === id) ? id! : FIRST_SECTION
}

export function SettingsNav({ current, onPick, onBack }: { current: string; onPick: (id: string) => void; onBack: () => void }) {
  const [query, setQuery] = useState('')
  const groups = useMemo(
    () => SETTINGS_GROUPS.map(group => ({ ...group, sections: group.sections.filter(s => sectionMatches(s, query)) })).filter(group => group.sections.length > 0),
    [query],
  )
  // A search that leaves the open section out moves to the first one it found.
  useEffect(() => {
    const found = groups.flatMap(group => group.sections)
    if (found.length > 0 && !found.some(s => s.id === current)) onPick(found[0]!.id)
  }, [groups, current, onPick])
  return (
    <aside className="sidebar" aria-label={t('rail.settings')}>
      <div className="settings-nav-head">
        <Button variant="ghost" size="sm" className="settings-back" onClick={onBack}>
          <Icon name="collapse" size="sm" /> {t('settings.back')}
        </Button>
        <label className="settings-search">
          <Icon name="search" size="sm" />
          <input type="search" value={query} placeholder={t('settings.search')} aria-label={t('settings.search')} onChange={e => setQuery(e.target.value)} />
        </label>
      </div>
      <nav className="settings-nav-list">
        {groups.length === 0 && <p className="quiet small settings-nav-empty">{t('settings.noMatch')}</p>}
        {groups.map(group => (
          <div key={group.title} className="settings-nav-group">
            <h2 className="settings-nav-title">{t(group.title)}</h2>
            {group.sections.map(section => (
              <button
                key={section.id}
                type="button"
                className={cx('row side-item', section.id === current && 'on')}
                aria-current={section.id === current ? 'page' : undefined}
                onClick={() => onPick(section.id)}
              >
                <span className="side-label">{t(section.title)}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  )
}

// A section's frame: its title and what it is for, then its rows. `bands`: the body is already
// in bands of its own (SettingGroup), else it goes in one.
function Frame({ section, bands, children }: { section: SettingsSection; bands?: boolean; children: ReactNode }) {
  return (
    <section id={section.id} className="settings-pane">
      <header className="settings-pane-head">
        <h1>{t(section.title)}</h1>
        {section.hint && (
          <p>
            {t(section.hint)}
            {section.more && <More>{t(section.more)}</More>}
          </p>
        )}
      </header>
      {bands ? children : <div className="setting-band">{children}</div>}
    </section>
  )
}

// A theme as a small picture of the app: its sidebar with a lit lamp, its text, its accent. The
// picture carries data-theme, so it is drawn from that theme's own tokens.
function ThemeShot({ theme }: { theme: string }) {
  return (
    <span className="theme-shot" data-theme={theme} aria-hidden="true">
      <span className="shot-side">
        <i className="shot-lamp" />
        <i />
        <i />
      </span>
      <span className="shot-main">
        <i />
        <i />
        <i className="shot-button" />
      </span>
    </span>
  )
}

function ThemeOption({ id, label, on, onPick }: { id: string; label: string; on: boolean; onPick: (id: string) => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className="theme-option" onClick={() => onPick(id)}>
      {id === SYSTEM ? (
        <span className="shot-pair">
          <ThemeShot theme={DEFAULT_LIGHT} />
          <ThemeShot theme={DEFAULT_THEME} />
        </span>
      ) : (
        <ThemeShot theme={id} />
      )}
      <span className="theme-label">{label}</span>
    </button>
  )
}

// Whether the app says when a session is done, and a try of the computer's own notifications: a
// computer that keeps them back does so silently.
function NotifySection({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const toast = useToast()
  const [tried, setTried] = useState(false)
  const test = async () => {
    if (await window.ide.testNotice()) setTried(true)
    else toast(t('settings.notifyNone'), 'bad')
  }
  return (
    <>
      <SettingRow title={t('settings.notifyDone')} hint={t('settings.notifyDoneHint')}>
        <Switch checked={on} onChange={() => onChange(!on)} label={t('settings.notifyDone')} />
      </SettingRow>
      <SettingRow title={t('settings.notifyTest')} hint={t(tried ? 'settings.notifyTried' : 'settings.notifyTestHint')}>
        <Button onClick={() => void test()}>{t('settings.notifySend')}</Button>
      </SettingRow>
    </>
  )
}

const BASIC: string[] = [DEFAULT_LIGHT, DEFAULT_THEME]

export function SettingsPage({ section = FIRST_SECTION, settings = {}, theme }: { section?: string; settings?: Record<string, unknown>; theme?: string }) {
  const toast = useToast()
  // A setting is shown as chosen at once (settings.ts); one that could not be saved says so.
  const save = async (key: string, value: unknown) => {
    const reply = await saveSetting(key, value)
    if (!reply.ok) toast(t('common.saveFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
  }
  const choice = themeChoice(settings.theme)
  const pickTheme = (id: string) => void save('theme', id === SYSTEM ? null : id)
  const lang = resolveLang(settings.lang, navigator.language)
  const system = LANGS.find(one => one.id === resolveLang(undefined, navigator.language))!
  const keysAnywhere = settings[DECISION_KEYS_KEY] === true
  // The catalog of parts is for building the app itself; off unless asked for.
  const devMenu = settings.devMenu === true

  const shown = ALL.find(s => s.id === sectionOf(section))!
  const bands = ['settings-theme', 'settings-mobile', 'settings-telegram', 'settings-agents', 'settings-accounts', 'settings-safety', 'settings-keys'].includes(shown.id)
  const body = (): ReactNode => {
    switch (shown.id) {
      case 'settings-theme':
        return (
          <>
            <div className="theme-list theme-basic" role="radiogroup" aria-label={t('settings.theme')}>
              {[SYSTEM, ...BASIC].map(id => (
                <ThemeOption key={id} id={id} on={id === choice} label={id === SYSTEM ? t('settings.themeSystem') : themeLabel(THEMES.find(one => one.id === id)!)} onPick={pickTheme} />
              ))}
            </div>
            <Fold title={t('settings.themeMore')} open={theme !== undefined && !BASIC.includes(theme)}>
              <div className="theme-list" role="radiogroup" aria-label={t('settings.themeMore')}>
                {THEMES.filter(one => !BASIC.includes(one.id)).map(one => (
                  <ThemeOption key={one.id} id={one.id} on={one.id === choice} label={themeLabel(one)} onPick={pickTheme} />
                ))}
              </div>
            </Fold>
          </>
        )
      case 'settings-lang':
        return (
          <Choices
            label={t('settings.language')}
            value={isLang(settings.lang) ? lang : SYSTEM}
            onChange={key => void save('lang', key === SYSTEM ? null : key)}
            items={[{ key: SYSTEM as string, label: t('settings.languageSystem'), hint: system.label }, ...LANGS.map(one => ({ key: one.id as string, label: one.label, lang: one.id }))]}
          />
        )
      case 'settings-notify':
        return <NotifySection on={settings.notifyDone !== false} onChange={on => void save('notifyDone', on ? null : false)} />
      case 'settings-telegram':
        return <TelegramSection />
      case 'settings-mobile':
        return <MobileSection />
      case 'settings-agents':
        return <AgentSettings settings={settings} part="cli" />
      case 'settings-safety':
        return <AgentSettings settings={settings} part="safety" />
      case 'settings-work':
        return <WorkFoldersSection folders={workFolders(settings[WORK_FOLDERS_KEY])} />
      case 'settings-accounts':
        return <AccountsSection />
      case 'settings-update':
        return <UpdateSection />
      case 'settings-keys':
        return (
          <>
            <SettingGroup>
              <SettingRow title={t('settings.decisionKeysAnywhere')} hint={t('settings.decisionKeysAnywhereHint')}>
                <Switch checked={keysAnywhere} onChange={() => void save(DECISION_KEYS_KEY, keysAnywhere ? null : true)} label={t('settings.decisionKeysAnywhere')} />
              </SettingRow>
            </SettingGroup>
            <div className="settings-keys">
              <ShortcutList keysAnywhere={keysAnywhere} />
            </div>
          </>
        )
      case 'settings-dev':
        return (
          <SettingRow title={t('settings.devMenu')} hint={t('settings.devMenuHint')}>
            <Switch checked={devMenu} onChange={() => void save('devMenu', devMenu ? null : true)} label={t('settings.devMenu')} />
          </SettingRow>
        )
      default:
        return null
    }
  }
  return (
    <div className="settings-screen">
      <Frame section={shown} bands={bands}>
        {body()}
      </Frame>
    </div>
  )
}
