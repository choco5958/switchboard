import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangedFile, TaskChanges as Changes } from '../../shared/types'
import { diffRows, type DiffSide } from '../../shared/diff'
import { t } from '../../shared/i18n'
import { clock } from './model'
import { composing } from './ime'
import { useToast } from './parts'
import { Button, Dialog, IconButton, cx } from './ui'

const ROWS_STEP = 1500

export function codePrompt(top: string, path: string, side: 'old' | 'now', line: DiffSide, text: string): string {
  // A longer fence than any in the line, so the code cannot end it.
  const fence = '`'.repeat(Math.max(3, ...[...line.text.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return [
    t('prompt.code.head'),
    t('prompt.code.place', { path, line: line.n, folder: top }),
    ...(side === 'old' ? [t('prompt.code.old')] : []),
    fence, line.text, fence,
    t('prompt.comments.request', { text }),
  ].join('\n')
}

function Code({ side }: { side: DiffSide }) {
  if (!side.mark) return <>{side.text}</>
  const [start, end] = side.mark
  return (
    <>
      {side.text.slice(0, start)}
      <mark>{side.text.slice(start, end)}</mark>
      {side.text.slice(end)}
    </>
  )
}

// What changed code is about: a task since it was registered, a node's worktree since it left the
// main branch, or a session since its first instruction. The bridge's path, open for more of a query.
export const taskChangesPath = (taskId: number, nodeId?: number) => `/tasks/${taskId}/changes?${nodeId === undefined ? '' : `node=${nodeId}&`}`
export const sessionChangesPath = (sessionId: string) => `/sessions/changes?session=${encodeURIComponent(sessionId)}&`

type Note = { path: string; side: 'old' | 'now'; at: DiffSide; text: string }

// The files that changed at the left, the picked one before and after at the right. A press on a
// line writes a request about it; several are kept and go to the session as one message.
export function TaskChanges({ from, of = 'task', sessionId, taskTitle, live, onClose }: { from: string; of?: 'task' | 'node' | 'session'; sessionId: string; taskTitle: string; live: boolean; onClose: () => void }) {
  const toast = useToast()
  const [changes, setChanges] = useState<Changes | null>(null)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)
  const [picked, setPicked] = useState<ChangedFile | null>(null)
  const [patch, setPatch] = useState<{ patch: string; cut: boolean } | null>(null)
  const [limit, setLimit] = useState(ROWS_STEP)
  const [line, setLine] = useState<{ side: 'old' | 'now'; at: DiffSide } | null>(null)
  const [text, setText] = useState('')
  const [notes, setNotes] = useState<Note[]>([])
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let current = true
    setError('')
    void window.ide.bridge('GET', from).then(reply => {
      if (!current) return
      if (!reply.ok) return setError(String(reply.json.error ?? reply.status))
      const next = reply.json as unknown as Changes
      setChanges(next)
      setPicked(was => next.files.find(f => f.path === was?.path) ?? next.files[0] ?? null)
    })
    return () => {
      current = false
    }
  }, [from, round])

  useEffect(() => {
    setPatch(null)
    setLine(null)
    setLimit(ROWS_STEP)
    if (!changes || !picked || picked.binary) return
    let current = true
    const query = new URLSearchParams({ base: changes.base, now: changes.now, path: picked.path, from: picked.from ?? '' })
    void window.ide.bridge('GET', `${from}${query}`).then(reply => {
      if (!current) return
      if (!reply.ok) return setError(String(reply.json.error ?? reply.status))
      setPatch(reply.json as { patch: string; cut: boolean })
    })
    return () => {
      current = false
    }
  }, [changes, picked, from])

  const rows = useMemo(() => (patch ? diffRows(patch.patch) : []), [patch])
  const pick = (side: 'old' | 'now', at: DiffSide) => setLine(was => (was?.side === side && was.at.n === at.n ? null : { side, at }))
  // The request being written, with the ones kept before it.
  const written = (): Note[] => (line && picked && text.trim() ? [...notes, { path: line.side === 'old' ? (picked.from ?? picked.path) : picked.path, side: line.side, at: line.at, text: text.trim() }] : notes)
  const keep = () => {
    setNotes(written())
    setText('')
    setLine(null)
  }
  const send = async () => {
    const all = written()
    if (!changes || all.length === 0) return
    const reply = await window.ide.send(sessionId, all.map(n => codePrompt(changes.top, n.path, n.side, n.at, n.text)).join('\n\n'), '코드 코멘트', taskTitle)
    if (!reply.ok) return toast(t('changes.sendFailed', { error: String(reply.json.error ?? reply.status) }), 'bad')
    toast(t(live ? 'changes.sent' : 'changes.sentLater'))
    setNotes([])
    setText('')
    setLine(null)
  }

  const cell = (side: 'old' | 'now', at: DiffSide | undefined, changed: boolean) => {
    if (!at) return <td colSpan={2} className="diff-none" />
    const on = line?.side === side && line.at.n === at.n
    const tone = changed && `diff-${side}`
    return (
      <>
        <td className={cx('diff-n', tone)}>
          <button type="button" aria-pressed={on} aria-label={t('changes.lineLabel', { n: at.n })} onClick={() => pick(side, at)}>
            {at.n}
          </button>
        </td>
        <td className={cx('diff-code', tone, on && 'on')} onClick={() => window.getSelection()?.isCollapsed !== false && pick(side, at)}>
          <Code side={at} />
        </td>
      </>
    )
  }

  const note = !changes
    ? ''
    : of === 'node'
      ? t('changes.sinceFork')
      : changes.until
        ? t('changes.between', { from: clock(changes.since ?? 0), to: clock(changes.until) })
        : t(of === 'session' ? 'changes.sessionSince' : 'changes.since', { from: clock(changes.since ?? 0) })
  return (
    <Dialog label={t('changes.title')} onClose={onClose} initial={close} className="changes" scrimClassName="changes-scrim">
      <div className="card-head">
        <b>{t('changes.title')}</b>
        <span className="quiet small">{note}</span>
        <span className="spacer" />
        <Button size="sm" onClick={() => setRound(n => n + 1)}>{t('changes.refresh')}</Button>
        <Button size="sm" ref={close} onClick={onClose}>{t('common.close')}</Button>
      </div>
      {error && <p className="error">{error}</p>}
      {!changes && !error && <p className="quiet">{t('common.loading')}</p>}
      {changes && changes.files.length === 0 && <p className="quiet">{t('changes.none')}</p>}
      {changes && changes.files.length > 0 && (
        <div className="changes-body">
          <ul className="changes-files">
            {changes.files.map(file => (
              <li key={file.path}>
                <button type="button" className={cx('changes-file', file.path === picked?.path && 'on')} aria-current={file.path === picked?.path} title={file.from ? `${file.from} > ${file.path}` : file.path} onClick={() => setPicked(file)}>
                  <span className="changes-name">{file.path.slice(file.path.lastIndexOf('/') + 1)}</span>
                  <span className="changes-count">
                    {file.how !== 'changed' && <span className="quiet">{t(`changes.${file.how}`)} </span>}
                    <span className="answered">+{file.added}</span> <span className="error">-{file.removed}</span>
                  </span>
                  <span className="changes-dir quiet">{file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="changes-main">
            <div className="changes-scroll" tabIndex={0} role="region" aria-label={picked?.path}>
              {picked?.binary && <p className="quiet">{t('changes.binary')}</p>}
              {picked && !picked.binary && !patch && !error && <p className="quiet">{t('common.loading')}</p>}
              {patch && rows.length === 0 && <p className="quiet">{t('changes.noLines')}</p>}
              {rows.length > 0 && (
                <table className="diff">
                  <colgroup>
                    <col className="diff-col-n" />
                    <col />
                    <col className="diff-col-n" />
                    <col />
                  </colgroup>
                  <tbody>
                    {rows.slice(0, limit).map((row, i) =>
                      row.kind === 'gap' ? (
                        <tr key={i} className="diff-gap">
                          <td colSpan={4}>{t('changes.gap')}</td>
                        </tr>
                      ) : (
                        <tr key={i}>
                          {cell('old', row.old, row.kind === 'changed')}
                          {cell('now', row.now, row.kind === 'changed')}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              )}
              {rows.length > limit && <Button size="sm" onClick={() => setLimit(n => n + ROWS_STEP)}>{t('changes.more', { n: rows.length - limit })}</Button>}
              {patch?.cut && rows.length <= limit && <p className="quiet small">{t('changes.cut')}</p>}
            </div>
            {line && picked ? (
              <div className="changes-ask">
                <label className="small" htmlFor="changes-ask">{t(line.side === 'old' ? 'changes.askOld' : 'changes.ask', { file: picked.path, n: line.at.n })}</label>
                <textarea
                  id="changes-ask"
                  className="input"
                  rows={2}
                  autoFocus
                  value={text}
                  placeholder={t('changes.askPlaceholder')}
                  onChange={event => setText(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !composing(event)) void send()
                  }}
                />
                <span className="changes-send">
                  <Button size="sm" disabled={!text.trim()} title={t('changes.keepTitle')} onClick={keep}>
                    {t('changes.keep')}
                  </Button>
                  <Button size="sm" variant="primary" disabled={!text.trim()} onClick={() => void send()}>
                    {t('changes.send')}
                  </Button>
                </span>
              </div>
            ) : (
              notes.length === 0 && rows.length > 0 && <p className="quiet small changes-hint">{t('changes.hint')}</p>
            )}
            {notes.length > 0 && !line && (
              <div className="changes-kept">
                <ul>
                  {notes.map((n, i) => (
                    <li key={`${n.path}:${n.side}:${n.at.n}:${i}`}>
                      <span className="quiet">{`${n.path.slice(n.path.lastIndexOf('/') + 1)}:${n.at.n}`}</span> <span>{n.text}</span>
                      <IconButton icon="close" size="sm" label={t('changes.dropNote')} onClick={() => setNotes(list => list.filter((_, at) => at !== i))} />
                    </li>
                  ))}
                </ul>
                <Button size="sm" variant="primary" onClick={() => void send()}>
                  {t('changes.sendAll', { n: notes.length })}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  )
}
