import { russianPlural, type Locale } from '~/i18n/locales'

/**
 * Fills in a message the way vue-i18n does on the desktop, whose messages the phone shares: `{name}`,
 * `{'literal'}`, and plural forms parted by ` | `. Plain TypeScript, no React.
 */
export type Params = Readonly<Record<string, string | number>>

/** `{'|'}` or `{name}`. */
const PLACEHOLDER = /\{\s*(?:'([^']*)'|(\w+))\s*\}/g

/** The plural forms of a message; a `|` inside `{'…'}` parts nothing. */
export function formsOf(message: string): string[] {
  if (!message.includes(' | ')) return [message]
  const forms = ['']
  for (const part of message.split(/(\{'[^']*'\}| \| )/)) {
    if (part === ' | ') forms.push('')
    else forms[forms.length - 1] += part
  }
  return forms
}

/** The names a message takes. */
export const paramsOf = (message: string): string[] =>
  [...new Set([...message.matchAll(PLACEHOLDER)].flatMap(m => m[2] ?? []))].sort()

/** Which of `forms` a count takes: Russian's own rule, else one and many, or none, one and many. */
function pluralIndex(locale: Locale, count: number, forms: number): number {
  if (locale === 'ru') return russianPlural(count)
  const n = Math.abs(count)
  if (forms === 2) return n === 1 || (n > 0 && n < 1) ? 0 : 1
  return n ? Math.min(Math.floor(n), 2) : 0
}

/**
 * A message with its values. `count` picks the plural form and fills `{n}` and `{count}` unless they are given
 * themselves; without it, a number given as `n` or `count` picks the form.
 */
export function format(locale: Locale, message: string, params: Params = {}, count?: number): string {
  const forms = formsOf(message)
  const own = (name: string) => (Object.hasOwn(params, name) ? params[name] : undefined)
  const counted = [own('count'), own('n'), count].find(v => typeof v === 'number') ?? 1
  const form = forms.length > 1 ? forms[Math.min(pluralIndex(locale, counted, forms.length), forms.length - 1)]! : message
  return form.replace(PLACEHOLDER, (_, literal: string | undefined, name: string) =>
    literal ?? String(own(name) ?? (name === 'n' || name === 'count' ? count : undefined) ?? ''))
}
