// The lines of a stream that carries one JSON message on each line: the Tauri shell's messages
// to the Node host, an agent CLI's requests to the MCP server, Codex's app-server answers.
// Only "\n" ends a line (a "\r" before it goes too). node:readline also ends one at U+2028 and
// U+2029, the soft line breaks that text copied from a document or a web page carries, and JSON
// writes both as they are inside a string: a message holding one arrived as two halves, neither
// of them JSON, and was lost with no answer.

import { StringDecoder } from 'node:string_decoder'

type Source = { on: (event: 'data' | 'end', listener: (chunk?: unknown) => void) => unknown }

export function lineSplitter(onLine: (line: string) => void): { push: (chunk: string) => void; end: () => void } {
  let buffer = ''
  const give = (line: string) => onLine(line.endsWith('\r') ? line.slice(0, -1) : line)
  return {
    push(chunk) {
      // Only the new part can hold the line's end: a long message arrives in many chunks.
      const from = buffer.length
      buffer += chunk
      let end = buffer.indexOf('\n', from)
      if (end === -1) return
      let start = 0
      while (end !== -1) {
        give(buffer.slice(start, end))
        start = end + 1
        end = buffer.indexOf('\n', start)
      }
      buffer = buffer.slice(start)
    },
    // What came after the last line end is a line too, as with readline.
    end() {
      const rest = buffer
      buffer = ''
      if (rest) give(rest)
    },
  }
}

// `onEnd` runs once the stream has ended and its last line has been given.
export function readLines(input: Source, onLine: (line: string) => void, onEnd?: () => void): void {
  const decoder = new StringDecoder('utf8')
  const lines = lineSplitter(onLine)
  input.on('data', chunk => lines.push(typeof chunk === 'string' ? chunk : decoder.write(chunk as Buffer)))
  input.on('end', () => {
    lines.push(decoder.end())
    lines.end()
    onEnd?.()
  })
}
