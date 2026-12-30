// What went wrong on a page in the in-app browser, kept beside a screen comment: console
// warnings and errors, and requests that failed (an HTTP status of 400 or more, or no
// answer). The session reads them with the comment, so it sees what the person saw.
// Values that look like credentials are masked as they come in, so no later reader can
// forget to.

export type PageLogEntry = { at: number; kind: 'console' | 'net'; level: 'error' | 'warning'; text: string }

export const PAGE_LOG_CAP = 30 // kept per page
export const PAGE_LOG_SENT = 10 // of each kind, with one comment
const TEXT_MAX = 300

// The webview's console-message level: a number in older Electron (2 warning, 3 error),
// a name in newer. Info and debug lines are left out.
export function consoleLevel(level: unknown): PageLogEntry['level'] | null {
  if (level === 3 || level === 'error') return 'error'
  if (level === 2 || level === 'warning') return 'warning'
  return null
}

// A value typed on a command line: quoted, or up to the next space. One that is a variable stays.
const ARG = String.raw`(?!"?[$<])(?:"[^"\n]{1,200}"|'[^'\n]{1,200}'|[^\s"'-][^\s"']{0,200})`
// The rest of one command, over lines joined with a backslash, up to a flag.
const UPTO = String.raw`\b(?:\\\r?\n|[^\n]){0,400}?\s`
const ON_COMMAND_LINE: RegExp[] = [
  new RegExp(String.raw`(\bsshpass\s{1,9}-p\s{0,9})${ARG}`, 'g'),
  // -p with a space asks for the password: the next word is a database. -p3306:3306 is a port of docker's.
  new RegExp(String.raw`(\b(?:mysql(?:dump|admin|import)?|mariadb(?:-dump|-admin)?)${UPTO}-p)(?!\d{1,5}:)${ARG}`, 'g'),
  new RegExp(String.raw`(\bredis-cli${UPTO}(?:-a|--pass)\s{1,9})${ARG}`, 'g'),
  new RegExp(String.raw`(\bcurl${UPTO}(?:-u|--user)[ =]{0,9}["']?[^\s:"']{0,100}:)(?!\$)[^\s"']{1,200}`, 'g'),
  // Any command's --password value. Letters alone may be the next word of a sentence.
  /(\s--(?:[a-z]{1,20}-){0,3}(?:password|passwd|token|secret|api-key|secret-key|access-key)\s{1,9})(?!"?[$<])(?:"[^"\n]{1,200}"|'[^'\n]{1,200}'|(?=[^\s"']{0,200}[0-9A-Z!@#%^&*+=~])[^\s"'-][^\s"']{0,200})/g,
]

// The check digit of a card number: one digit in ten passes by chance.
function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1)
    sum += d > 9 ? d - 9 : d
  }
  return sum % 10 === 0
}

// Numbers that are a person's: Korean resident registration numbers, card numbers, and Korean
// mobile numbers, whose last four digits stay so the person can tell which one is meant.
function maskNumbers(text: string): string {
  return text
    .replace(/(?<![\w-])\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])-[1-8]\d{6}(?![\w-])/g, '***')
    .replace(/(?<![\w-])(?:[3-69]\d{3}([ -]?)\d{4}\1\d{4}\1\d{4}|3[47]\d{2}([ -]?)\d{6}\2\d{5})(?![\w-])/g, card => (luhn(card.replace(/\D/g, '')) ? '***' : card))
    .replace(/(?<![\w-])(?:\+82[ .-]?1|01)[016789][ .-]?\d{3,4}[ .-]?(\d{4})(?![\w-])/g, '***-$1')
}

// Every pattern is bounded or anchored on a fixed prefix, so the time stays linear in the text.
export function maskSecrets(text: string): string {
  const named = text
    .replace(/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g, '-----BEGIN PRIVATE KEY----- *** -----END PRIVATE KEY-----')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ***')
    // name=value, name: value, "name": "value", at a line start too: API_KEY=, DB_PASSWORD=, X-Api-Key:
    .replace(/(^|[^A-Za-z0-9])([A-Za-z0-9_-]{0,40}?(?:token|key|secret|password|passwd|pwd|session|sig|signature|credential)s?)(["']?\s{0,4}[=:]\s{0,4}["']?)([^\s"'&;,}]{3,})/gim, '$1$2$3***')
    // user:password@ in an address
    .replace(/\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@]{1,100}:)[^\s/@]{1,200}@/gi, '$1***@')
    .replace(/\b(sk|pk|rk|ghp|gho|ghs|ghu|ghr|xox[abprs]|glpat|github_pat)[-_][A-Za-z0-9_-]{12,}/g, '$1-***')
    .replace(/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '$1***')
    .replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, 'AIza***')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, 'eyJ***')
  return maskNumbers(ON_COMMAND_LINE.reduce((out, pattern) => out.replace(pattern, '$1***'), named))
}

function clip(text: string): string {
  const one = maskSecrets(text.replace(/\s+/g, ' ').trim())
  return one.length > TEXT_MAX ? `${one.slice(0, TEXT_MAX - 1)}…` : one
}

export function consoleEntry(at: number, level: unknown, message: string, source = '', line = 0): PageLogEntry | null {
  const kind = consoleLevel(level)
  // Electron's own advice about the app, not the page's.
  if (!kind || !message.trim() || message.startsWith('Electron Security Warning')) return null
  const file = source.split('/').pop() ?? ''
  const where = file ? ` (${file}${line ? `:${line}` : ''})` : ''
  return { at, kind: 'console', level: kind, text: clip(`${message}${where}`) }
}

// A finished request from the webview's session; null when it went fine or was only cancelled.
export function netEntry(
  at: number,
  details: { method: string; url: string; statusCode?: number; error?: string },
): PageLogEntry | null {
  if (details.error) {
    if (details.error === 'net::ERR_ABORTED') return null
    return { at, kind: 'net', level: 'error', text: clip(`${details.method} ${details.url} ${details.error}`) }
  }
  if (details.statusCode === undefined || details.statusCode < 400) return null
  return { at, kind: 'net', level: details.statusCode >= 500 ? 'error' : 'warning', text: clip(`${details.method} ${details.url} ${details.statusCode}`) }
}

export function pushEntry(list: PageLogEntry[], entry: PageLogEntry | null, cap = PAGE_LOG_CAP): PageLogEntry[] {
  if (!entry) return list
  const next = [...list, entry]
  return next.length > cap ? next.slice(next.length - cap) : next
}

// The lines a comment carries: the newest of each kind, oldest first, with their time.
export function logText(list: PageLogEntry[], limit = PAGE_LOG_SENT): string {
  const newest = (kind: PageLogEntry['kind']) => list.filter(e => e.kind === kind).slice(-limit)
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = (at: number) => {
    const d = new Date(at)
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  }
  return [...newest('console'), ...newest('net')]
    .sort((a, b) => a.at - b.at)
    .map(e => `${time(e.at)} ${e.kind === 'net' ? 'net' : 'console'} ${e.level}: ${e.text}`)
    .join('\n')
}
