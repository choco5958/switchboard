import { describe, expect, it } from 'vitest'
import { answerTrust, trustMove } from './trustAnswer'

// A CLI's own menu: arrows move its highlight, Enter picks. `deaf`: it takes no arrows.
function menu(head: string[], options: string[], at: number, { mark = '❯', deaf = false, number = true } = {}) {
  let on = at
  let picked: string | null = null
  return {
    rows: () => (picked ? [`> ${picked}`] : [...head, '', ...options.map((text, i) => `${i === on ? ` ${mark}` : '  '} ${number ? `${i + 1}. ` : ''}${text}`), '', ' Enter to confirm · Esc to cancel']),
    write: (data: string) => {
      if (data === '\r') picked = options[on]!
      else if (!deaf) on = Math.max(0, Math.min(options.length - 1, on + (data === '\x1b[B' ? 1 : -1)))
    },
    picked: () => picked,
  }
}
const now = async () => undefined
const CLAUDE = [' Accessing workspace:', ' ~/projects/shop', ' Is this a project you created or one you trust?', " Claude Code'll be able to read, edit, and execute files here."]

describe('trusting a folder from the app', () => {
  it('walks up from the answer that ends the session, then presses Enter', async () => {
    const cli = menu(CLAUDE, ['Yes, I trust this folder', 'No, exit'], 1)
    expect(trustMove(cli.rows())).toBe(-1)
    expect(await answerTrust(cli, now)).toBe(true)
    expect(cli.picked()).toBe('Yes, I trust this folder')
  })

  it('presses only Enter where the highlight already stands on it', async () => {
    const codex = menu([' Do you trust the contents of this directory?'], ['Yes, continue', 'No, quit'], 0, { mark: '›' })
    expect(trustMove(codex.rows())).toBe(0)
    expect(await answerTrust(codex, now)).toBe(true)
    expect(codex.picked()).toBe('Yes, continue')
    const gemini = menu(['│ Do you trust the files in this folder?'], ['Trust folder (shop)', 'Trust parent folder (projects)', "Don't trust"], 2, { mark: '●' })
    expect(trustMove(gemini.rows())).toBe(-2)
    expect(await answerTrust(gemini, now)).toBe(true)
    expect(gemini.picked()).toBe('Trust folder (shop)')
  })

  it('a menu without numbers is read by its option words', async () => {
    const cli = menu([' Do you trust the files in this folder?'], ['Yes, proceed', 'No, exit'], 1, { number: false })
    expect(await answerTrust(cli, now)).toBe(true)
    expect(cli.picked()).toBe('Yes, proceed')
  })

  it('never presses Enter on a menu it did not see move there, nor on another one', async () => {
    const deaf = menu(CLAUDE, ['Yes, I trust this folder', 'No, exit'], 1, { deaf: true })
    expect(await answerTrust(deaf, now)).toBe(false)
    expect(deaf.picked()).toBeNull()
    const run = menu([' Allow execution of rm?'], ['Yes, allow once', 'No'], 1)
    expect(trustMove(run.rows())).toBeNull()
    expect(await answerTrust(run, now)).toBe(false)
    expect(run.picked()).toBeNull()
    expect(trustMove([])).toBeNull()
    expect(trustMove([' I trust this folder.', ' > '])).toBeNull()
  })
})
