import { beforeAll, expect, test } from 'vitest'
import { setLang } from '../../shared/i18n'
import { codePrompt } from './TaskChanges'

beforeAll(() => setLang('ko'))

test('a request about a line names its file, line and code', () => {
  expect(codePrompt('/work/app', 'src/a.ts', 'now', { n: 12, text: 'const a = 1' }, '이름을 바꿔 주세요').split('\n')).toEqual([
    '[Switchboard] 코드 코멘트', '위치: src/a.ts 12번째 줄 (폴더: /work/app)', '```', 'const a = 1', '```', expect.stringContaining('이름을 바꿔 주세요'),
  ])
})

test('code with a fence in it stays inside its own, and an old line says so', () => {
  const lines = codePrompt('/work/app', 'a.md', 'old', { n: 1, text: '```js' }, 'x').split('\n')
  expect(lines.slice(2, 6)).toEqual(['바뀌기 전의 줄입니다. 지금 파일에는 없을 수 있습니다.', '````', '```js', '````'])
})
