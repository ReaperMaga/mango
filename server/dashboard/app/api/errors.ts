import { t } from '~/i18n'
import { en } from '~/i18n/messages/en'
import { ApiError } from './http'

type Code = keyof typeof en.dashboard.errors.code
/** The server speaks English; what people meet often is said in their language. */
export const wordsFor = (code: string): string | null => (Object.hasOwn(en.dashboard.errors.code, code) ? t(`dashboard.errors.code.${code as Code}`) : null)

/** What went wrong, as a sentence: the server's own words, or ours when it said nothing. */
export function reason(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return t('dashboard.errors.unreachable')
    if (e.code === 'unauthorized') return t('dashboard.errors.signedOut')
    if (e.code === 'forbidden') return t('dashboard.errors.forbidden')
    const own = wordsFor(e.code)
    if (own) return own
    if (e.message) return e.message
    return t('dashboard.errors.failed')
  }
  return e instanceof Error && e.message ? e.message : t('dashboard.errors.failed')
}
