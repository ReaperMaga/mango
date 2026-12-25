import { I18nManager, Platform, Settings } from 'react-native'

/**
 * The phone's languages, in the order the person prefers them. iOS: read from its settings, because `Intl` there
 * answers with a language the app's bundle names (`mobile/locales`), whatever stands first there. Android: the system's first.
 */
function read(): readonly string[] {
  try {
    const found: unknown = Platform.OS === 'ios'
      ? Settings.get('AppleLanguages')
      : (I18nManager.getConstants() as { localeIdentifier?: string | null }).localeIdentifier
    const tags = (Array.isArray(found) ? found : [found])
      .flatMap(tag => (typeof tag === 'string' && tag ? tag.replace(/_/g, '-').replace(/-?#.*$/, '') : []))
    return tags.length ? tags : [Intl.DateTimeFormat().resolvedOptions().locale]
  } catch {
    return []
  }
}

/** Neither changes while the app runs: both systems restart it, or its screens, for a new language. */
let languages: readonly string[] | undefined
export const systemLanguages = (): readonly string[] => (languages ??= read())
