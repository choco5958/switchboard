import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askPrompt, askedIn, mayAsk } from '../hooks/asked.ts'

const YN = { yes: '예', no: '아니요' }
const item = (over: object) => ({ quote: '', about: '', yes_no: false, options: [], recommend: '', why: '', ...over })
const reply = (...items: object[]) => JSON.stringify({ items: items.map(item) })

test('an answer that plainly asks nothing costs no call', () => {
  assert.equal(mayAsk('테스트 12개가 통과했습니다. 커밋했습니다.'), false)
  assert.equal(mayAsk('All 12 tests pass. Committed.'), false)
  for (const asks of ['배포할까요?', '승인 필요: 운영 배포', 'Should I deploy it', 'Tell me which one', '進めてよいでしょうか', '是否部署']) assert.equal(mayAsk(asks), true, asks)
})

test('a question goes up in the session\'s own words, with its line', () => {
  const answer = '정리했습니다.\n\n1. **크롤러**: 운영에 배포할까요?\n2. 로그는 지웠습니다.'
  assert.deepEqual(askedIn(reply({ quote: '운영에 배포할까요?', about: '새 크롤러를 운영에 올릴지 묻습니다', yes_no: true }), answer, [], YN), [
    { question: '크롤러: 운영에 배포할까요?', body: '새 크롤러를 운영에 올릴지 묻습니다', options: [{ key: 'a', label: '예' }, { key: 'b', label: '아니요' }], recommend: '', reason: '' },
  ])
})

test('a sentence that is not in the answer is no question', () => {
  const answer = '서버 13대를 재시작할까요?'
  assert.deepEqual(askedIn(reply({ quote: '서버를 지울까요?', yes_no: true }), answer, [], YN), [])
  // Another number is another thing.
  assert.deepEqual(askedIn(reply({ quote: '3대를 재시작할까요?', yes_no: true }), answer, [], YN), [])
  for (const bad of ['', 'no json', '{"items":3}', '{"items":[null]}', '{"items":[{"quote":5}]}']) assert.deepEqual(askedIn(bad, answer, [], YN), [], bad)
})

test('options and a recommendation count only when the answer has them', () => {
  const answer = 'Which store should I use: SQLite or Postgres? I recommend SQLite, it needs no server.'
  const q = { quote: 'Which store should I use: SQLite or Postgres?', options: ['SQLite', 'Postgres'], recommend: 'SQLite', why: 'I recommend SQLite, it needs no server.' }
  const [good] = askedIn(reply(q), answer, [], YN)
  assert.deepEqual([good?.options.map(o => o.key + o.label), good?.recommend, good?.reason], [['aSQLite', 'bPostgres'], 'a', 'I recommend SQLite, it needs no server.'])
  const [madeUp] = askedIn(reply({ ...q, options: ['SQLite', 'MySQL'], yes_no: true }), answer, [], YN)
  assert.deepEqual([madeUp?.options, madeUp?.recommend], [[], ''])
  const [noWhy] = askedIn(reply({ ...q, why: 'SQLite is the best.' }), answer, [], YN)
  assert.deepEqual([noWhy?.recommend, noWhy?.reason], ['', ''])
})

test('what already waits, and the same line twice, are not posted again', () => {
  const answer = '답 기다리는 질문\n- Q12 [작업] 캐시를 지울까요?\n\n이대로 배포할까요?'
  const both = reply({ quote: '캐시를 지울까요?' }, { quote: '이대로 배포할까요?' }, { quote: '이대로 배포할까요?' })
  assert.deepEqual(askedIn(both, answer, ['캐시를 지울까요?'], YN).map(q => q.question), ['이대로 배포할까요?'])
  assert.match(askPrompt(answer, ['캐시를\n지울까요?']), /ALREADY POSTED:\n- 캐시를 지울까요\?/)
})

test('a fenced reply is read, and at most five go up', () => {
  const lines = Array.from({ length: 7 }, (_, i) => `항목 ${i}번을 지울까요?`)
  const text = '```json\n' + reply(...lines.map(quote => ({ quote }))) + '\n```'
  assert.equal(askedIn(text, lines.join('\n'), [], YN).length, 5)
})
