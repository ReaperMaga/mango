import type { Locale } from '~/i18n/locales'
import { format, type Params } from './format'
import { phone } from './messages'
import { desktop, type Desktop } from './messages/desktop'
import type { Area } from './messages/area'

/** Every message by its key, in the language asked for. Plain TypeScript, no React: `index.ts` knows the current language. */

type DesktopKey<T, Path extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Path}${K}` : DesktopKey<T[K], `${Path}${K}.`>
}[keyof T & string]
type Phone = typeof phone
export type PhoneKey = { [A in keyof Phone]: `m.${A}.${keyof Phone[A] & string}` }[keyof Phone]
/** The desktop's keys as they are (`shell.status.error`), the phone's own from `m.` (`m.home.empty`). */
export type Key = DesktopKey<Desktop> | PhoneKey
export type Translate = (key: Key, params?: Params, count?: number) => string

type Tree = { readonly [key: string]: string | Tree }
/** Where each language stands in a `Row`. */
export const COLUMN = { en: 0, de: 1, ru: 2 } as const

function collect(tree: Tree, prefix: string, into: Map<string, string>) {
  for (const [name, value] of Object.entries(tree)) {
    if (typeof value === 'string') into.set(prefix + name, value)
    else collect(value, `${prefix}${name}.`, into)
  }
}

function build(locale: Locale): ReadonlyMap<string, string> {
  const all = new Map<string, string>()
  collect(desktop[locale], '', all)
  for (const [area, rows] of Object.entries(phone) as Array<[string, Area]>) {
    for (const [name, row] of Object.entries(rows)) all.set(`m.${area}.${name}`, row[COLUMN[locale]])
  }
  return all
}

const built: Partial<Record<Locale, ReadonlyMap<string, string>>> = {}

/** Every message of a language by its key, put together the first time that language is shown. */
export const messagesOf = (locale: Locale): ReadonlyMap<string, string> => (built[locale] ??= build(locale))

/** A message in one language, in English where that language has none, else the key itself. */
export function translate(locale: Locale, key: string, params?: Params, count?: number): string {
  const own = messagesOf(locale).get(key)
  if (own) return format(locale, own, params, count)
  const english = messagesOf('en').get(key)
  return english ? format('en', english, params, count) : key
}
