// The screens of the main area, besides a session's own.
export type Tab =
  | { kind: 'home' }
  | { kind: 'task'; id: number }
  | { kind: 'question'; id: number }
  | { kind: 'debug' }
  | { kind: 'routines' }
  | { kind: RecordKind }
  | { kind: 'settings' }
  | { kind: 'gallery' }
  | { kind: 'linear' }

// What is kept of the work so far, one screen with a tab for each (pages/RecordsPage.tsx).
export const RECORDS = ['sessions', 'history', 'archive', 'log'] as const
export type RecordKind = (typeof RECORDS)[number]
export const isRecord = (kind: string): kind is RecordKind => (RECORDS as readonly string[]).includes(kind)

export const HOME: Tab = { kind: 'home' }

export function tabKey(tab: Tab): string {
  return 'id' in tab ? `${tab.kind}:${tab.id}` : tab.kind
}
