/** The language the Asset Browser speaks: the one of Mango around it, which names it on the page (`<html lang>`). */

import { shallowRef } from 'vue'

export type Language = 'en' | 'de' | 'ru'
const LANGUAGES: readonly string[] = ['en', 'de', 'ru'] satisfies Language[]

const language = shallowRef<Language>('en')

function read() {
  const now = document.documentElement.lang.toLowerCase().split('-')[0]!
  language.value = LANGUAGES.includes(now) ? now as Language : 'en'
}
if (typeof document !== 'undefined') {
  read()
  new MutationObserver(read).observe(document.documentElement, { attributeFilter: ['lang'] })
}
export const setLanguage = (now: Language) => { language.value = now }

/** For dates and `Intl`: the computer's own region of that language, where it has one. */
export function formatTag(): string {
  const now = language.value
  return globalThis.navigator?.languages?.find(l => l.toLowerCase().split('-')[0] === now) ?? now
}

export type Said<T> = Record<Language, T>
const own = new WeakMap<object, Said<object>>()

/** The words of the language that shows, read when they are needed: in a template or a computed they follow a change of it. */
export function spoken<T extends object>(all: Said<T>): T {
  const instead: Said<Partial<T>> = { en: {}, de: {}, ru: {} }
  const words = new Proxy(all.en, {
    get: (_, key) => (instead[language.value] as Record<PropertyKey, unknown>)[key] ?? (all[language.value] as Record<PropertyKey, unknown>)[key],
  })
  own.set(words, instead)
  return words
}

/** Says some of it another way, where the place it runs in needs that. */
export function reword<T extends object>(words: T, how: Said<Partial<T>>) {
  const instead = own.get(words)
  if (instead) for (const l of LANGUAGES as Language[]) Object.assign(instead[l], how[l])
}

const RUSSIAN = new Intl.PluralRules('ru')

/** `3 files`. Russian has three forms: 1 файл, 2 файла, 5 файлов. */
export const counted = {
  en: (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`,
  de: (n: number, one: string, many: string) => `${n.toLocaleString('de')} ${n === 1 ? one : many}`,
  ru: (n: number, one: string, few: string, many: string) => {
    const rule = RUSSIAN.select(n)
    return `${n.toLocaleString('ru')} ${rule === 'one' ? one : rule === 'few' ? few : many}`
  },
}
