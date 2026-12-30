// One file's patch (git, unified) as rows for the side-by-side view: the old line at the left,
// the new one at the right, and which part of a changed line is new.
export type DiffSide = { n: number; text: string; mark?: [start: number, end: number] }
export type DiffRow = { kind: 'gap' } | { kind: 'same' | 'changed'; old?: DiffSide; now?: DiffSide }

// A minified line would hold the screen up.
const WIDTH_MAX = 1000
const shown = (line: string): string => {
  const text = line.replace(/\r$/, '')
  return text.length > WIDTH_MAX ? `${text.slice(0, WIDTH_MAX)}…` : text
}

const inPair = (text: string, at: number): boolean => at > 0 && at < text.length && /[\uD800-\uDBFF]/.test(text[at - 1]!) && /[\uDC00-\uDFFF]/.test(text[at]!)

// What differs between two versions of a line: all but the start and the end they share. Nothing
// is marked when they share too little, for then the whole line is marked and points at nothing.
export function changedPart(old: string, now: string): { old: [number, number]; now: [number, number] } | null {
  const most = Math.min(old.length, now.length)
  let start = 0
  while (start < most && old[start] === now[start]) start++
  let end = 0
  while (end < most - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++
  while (inPair(old, start) || inPair(now, start)) start--
  while (end > 0 && (inPair(old, old.length - end) || inPair(now, now.length - end))) end--
  const shared = (old.slice(0, start) + old.slice(old.length - end)).replace(/\s/g, '').length
  if (shared < 0.3 * Math.min(old.replace(/\s/g, '').length, now.replace(/\s/g, '').length) || shared === 0) return null
  return { old: [start, old.length - end], now: [start, now.length - end] }
}

export function diffRows(patch: string): DiffRow[] {
  const rows: DiffRow[] = []
  let left = 0
  let right = 0
  let removed: DiffSide[] = []
  let added: DiffSide[] = []
  const settle = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      const [old, now] = [removed[i], added[i]]
      const part = old && now ? changedPart(old.text, now.text) : null
      if (part && old && now) {
        if (part.old[1] > part.old[0]) old.mark = part.old
        if (part.now[1] > part.now[0]) now.mark = part.now
      }
      rows.push({ kind: 'changed', ...(old ? { old } : {}), ...(now ? { now } : {}) })
    }
    removed = []
    added = []
  }
  let inside = false
  const lines = patch.split('\n')
  if (lines.at(-1) === '') lines.pop()
  for (const line of lines) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunk) {
      settle()
      ;[left, right] = [Number(hunk[1]), Number(hunk[2])]
      if (inside || left > 1 || right > 1) rows.push({ kind: 'gap' })
      inside = true
    } else if (!inside || line[0] === '\\') {
      // The header, or "\ No newline at end of file".
    } else if (line[0] === '-') {
      if (added.length > 0) settle()
      removed.push({ n: left++, text: shown(line.slice(1)) })
    } else if (line[0] === '+') added.push({ n: right++, text: shown(line.slice(1)) })
    else {
      settle()
      const text = shown(line.slice(1))
      rows.push({ kind: 'same', old: { n: left++, text }, now: { n: right++, text } })
    }
  }
  settle()
  return rows
}
