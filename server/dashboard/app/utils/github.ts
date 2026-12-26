import { t } from '~/i18n'
import { wordsFor } from '@/api/errors'

const KNOWN = ['denied', 'not-invited', 'not-member', 'org-blocked', 'failed', 'taken'] as const

/** What a round trip to GitHub ended with (`?error=`), in plain words. A code we don't know is a failure like any. */
export function githubError(code: unknown): string | null {
  if (typeof code !== 'string' || !code) return null
  return wordsFor(code) ?? t(`dashboard.login.error.${KNOWN.find(k => k === code) ?? 'failed'}`)
}

/** "acme, https://github.com/umbrella" -> ["acme", "umbrella"]; null when one of them can't be an organisation's name. */
export function orgsFrom(text: string): string[] | null {
  const names = text.split(/[\s,]+/).filter(Boolean).map(n => n.replace(/^(https?:\/\/)?(www\.)?github\.com\/(orgs\/)?/i, '').replace(/^@|\/.*$/g, ''))
  if (names.some(n => !/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(n))) return null
  return names.filter((n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) === i)
}
