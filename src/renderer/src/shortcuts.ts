import type { Key } from '../../shared/i18n'

// The app's keyboard shortcuts, for the help dialog (? or ⌘/). Each entry names the file whose
// handler takes the key and a piece of that handler's code (`needle`); shortcuts.test.ts reads
// the file and fails when the handler is gone, so the list cannot drift from what the keys do.

// A key typed into a field, an editable element or a dock terminal belongs to that field.
export function typingTarget(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { isContentEditable?: boolean }) | null
  if (!el || typeof el.closest !== 'function') return false
  if (el.isContentEditable) return true
  return el.closest('input, textarea, select, [contenteditable="true"], .terminal-view') !== null
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'> & { code?: string; shiftKey?: boolean }

export const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)

// The letter pressed, whatever the input source is writing (a Korean one gives ㅜ for the N key).
const letterOf = (event: KeyLike): string => (/^[\x20-\x7e]$/.test(event.key) ? event.key : (event.code ?? '').replace(/^Key/, '')).toLowerCase()

// ⌘K (Ctrl+K elsewhere) opens and closes the search palette, from anywhere.
export function isPaletteKey(event: KeyLike): boolean {
  return (event.metaKey || event.ctrlKey) && letterOf(event) === 'k'
}

// ⌘ on a Mac, from anywhere. Elsewhere it is Ctrl, which stays with a terminal that has focus:
// its program has its own use for those keys (Ctrl+J is a new line in Claude Code).
function appChord(event: KeyLike, mac: boolean): boolean {
  if (event.altKey || event.shiftKey) return false
  if (mac) return event.metaKey && !event.ctrlKey
  const el = event.target as HTMLElement | null
  return event.ctrlKey && !event.metaKey && !el?.closest?.('.terminal-view')
}
// ⌘N starts a new session, ⌘J goes to the next one that waits, ⌘1 to ⌘9 to that session of the list.
export const isNewKey = (event: KeyLike, mac = MAC) => appChord(event, mac) && letterOf(event) === 'n'
export const isNextKey = (event: KeyLike, mac = MAC) => appChord(event, mac) && letterOf(event) === 'j'
export const sessionNumber = (event: KeyLike, mac = MAC) => (appChord(event, mac) && /^[1-9]$/.test(event.key) ? Number(event.key) : 0)

// ⌘, (Ctrl+, elsewhere) opens the settings, from anywhere: where a Mac app's settings are.
export function isSettingsKey(event: KeyLike): boolean {
  return (event.metaKey || event.ctrlKey) && !event.altKey && event.key === ','
}

// ⌘/ (Ctrl+/) from anywhere; ? only outside a text field, where it would be a typed character.
export function isHelpKey(event: KeyLike): boolean {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key === '/') return true
  return event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey && !typingTarget(event.target)
}

export type Shortcut = { keys: string[]; label: Key; source: string; needle: string }
export type ShortcutGroup = { title: Key; note?: Key; items: Shortcut[] }

// mod: '⌘' on a Mac, 'Ctrl' elsewhere; alt likewise ('⌥', 'Alt').
export function shortcutGroups(mac: boolean, decisionKeysAnywhere: boolean): ShortcutGroup[] {
  const mod = mac ? '⌘' : 'Ctrl'
  const alt = mac ? '⌥' : 'Alt'
  const chord = (...keys: string[]) => keys.join(mac ? '' : '+')
  return [
    {
      title: 'keys.groupApp',
      items: [
        { keys: [chord(mod, 'N')], label: 'keys.new', source: 'App.tsx', needle: 'isNewKey(event)' },
        { keys: [chord(mod, 'J')], label: 'keys.next', source: 'App.tsx', needle: 'isNextKey(event)' },
        { keys: [chord(mod, '1~9')], label: 'keys.session', source: 'App.tsx', needle: 'sessionNumber(event)' },
        { keys: [chord(mod, 'K')], label: 'keys.palette', source: 'App.tsx', needle: 'isPaletteKey(event)' },
        { keys: [chord(mod, ',')], label: 'keys.settings', source: 'App.tsx', needle: 'isSettingsKey(event)' },
        { keys: ['?', chord(mod, '/')], label: 'keys.help', source: 'App.tsx', needle: 'isHelpKey(event)' },
        { keys: ['Esc'], label: 'keys.close', source: 'ui.tsx', needle: "event.key === 'Escape'" },
      ],
    },
    {
      title: 'keys.groupDecision',
      note: decisionKeysAnywhere ? 'keys.decisionAnywhere' : 'keys.decisionFocus',
      items: [
        { keys: ['a', 'b', '1', '2'], label: 'keys.choose', source: 'model.ts', needle: "/^[1-9]$/.test(key)" },
        { keys: ['Enter'], label: 'keys.send', source: 'model.ts', needle: "key === 'Enter'" },
        { keys: ['H', 'H'], label: 'keys.hold', source: 'model.ts', needle: "lower === 'h'" },
        { keys: ['M'], label: 'keys.memo', source: 'model.ts', needle: "lower === 'm'" },
        { keys: [chord(mod, 'Enter')], label: 'keys.memoSend', source: 'QuestionCard.tsx', needle: "event.key === 'Enter' && (event.metaKey || event.ctrlKey)" },
      ],
    },
    {
      title: 'keys.groupLists',
      items: [
        { keys: ['↑', '↓', 'Enter'], label: 'keys.listMove', source: 'Palette.tsx', needle: "event.key === 'ArrowDown'" },
      ],
    },
    {
      title: 'keys.groupSidebar',
      items: [
        { keys: ['Delete'], label: 'keys.hideProject', source: 'ProjectList.tsx', needle: 'hide(p.name)' },
        { keys: [alt], label: 'keys.foldAll', source: 'ProjectList.tsx', needle: 'event.altKey ? foldAll(' },
        { keys: ['F2'], label: 'keys.renameSession', source: 'Sidebar.tsx', needle: "event.key === 'F2'" },
        { keys: ['F2'], label: 'keys.renameGroup', source: 'ProjectList.tsx', needle: "event.key === 'F2'" },
        { keys: ['Delete'], label: 'keys.removeGroup', source: 'ProjectList.tsx', needle: 'ungroup(folder)' },
      ],
    },
    {
      title: 'keys.groupBrowser',
      items: [
        { keys: [chord(alt, 'M')], label: 'keys.comment', source: 'BrowserView.tsx', needle: "event.altKey && event.code === 'KeyM'" },
        { keys: [chord(mod, 'Enter')], label: 'keys.directSend', source: 'pages/DebugPanel.tsx', needle: "event.key === 'Enter' && (event.metaKey || event.ctrlKey)" },
      ],
    },
  ]
}
