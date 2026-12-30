// "Trust this folder": every CLI asks it the first time it opens in one, with a menu of its own whose
// highlight may stand on the answer that ends the session. The person answers with a button in the
// app; here that menu's highlight is walked to the answer that trusts, one arrow at a time, and the
// screen is read again after each. Enter goes only once the highlight is seen to stand there, so a
// menu that changed meanwhile, or one that can not be read, is left for the person to answer.

import { ENTER, menuAsks, menuOptions } from './agentInput'

const UP = '\x1b[A'
const DOWN = '\x1b[B'
const TRUSTS = /^(?:yes|trust|allow|continue|proceed|accept)\b/i
const MOST_PRESSES = 6
const LOOK_MS = 25
const REDRAW_MS = 1200

// How far the highlight is from the first answer that trusts: presses of the down arrow, up ones
// negative. null when no such menu is on the screen.
export function trustMove(rows: readonly string[]): number | null {
  if (menuAsks(rows) !== 'trust') return null
  const { options, at } = menuOptions(rows)
  const to = options.findIndex(option => TRUSTS.test(option))
  return at === -1 || to === -1 ? null : to - at
}

export async function answerTrust(
  terminal: { rows: () => readonly string[]; write: (data: string) => void },
  pause: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms)),
): Promise<boolean> {
  for (let press = 0; press < MOST_PRESSES; press++) {
    const move = trustMove(terminal.rows())
    if (move === null) return false
    if (move === 0) {
      terminal.write(ENTER)
      return true
    }
    const before = terminal.rows().join('\n')
    terminal.write(move > 0 ? DOWN : UP)
    for (let waited = 0; waited < REDRAW_MS && terminal.rows().join('\n') === before; waited += LOOK_MS) await pause(LOOK_MS)
  }
  return false
}
