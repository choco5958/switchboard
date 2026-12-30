// What an app terminal shows now, row by row, for the typing check (agentInput.ts
// permissionMenu). The raw output keeps every frame a full-screen CLI ever drew, menus it has
// since erased among them; a headless terminal applies the cursor moves and erasures the way
// the screen does, so only what is on it counts.

import xterm from '@xterm/headless'

const { Terminal } = xterm

// Lines kept above the screen, for someone who reads a terminal on a phone (remote.ts).
const SCROLLBACK = 300

export type Screen = { write: (data: string) => void; resize: (cols: number, rows: number) => void; rows: () => string[]; lines: () => string[]; cursor: () => { x: number; y: number }; dispose: () => void }

// `onTitle`: the title a program sets on its terminal (OSC 0 and 2), each time it sets one.
export function createScreen(cols: number, rows: number, onTitle?: (title: string) => void): Screen {
  const term = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true })
  if (onTitle) term.onTitleChange(onTitle)
  return {
    write: data => term.write(data),
    resize: (c, r) => term.resize(Math.max(2, c), Math.max(1, r)),
    rows: () => {
      const buffer = term.buffer.active
      const out: string[] = []
      for (let y = 0; y < term.rows; y++) out.push(buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? '')
      return out
    },
    // Everything kept, the lines that scrolled away first; the cursor counts from the first of them.
    lines: () => {
      const buffer = term.buffer.active
      const out: string[] = []
      for (let y = 0; y < buffer.baseY + term.rows; y++) out.push(buffer.getLine(y)?.translateToString(true) ?? '')
      return out
    },
    cursor: () => ({ x: term.buffer.active.cursorX, y: term.buffer.active.baseY + term.buffer.active.cursorY }),
    dispose: () => term.dispose(),
  }
}

// Writes are parsed a moment later; the tests wait for them this way.
export function settled(screen: Screen, data: string): Promise<void> {
  return new Promise(resolve => {
    screen.write(data)
    setTimeout(resolve, 0)
  })
}
