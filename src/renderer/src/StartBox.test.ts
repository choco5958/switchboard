import { afterEach, expect, test } from 'vitest'
import { approvalQuestion, setLang } from '../../shared/i18n'
import { folderToStart, homeShort } from './StartBox'
import { otherPages } from './BrowserStart'
import { menuPlace } from './ui'

afterEach(() => setLang('ko'))

const folders = [
  { name: 'shop', cwd: '/w/shop' },
  { name: 'blog', cwd: '/w/blog' },
]

test('a new session starts in the folder asked for, then the last one used, then the newest', () => {
  expect(folderToStart(folders, '/w/new', '/w/blog')).toBe('/w/new')
  expect(folderToStart(folders, undefined, '/w/blog')).toBe('/w/blog')
  // The last one is not on the list any more.
  expect(folderToStart(folders, undefined, '/w/gone')).toBe('/w/shop')
  expect(folderToStart([], undefined, '')).toBeNull()
})

test('a folder under the home folder is written with ~', () => {
  expect(homeShort('/Users/someone/work/shop')).toBe('~/work/shop')
  expect(homeShort('/home/someone/work/shop')).toBe('~/work/shop')
  expect(homeShort('/srv/shop')).toBe('/srv/shop')
})

test('the page that failed is not offered again', () => {
  const pages = [
    { url: 'http://localhost:3000/', title: 'Shop' },
    { url: 'http://localhost:5173/', title: 'Blog' },
  ]
  expect(otherPages(pages, 'http://127.0.0.1:3000/cart').map(p => p.title)).toEqual(['Blog'])
  expect(otherPages(pages, '')).toEqual(pages)
  expect(otherPages(null, 'http://localhost:3000/')).toEqual([])
})

test('a permission is asked by what it does, not by the name of the tool', () => {
  setLang('ko')
  expect(approvalQuestion('Bash')).toBe(approvalQuestion('shell_command'))
  expect(approvalQuestion('Edit')).toBe(approvalQuestion('apply_patch'))
  expect(approvalQuestion('Bash')).not.toBe(approvalQuestion('Edit'))
  // A tool of a connected server: which server and which tool.
  expect(approvalQuestion('mcp__mail__send')).toContain('mail, send')
})

test('a menu opens under its button, over it when there is no room, and stays in the window', () => {
  const view = { width: 1000, height: 700 }
  const size = { width: 200, height: 300 }
  expect(menuPlace({ left: 100, right: 130, top: 50, bottom: 80 }, size, view, false)).toMatchObject({ left: 100, top: 84 })
  // Its right edge under the button's.
  expect(menuPlace({ left: 500, right: 530, top: 50, bottom: 80 }, size, view, true)).toMatchObject({ left: 330 })
  // Near the bottom.
  const over = menuPlace({ left: 100, right: 130, top: 600, bottom: 630 }, size, view, false)
  expect(over).toMatchObject({ bottom: 104 })
  expect(over).not.toHaveProperty('top')
  // Near the right edge.
  expect(menuPlace({ left: 950, right: 980, top: 50, bottom: 80 }, size, view, false).left).toBeLessThanOrEqual(1000 - 200)
})
