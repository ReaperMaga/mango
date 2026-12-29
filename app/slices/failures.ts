/** Why an agent failed, from its own words: something only time or the person can change, or something to try again. */

/** `full`: the conversation does not fit the model any more, so only a new one gets on. */
export type Failure = 'full' | 'limit' | 'network' | 'signin' | 'other'

/** Adapters may put it behind their word for a usage limit: “Claude Code hit a usage limit. Context limit reached · /compact …”. */
const FULL = /context limit reached|prompt is too long|(?:input|conversation|request) is too long|context.?(?:window|length).{0,30}(?:exceed|full|too long)|(?:exceed|fits?\b|too long for)[^.\n]{0,40}\bcontext.?(?:window|length|limit)|maximum context length/i

/** As the CLIs word it: “You've hit your 5-hour limit · resets 11:30pm”, “Codex usage limit reached”, or the provider's own error. */
const LIMIT = /usage limit|rate.?limit|(?:hit (?:your|the)|reached your)\b[^.\n]{0,40}\blimit|limit reached|limit will reset|(?<!disk )\bquota\b|insufficient_quota|too many requests|\b429\b|\b529\b|overloaded|at capacity|insufficient (?:balance|credits?|funds)|out of (?:extra )?(?:usage|credits?)|credit balance/i
/** Nothing here can sign in or install. */
const SIGN_IN = /not (?:logged|signed) in|(?:log|sign) ?in (?:again|to|first|required)|please (?:log|sign) ?in|run \/login|login (?:required|expired)|authenticat|unauthori[sz]ed|invalid (?:api|x-api).?key|no key for|(?:token|oauth session) (?:has )?expired|\b401\b|\benoent\b|not installed|not found on path|command not found/i
/** The way to the agent's service, not the work: it may be back later. */
const NETWORK = /could not resolve|resolve host|name resolution|timed? ?out|timeout|\bnetwork (?:error|connection|problem|issue|failure|request|timeout|changed|is (?:down|unreachable|unavailable))|no (?:network|internet)|internet connection|connection (?:error|refused|reset|closed|lost|failed|aborted)|connect error|\beconn\w+|\benotfound\b|\betimedout\b|\beai_again\b|socket hang up|fetch failed|stream disconnected|offline|unreachable|HTTP 5\d\d|\b50[0234]\b|internal server error|bad gateway|service unavailable|temporarily unavailable|try again later/i

/** What is full first, then a limit: its message often names the sign-in or a code as well. */
export function failureOf(error: string): Failure {
  const text = typeof error === 'string' ? error.slice(0, 20_000) : ''
  if (FULL.test(text)) return 'full'
  if (LIMIT.test(text)) return 'limit'
  if (SIGN_IN.test(text)) return 'signin'
  return NETWORK.test(text) ? 'network' : 'other'
}

const SECOND = 1000
const UNITS: [RegExp, number][] = [[/^d/i, 86_400 * SECOND], [/^h/i, 3600 * SECOND], [/^ms|^milli/i, 1], [/^m/i, 60 * SECOND], [/^s/i, SECOND]]
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Weekly limits are the longest there are. */
const LONGEST = 32 * 86_400 * SECOND
/** A time of day that has just passed is no time tomorrow: the message is a little old. */
const JUST_PASSED = 30 * 60 * SECOND

/** When the limit ends, if the message says so ("resets 3pm", "try again in 20 minutes"); else null. */
export function limitEnds(error: string, now: number): number | null {
  const text = typeof error === 'string' ? error.slice(0, 20_000) : ''
  const end = stamp(text) ?? span(text, now) ?? clock(text, now)
  return end !== null && Number.isFinite(end) && end > now && end <= now + LONGEST ? end : null
}

/** “limit reached|1767033600”, “resets at 2026-12-29T15:00:00Z”. */
function stamp(text: string): number | null {
  const epoch = /(?:\||reset\w*\W{1,4}(?:at\W{1,3})?)(\d{10}|\d{13})\b/i.exec(text)?.[1]
  if (epoch) return Number(epoch) * (epoch.length === 10 ? SECOND : 1)
  const iso = /(?:reset|again|until|after)[^\n]{0,30}?(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)/i.exec(text)?.[1]
  return iso ? Date.parse(iso) : null
}

/** “in 20 minutes”, “in 2h 15m”, “retry after 30 seconds”, “retry-after: 120”. */
function span(text: string, now: number): number | null {
  const found = /(?:(?:again|resets?|available|retry|wait)\W{0,3}(?:in|after|for)?|\bin)\s*:?\s*((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|milliseconds?|ms|m|seconds?|secs?|sec|s)\b(?:\s*,?\s*(?:and\s*)?)?)+)/i.exec(text)?.[1]
  if (!found) {
    const seconds = /retry.?after\W{1,4}(\d{1,7})\b(?!\s*(?::|am|pm))/i.exec(text)?.[1]
    return seconds ? now + Number(seconds) * SECOND : null
  }
  let ms = 0
  for (const [, n, unit] of found.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) ms += Number(n) * (UNITS.find(([is]) => is.test(unit!))?.[1] ?? 0)
  return now + ms
}

/** “resets 3pm”, “resets at 15:30 (Europe/Berlin)”, “resets Oct 5, 3pm”, “try again at 11:30 PM”. */
function clock(text: string, now: number): number | null {
  const m = /(?:resets?|again|until|available)\b[^\n\d]{0,24}?(?:\b([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: \d{4},?)?(?: at)? )?\b(\d{1,2})(?::(\d\d))?(?::\d\d)?\s*(am|pm|a\.m\.|p\.m\.)?(?!\w|%)[^\n(]{0,12}(?:\(([\w+/-]+)\))?/i.exec(text)
  if (!m) return null
  const [, month, day, hours, minutes, half, zone] = m
  // A bare number is no time of day.
  if (minutes === undefined && !half) return null
  let hour = Number(hours)
  if (half ? hour < 1 || hour > 12 : hour > 23) return null
  if (half) hour = hour % 12 + (/^p/i.test(half) ? 12 : 0)
  const inMonth = month ? MONTHS.indexOf(month.toLowerCase()) : -1
  const today = partsAt(now, zone)
  const at = (y: number, mo: number, d: number) => timeAt(y, mo, d, hour, Number(minutes ?? 0), zone)
  if (month && inMonth >= 0) {
    const end = at(today.year, inMonth, Number(day))
    // Said in December about January.
    return end < now - 7 * 86_400 * SECOND ? at(today.year + 1, inMonth, Number(day)) : end
  }
  const end = at(today.year, today.month, today.day)
  if (end > now) return end
  return now - end <= JUST_PASSED ? null : at(today.year, today.month, today.day + 1)
}

/** The date somewhere; here when the zone is unknown. */
function partsAt(time: number, zone?: string): { year: number; month: number; day: number; hour: number; minute: number } {
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(time)
      const of = (type: string) => Number(parts.find(p => p.type === type)?.value)
      return { year: of('year'), month: of('month') - 1, day: of('day'), hour: of('hour'), minute: of('minute') }
    } catch { /* no zone there is */ }
  }
  const d = new Date(time)
  return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() }
}

function timeAt(year: number, month: number, day: number, hour: number, minute: number, zone?: string): number {
  const wanted = Date.UTC(year, month, day, hour, minute)
  let time = wanted
  // The zone's distance depends on the day, so it is looked up twice.
  for (let i = 0; i < 2; i++) {
    const p = partsAt(time, zone)
    time += wanted - Date.UTC(p.year, p.month, p.day, p.hour, p.minute)
  }
  return time
}
