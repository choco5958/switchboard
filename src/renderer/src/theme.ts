// Themes: one CSS file per theme under ./themes plus one line in THEMES. Every file there is
// bundled; data-theme on <html> picks the active one. See DESIGN_SYSTEM.md at the repo root.
// The base sheet goes first so that a theme rule wins any tie with a base rule of equal specificity.
import './fonts.css'
import './styles.css'
import './theme-files'
import { tOr } from '../../shared/i18n'

export type Theme = { id: string; label: string }

export const THEMES: Theme[] = [
  { id: 'a3', label: '어둡게' },
  { id: 'a3light', label: '밝게' },
  { id: 'a4', label: '모험 일지' },
  { id: 'crt', label: '인광 터미널' },
  { id: 'dotpico', label: '도트 픽셀' },
  { id: 'metro', label: '지하철 노선도' },
  { id: 'pcb', label: '회로 기판' },
  { id: 'tuimod', label: '요즘 터미널' },
  { id: 'tvision', label: '파란 도스 창' },
  // Popular editor colour schemes.
  { id: 'dracula', label: '드라큘라' },
  { id: 'nord', label: '노르드' },
  { id: 'solarizeddark', label: '솔라라이즈드 (어두움)' },
  { id: 'solarizedlight', label: '솔라라이즈드 (밝음)' },
  { id: 'githublight', label: 'GitHub 밝음' },
]

export const DEFAULT_THEME = 'a3'
export const DEFAULT_LIGHT = 'a3light'
// Nothing saved, or a theme that is gone: the default theme, in the light or the dark the system is in.
export const SYSTEM = 'system'

const DARK_QUERY = '(prefers-color-scheme: dark)'
const matches = () => (typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null)

export const systemDark = (): boolean => matches()?.matches ?? true

export function watchSystemDark(changed: (dark: boolean) => void): () => void {
  const query = matches()
  if (!query) return () => undefined
  const tell = () => changed(query.matches)
  query.addEventListener('change', tell)
  return () => query.removeEventListener('change', tell)
}

// What the settings hold: one theme, or following the system.
export function themeChoice(saved: unknown): string {
  return THEMES.some(theme => theme.id === saved) ? (saved as string) : SYSTEM
}

// The theme to draw for it.
export function themeOf(saved: unknown, dark = systemDark()): string {
  const choice = themeChoice(saved)
  return choice === SYSTEM ? (dark ? DEFAULT_THEME : DEFAULT_LIGHT) : choice
}

// Feature area: UI language. A theme without a dictionary key yet shows its Korean label.
export function themeLabel(theme: Theme): string {
  return tOr(`theme.${theme.id}`, theme.label)
}

const LAST_KEY = 'switchboard:theme'

// Shows a theme, and keeps its name for the next start, which draws before the settings are read.
export function applyTheme(theme: string): void {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(LAST_KEY, theme)
  } catch {
    // per-viewer convenience only
  }
}

export function lastTheme(): string {
  try {
    const kept = localStorage.getItem(LAST_KEY)
    return kept ? themeOf(kept) : themeOf(undefined)
  } catch {
    return themeOf(undefined)
  }
}
