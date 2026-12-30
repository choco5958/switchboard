// When each session was last on screen, kept per viewer: a session whose turn ended after that is
// marked done until the person looks at it (sessions.ts).
import { useCallback, useState } from 'react'

const SEEN_KEY = 'switchboard:seen-sessions'
// The oldest go first: a session's mark matters only while it has a row.
const KEEP = 200

export type Seen = Readonly<Record<string, number>>

export function parseSeen(saved: string | null): Seen {
  try {
    const parsed: unknown = JSON.parse(saved ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, number] => typeof e[1] === 'number'))
  } catch {
    return {}
  }
}

export function withSeen(seen: Seen, id: string, at: number): Seen {
  if ((seen[id] ?? 0) >= at) return seen
  const next = Object.entries({ ...seen, [id]: at }).sort(([, a], [, b]) => b - a)
  return Object.fromEntries(next.slice(0, KEEP))
}

export function useSeen(): { seen: Seen; look: (id: string, at: number) => void } {
  const [seen, setSeen] = useState<Seen>(() => {
    try {
      return parseSeen(localStorage.getItem(SEEN_KEY))
    } catch {
      return {}
    }
  })
  const look = useCallback((id: string, at: number) => {
    setSeen(current => {
      const next = withSeen(current, id, at)
      if (next === current) return current
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(next))
      } catch {
        // per-viewer convenience only
      }
      return next
    })
  }, [])
  return { seen, look }
}
