// The first `max` UTF-16 units of a text, one fewer when the cut would fall inside a character
// written as two of them (an emoji, a rare Chinese character). Half of one is no text: Telegram
// refuses the whole message that holds it ("strings must be encoded in UTF-8"), and anywhere
// else it shows as a broken character.
export function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

// What an answer says first, as one plain line: its first line with a word in it, without the marks
// of a heading, a list, bold text or code.
export function saidLine(text: string, max = 160): string {
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) continue
    const plain = line
      .replace(/^[\s>#*+|-]+|^\s*\d+[.)]\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|__|`/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (/[\p{L}\p{N}]/u.test(plain)) return plain.length > max ? `${cut(plain, max - 1)}…` : plain
  }
  return ''
}
