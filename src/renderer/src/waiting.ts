import type { Approval, Question, Task } from '../../shared/types'
import { listed, t, type Key } from '../../shared/i18n'
import type { Attention } from './model'

// The one count of what waits for the person. The sidebar's home, the window's badge, home's own
// heading and the palette all read it, so they never disagree.
//   questions  decision questions not answered or put off (status pending)
//   approvals  permission asks not answered (status pending)
//   asking     sessions whose own terminal waits for an answer (sessions.ts)
//   stalled    running tasks whose session's turn shows no activity (stall.ts)
//   limited    running tasks whose session's account is at its usage limit (limit.ts)
//   offline    running tasks whose session dropped (model.ts reachOf 'gone')
// `answers` is what an answer moves on, and the number on the badge; the other three are for a
// look. A task counts once, under its strongest reason (model.ts attentionOf). A task waiting on a
// question is left to `questions`, so the question is not counted twice.
export type WaitCount = { questions: number; approvals: number; asking: number; stalled: number; limited: number; offline: number; answers: number }

export const NO_WAIT: WaitCount = { questions: 0, approvals: 0, asking: 0, stalled: 0, limited: 0, offline: 0, answers: 0 }

export function waitCount(
  state: { questions: readonly Pick<Question, 'status'>[]; approvals?: readonly Pick<Approval, 'status'>[]; tasks: readonly Task[] },
  attention: (task: Task) => Attention | null,
  asking = 0,
): WaitCount {
  const count: WaitCount = { ...NO_WAIT, asking }
  count.questions = state.questions.filter(q => q.status === 'pending').length
  count.approvals = (state.approvals ?? []).filter(a => a.status === 'pending').length
  for (const task of state.tasks) {
    const why = attention(task)
    if (why === 'stalled' || why === 'limited' || why === 'offline') count[why] += 1
  }
  count.answers = count.questions + count.approvals + count.asking
  return count
}

const PARTS: [Exclude<keyof WaitCount, 'answers'>, Key][] = [
  ['questions', 'wait.questions'],
  ['approvals', 'wait.approvals'],
  ['asking', 'wait.asking'],
  ['stalled', 'wait.stalled'],
  ['limited', 'wait.limited'],
  ['offline', 'wait.offline'],
]

// What the count is made of, the parts that are not zero: "질문 2, 권한 확인 1".
export function waitParts(count: WaitCount): string {
  return listed(PARTS.map(([part, key]) => count[part] > 0 && t(key, { n: count[part] })))
}
