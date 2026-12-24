import { formatLocaleOf, resolveLocale, type Locale } from '~/i18n/locales'
import type { MessageLookup } from '~/utils/chatTextRules'
import { usePrefs } from '@/state/prefs'
import { systemLanguages } from './system'
import { translate, type Key, type Translate } from './translate'

/**
 * Mango's own words in English, German and Russian: `useT()` in components, `t()` everywhere else. The language is the
 * one picked in Settings, else the phone's. Only for Mango's text: never for a chat, a file, git or an agent's output.
 */
export type { Params } from './format'
export type { Key, Translate } from './translate'

const localeOf = (pref: Locale | 'system') => resolveLocale(pref, systemLanguages())

// One function per language, so that it changes exactly when the language does.
const IN: Record<Locale, Translate> = {
  en: (key, params, count) => translate('en', key, params, count),
  de: (key, params, count) => translate('de', key, params, count),
  ru: (key, params, count) => translate('ru', key, params, count),
}

/** The language shown, for a component that has to know it. */
export const useLocale = (): Locale => usePrefs(s => localeOf(s.locale))

/** For components: `const tr = useT()`, then `tr('m.home.empty')`. Shows the new words when the language changes. */
export const useT = (): Translate => IN[useLocale()]

/** For stores and other code. Call it when the text is needed, never at module level, where it would keep one language. */
export const t: Translate = (key, params, count) => IN[localeOf(usePrefs.getState().locale)](key, params, count)

/** `t` as the desktop's shared texts call theirs (`~/utils/chatTextRules`, `timeText`, `usageWords`): a number in place of the values is the count. */
export const lookup: MessageLookup = (key, values) =>
  (typeof values === 'number' ? t(key as Key, undefined, values) : t(key as Key, values))

/** For `toLocale…` and `Intl`: the shown language, in the phone's own region of it where it has one. */
export function formatLocale(): string {
  const tag = formatLocaleOf(localeOf(usePrefs.getState().locale), systemLanguages())
  return /^[a-z]{2,3}(-[a-z\d]{2,8})*$/i.test(tag) ? tag : localeOf(usePrefs.getState().locale)
}
