import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { acceptDrops } from './termDrop'
import { LINK_PATTERN, termLinks } from './termLinks'
import { createReplay } from './termReplay'
import { t } from '../../shared/i18n'
import { termTheme } from './termTheme'

// Colours from the theme tokens, so the terminal follows the IDE theme.
function themeFromTokens(): ITheme {
  const css = getComputedStyle(document.documentElement)
  return termTheme(name => css.getPropertyValue(name).trim())
}
const monoFamily = (): string => getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'monospace'

// One xterm bound to one terminal in the main process. It stays mounted while
// hidden so scrollback and the running program survive dock tab switches.
export function TerminalView({ id, visible, themeKey }: { id: string; visible: boolean; themeKey: string }) {
  const box = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)

  useEffect(() => {
    if (!box.current) return
    const family = monoFamily()
    // Web addresses in the output open with ⌘ or Ctrl held, the ones the program names too (OSC 8).
    const links = termLinks(box.current)
    const xterm = new Terminal({
      fontFamily: family,
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: true,
      macOptionIsMeta: true,
      theme: themeFromTokens(),
      minimumContrastRatio: 4.5, // a CLI's pale colours stay readable on a light theme
      linkHandler: links.named,
    })
    const fitter = new FitAddon()
    xterm.loadAddon(fitter)
    xterm.loadAddon(new WebLinksAddon(links.open, { hover: links.hover, leave: links.leave, urlRegex: LINK_PATTERN }))
    xterm.open(box.current)
    term.current = xterm
    fit.current = fitter

    let live = true
    // The bundled mono font (fonts.css) may still be loading: xterm measured its cells with a
    // fallback, so once the font is in it measures again. Only a changed value makes xterm look.
    if (!document.fonts.check(`13px ${family}`)) {
      void document.fonts.load(`13px ${family}`).then(() => {
        if (!live) return
        xterm.options.fontFamily = 'monospace'
        xterm.options.fontFamily = family
        if (box.current && box.current.clientWidth > 0) fitter.fit()
      })
    }
    // Replay what ran before this view existed (a renderer reload, a new window);
    // live output that beats the buffer here waits and is not written twice.
    const replay = createReplay(data => {
      if (live) xterm.write(data)
    })
    void window.ide.termBuffer(id).then(
      saved => replay.buffer(saved.data, saved.seq),
      () => replay.buffer('', 0),
    )
    const offData = window.ide.onTermData(event => {
      if (event.id === id) replay.live(event.seq, event.data)
    })
    const offExit = window.ide.onTermExit(event => {
      if (event.id === id) replay.live(Infinity, `\r\n\x1b[2m[${t('term.exited', { code: event.exitCode })}]\x1b[0m\r\n`)
    })
    const input = xterm.onData(data => window.ide.termWrite(id, data))
    const resized = xterm.onResize(({ cols, rows }) => window.ide.termResize(id, cols, rows))
    const observer = new ResizeObserver(() => {
      // A hidden dock tab has no size; fitting it would shrink the program to nothing.
      if (box.current && box.current.clientWidth > 0 && box.current.clientHeight > 0) fitter.fit()
    })
    observer.observe(box.current)
    // A file dropped on the terminal goes in as its path, bracketed as a paste when the program asks.
    const offDrop = acceptDrops(box.current, text => {
      xterm.paste(text)
      xterm.focus()
    })

    return () => {
      live = false
      offDrop()
      observer.disconnect()
      offData()
      offExit()
      input.dispose()
      resized.dispose()
      xterm.dispose()
    }
  }, [id])

  useEffect(() => {
    if (!visible) return
    requestAnimationFrame(() => {
      fit.current?.fit()
      term.current?.focus()
    })
  }, [visible])

  // The App applies the theme and the language in its own effect, which runs after this one; read the
  // tokens a frame later. A font of another width changes how many columns fit.
  useEffect(() => {
    requestAnimationFrame(() => {
      const xterm = term.current
      if (!xterm) return
      xterm.options.theme = themeFromTokens()
      const family = monoFamily()
      if (xterm.options.fontFamily === family) return
      xterm.options.fontFamily = family
      if (box.current && box.current.clientWidth > 0) fit.current?.fit()
    })
  }, [themeKey])

  return <div ref={box} className="terminal-view" style={{ display: visible ? 'block' : 'none' }} />
}
