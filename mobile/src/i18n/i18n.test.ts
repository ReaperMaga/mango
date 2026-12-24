import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePrefs } from '@/state/prefs'
import { keyOfText } from '@/state/strings'
import { format, formsOf, paramsOf } from './format'
import { formatLocale, t } from './index'
import { phone } from './messages'
import type { Area } from './messages/area'
import { messagesOf, translate } from './translate'

const LOCALES = ['en', 'de', 'ru'] as const
const src = fileURLToPath(new URL('..', import.meta.url))
const rows = Object.entries(phone).flatMap(([area, file]) =>
  Object.entries(file as Area).map(([name, row]) => [`m.${area}.${name}`, row] as const))

afterEach(() => {
  usePrefs.setState({ locale: 'system' })
  vi.unstubAllGlobals()
})

describe('the messages', () => {
  it('has every one of the phone\'s in three languages', () => {
    const bad = rows.filter(([, row]) => row.length !== 3 || row.some(text => typeof text !== 'string' || !text.trim())).map(([key]) => key)
    expect(bad).toEqual([])
  })

  it('has the same keys in every language, the desktop\'s included', () => {
    const english = [...messagesOf('en').keys()].sort()
    for (const locale of LOCALES) expect([...messagesOf(locale).keys()].sort()).toEqual(english)
  })

  it('takes the same parameters in every language', () => {
    // A count may be left out of one form ("a day ago"), so the names are compared over all forms.
    const bad = rows.filter(([, row]) => new Set(row.map(text => paramsOf(text).join())).size > 1).map(([key]) => key)
    expect(bad).toEqual([])
  })

  it('has one or two plural forms in English and German, one or three in Russian', () => {
    const bad = rows.filter(([, [en, de, ru]]) =>
      ![1, 2].includes(formsOf(en).length) || ![1, 2].includes(formsOf(de).length) || ![1, 3].includes(formsOf(ru).length)).map(([key]) => key)
    expect(bad).toEqual([])
  })

  it('gives a text with plurals in English its plurals in Russian too', () => {
    const bad = rows.filter(([, [en, , ru]]) => formsOf(en).length > 1 && formsOf(ru).length === 1).map(([key]) => key)
    expect(bad).toEqual([])
  })

  it('knows every key the phone\'s code names', () => {
    const known = messagesOf('en')
    const missing = globSync('**/*.{ts,tsx}', { cwd: src }).filter(file => !file.endsWith('.test.ts')).flatMap(file =>
      [...readFileSync(src + file, 'utf8').matchAll(/\b(?:t|tr)\(\s*'([A-Za-z]\w*(?:\.[\w-]+)+)'/g)]
        .map(m => m[1]!).filter(key => !known.has(key)).map(key => `${file}: ${key}`))
    expect(missing).toEqual([])
  })
})

describe('format', () => {
  it('fills in names and literals', () => {
    expect(format('en', 'Open {name} on {host}', { name: 'app', host: 'lab' })).toBe('Open app on lab')
    expect(format('en', 'user{\'@\'}host, not {\'{name}\'}', { name: 'x' })).toBe('user@host, not {name}')
    expect(format('en', 'No {\' | \'} here', {})).toBe('No  |  here')
    expect(format('en', '{a} and {b}', { a: '{b}', b: '$&' })).toBe('{b} and $&')
    expect(format('en', '[{gone}] [{toString}]')).toBe('[] []')
  })

  it('takes one of two forms', () => {
    const files = '{n} file | {n} files'
    expect([0, 1, 2, 21].map(n => format('en', files, {}, n))).toEqual(['0 files', '1 file', '2 files', '21 files'])
    expect(format('de', '{n} Datei | {n} Dateien', { n: 5 })).toBe('5 Dateien')
    expect(format('en', files, { n: '1,200' }, 1200)).toBe('1,200 files')
    expect(format('en', files)).toBe(' file')
  })

  it('takes one of three forms: none, one, many', () => {
    expect([0, 1, 7].map(n => format('en', 'none | one | {n} of them', {}, n))).toEqual(['none', 'one', '7 of them'])
  })

  it('counts in Russian', () => {
    const files = '{n} файл | {n} файла | {n} файлов'
    expect([0, 1, 2, 5, 11, 21, 104, 112].map(n => format('ru', files, {}, n)))
      .toEqual(['0 файлов', '1 файл', '2 файла', '5 файлов', '11 файлов', '21 файл', '104 файла', '112 файлов'])
  })
})

describe('t', () => {
  it('follows the picked language', () => {
    usePrefs.setState({ locale: 'en' })
    expect(t('m.home.empty')).toBe('No chats yet')
    expect(t('shell.status.error')).toBe('Failed')
    expect(t('m.mission.members', {}, 2)).toBe('2 members')
    usePrefs.setState({ locale: 'de' })
    expect(t('m.home.empty')).toBe('Noch keine Chats')
    expect(t('runUI.answer')).toBe('Antworten')
    expect(t('m.mission.members', {}, 1)).toBe('1 Mitglied')
    usePrefs.setState({ locale: 'ru' })
    expect(t('m.home.empty')).toBe('Чатов пока нет')
    expect(t('m.mission.members', {}, 22)).toBe('22 участника')
  })

  it('takes the system\'s language, and English where Mango has none of them', () => {
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'de-AT', 'ru'] })
    expect(t('common.actions.cancel')).toBe('Abbrechen')
    expect(formatLocale()).toBe('de-AT')
    vi.stubGlobal('navigator', { languages: ['fr-FR'] })
    expect(t('common.actions.cancel')).toBe('Cancel')
    expect(formatLocale()).toBe('en')
  })

  it('never formats with a tag Intl would refuse', () => {
    vi.stubGlobal('navigator', { languages: ['de-@posix'] })
    expect(formatLocale()).toBe('de')
  })

  it('falls back to English, then to the key', () => {
    const german = messagesOf('de') as Map<string, string>
    const text = german.get('m.mission.members')!
    german.delete('m.mission.members')
    try {
      expect(translate('de', 'm.mission.members', {}, 3)).toBe('3 members')
    } finally {
      german.set('m.mission.members', text)
    }
    expect(translate('de', 'm.home.nothing')).toBe('m.home.nothing')
    expect(translate('de', 'toString')).toBe('toString')
  })
})

describe('the old useStrings', () => {
  it('finds the messages of English texts', () => {
    expect(keyOfText('Settings')).toBe('settings.title')
    expect(keyOfText('Mark read')).toBe('m.mission.markRead')
    expect(keyOfText('a chat title')).toBeUndefined()
    expect(keyOfText('toString')).toBeUndefined()
  })

  it('names only messages there are', () => {
    const shared = readFileSync(`${src}state/strings.ts`, 'utf8').matchAll(/^ {2}'.*': '([\w.-]+)',$/gm)
    expect([...shared].map(m => m[1]!).filter(key => !messagesOf('en').has(key))).toEqual([])
  })
})
