import { PassThrough } from 'node:stream'
import { expect, test } from 'vitest'
import { lineSplitter, readLines } from './lines'

const split = (...chunks: string[]) => {
  const got: string[] = []
  const lines = lineSplitter(line => got.push(line))
  for (const chunk of chunks) lines.push(chunk)
  lines.end()
  return got
}

test('only a line feed ends a line', () => {
  expect(split('a\nb\r\nc\n')).toEqual(['a', 'b', 'c'])
  // What node:readline cuts at: the soft line breaks of pasted text, and a lone carriage return.
  const message = JSON.stringify({ text: 'first second third\u0085fourth\rfifth' })
  expect(message).toContain(' ')
  expect(split(`${message}\n`).map(line => JSON.parse(line))).toEqual([{ text: 'first second third\u0085fourth\rfifth' }])
})

test('a line may come in pieces, and the last one needs no line end', () => {
  expect(split('{"a"', ':1}\n{"b":', '2}\n', '{"c":3}')).toEqual(['{"a":1}', '{"b":2}', '{"c":3}'])
  expect(split('a\r', '\nb')).toEqual(['a', 'b'])
  expect(split('\n\na\n')).toEqual(['', '', 'a'])
  expect(split('')).toEqual([])
})

test('a stream is read as UTF-8 across its chunks, and the end is told once after the last line', async () => {
  const input = new PassThrough()
  const got: string[] = []
  const ended = new Promise<void>(resolve => readLines(input, line => got.push(line), () => (got.push('(end)'), resolve())))
  const bytes = Buffer.from('{"t":"한글 🚀"}\n{"t":"끝"}')
  // One byte at a time: every character of several bytes is cut.
  for (const byte of bytes) input.write(Buffer.from([byte]))
  input.end()
  await ended
  expect(got).toEqual(['{"t":"한글 🚀"}', '{"t":"끝"}', '(end)'])
})
