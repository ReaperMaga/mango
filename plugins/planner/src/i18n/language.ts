/** The language the planner speaks: the one of Mango around it, which names it on the page (`<html lang>`). */

export type Language = 'en' | 'de' | 'ru'
const LANGUAGES: readonly string[] = ['en', 'de', 'ru'] satisfies Language[]

/** Plain until `main.ts` puts a ref here: a server's client (`data/remote.ts`) says things too, and runs in Node with nothing installed. */
let language: { value: Language } = { value: 'en' }
/** From here on whatever Vue draws follows a change of language. */
export function keepLanguageIn(ref: { value: Language }) {
  ref.value = language.value
  language = ref
}

function read() {
  const now = (document.documentElement.lang ?? '').toLowerCase().split('-')[0]!
  language.value = LANGUAGES.includes(now) ? now as Language : 'en'
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  read()
  new MutationObserver(read).observe(document.documentElement, { attributeFilter: ['lang'] })
}
export const setLanguage = (now: Language) => { language.value = now }
export const currentLanguage = (): Language => language.value

/** For dates and `Intl`: the computer's own region of that language, where it has one. */
export function formatTag(): string {
  const now = language.value
  return globalThis.navigator?.languages?.find(l => l.toLowerCase().split('-')[0] === now) ?? now
}

export type Said<T> = Record<Language, T>

/**
 * The words of the language that shows, read when they are needed: in a template or a computed they follow a change of
 * it. A group of them (`strings.server`) can be kept, a single word cannot.
 */
export function spoken<T extends object>(all: Said<T>): T {
  const groups = new Map<PropertyKey, object>()
  return new Proxy(all.en, {
    get(en, key) {
      const own = (en as Record<PropertyKey, unknown>)[key]
      if (own === null || typeof own !== 'object') return (all[language.value] as Record<PropertyKey, unknown>)[key]
      let group = groups.get(key)
      if (!group) {
        const of = (l: Language) => (all[l] as Record<PropertyKey, object>)[key]!
        groups.set(key, group = spoken({ en: of('en'), de: of('de'), ru: of('ru') }))
      }
      return group
    },
  })
}

const RUSSIAN = new Intl.PluralRules('ru')

/** `3 files`. Russian has three forms: 1 файл, 2 файла, 5 файлов. */
export const counted = {
  en: (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`,
  de: (n: number, one: string, many: string) => `${n.toLocaleString('de')} ${n === 1 ? one : many}`,
  ru: (n: number, one: string, few: string, many: string) => `${n.toLocaleString('ru')} ${pluralRu(n, one, few, many)}`,
}
/** The form alone, where the number is not beside it. */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const rule = RUSSIAN.select(n)
  return rule === 'one' ? one : rule === 'few' ? few : many
}
