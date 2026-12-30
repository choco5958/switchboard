import { useEffect, useState } from 'react'
import type { LocalPage } from '../../shared/types'
import { portOf, targetsOf } from '../../shared/devtargets'
import { t } from '../../shared/i18n'
import { Icon } from './Icons'

// What the browser shows in the page's place: the pages running on this computer, to press rather
// than to know the address of. On its own before anything is opened, and under a page that failed.

const LOOK_MS = 4_000

// The pages up now, looked for again while they are on screen; null until the first look is back.
export function useLocalPages(looking: boolean): LocalPage[] | null {
  const [pages, setPages] = useState<LocalPage[] | null>(null)
  useEffect(() => {
    if (!looking) return
    let gone = false
    const look = async () => {
      const state = await window.ide.state()
      const ports = targetsOf(state?.settings.devTargets).flatMap(target => target.port ?? [])
      const found = await window.ide.localPages(ports)
      if (!gone) setPages(found)
    }
    void look().catch(() => setPages(list => list ?? []))
    const timer = setInterval(() => void look().catch(() => undefined), LOOK_MS)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [looking])
  return pages
}

const shortUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

export function LocalPages({ pages, onOpen }: { pages: LocalPage[]; onOpen: (url: string) => void }) {
  return (
    <ul className="lines">
      {pages.map(page => (
        <li key={page.url} className="line">
          <button type="button" className="line-main" onClick={() => onOpen(page.url)}>
            <span className="line-text">
              <span className="line-title">{page.title || shortUrl(page.url)}</span>
              {page.title && <span className="line-about">{shortUrl(page.url)}</span>}
            </span>
            <Icon name="expand" size="sm" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function BrowserStart({ onOpen, looking }: { onOpen: (url: string) => void; looking: boolean }) {
  const pages = useLocalPages(looking)
  return (
    <div className="browser-cover">
      <div className="browser-cover-box">
        <h1>{t('browser.startTitle')}</h1>
        <p className="quiet">{t('browser.startLead')}</p>
        {pages !== null && pages.length > 0 && (
          <section className="browser-pages">
            <h2>{t('browser.pagesUp')}</h2>
            <LocalPages pages={pages} onOpen={onOpen} />
          </section>
        )}
        {pages !== null && pages.length === 0 && <p>{t('browser.noPages')}</p>}
      </div>
    </div>
  )
}

// The pages up on other ports than the one that did not answer.
export const otherPages = (pages: LocalPage[] | null, failed: string): LocalPage[] => (pages ?? []).filter(page => portOf(page.url) !== portOf(failed))
