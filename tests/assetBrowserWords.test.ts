import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import * as de from '../plugins/asset-browser/src/i18n/de.ts'
import { reword, setLanguage, spoken } from '../plugins/asset-browser/src/i18n/language.ts'
import * as ru from '../plugins/asset-browser/src/i18n/ru.ts'
import { en as dialogs } from '../plugins/asset-browser/src/dialogs/strings.ts'
import { en as preview } from '../plugins/asset-browser/src/preview/strings.ts'
import { words } from '../plugins/asset-browser/src/store/words.ts'
import { en as main, strings } from '../plugins/asset-browser/src/strings.ts'
import { en as unity, strings as unityStrings } from '../plugins/asset-browser/src/unity/strings.ts'

afterEach(() => setLanguage('en'))

const shape = (o: object, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? shape(v, `${at}${k}.`) : [`${at}${k}: ${typeof v}`])).sort()

test('every language says everything, and says it with what it is given', () => {
  for (const [name, all] of Object.entries({ main, preview, dialogs, unity })) {
    for (const other of [de, ru]) assert.deepEqual(shape(other[name as 'main']), shape(all), name)
  }
  assert.deepEqual(shape(de.words), shape(ru.words))
  const names = (o: object, at = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => {
    if (v && typeof v === 'object') return names(v, `${at}${k}.`)
    // A name or a reason that goes in has to come out.
    return typeof v === 'function' && v.length ? [[`${at}${k}`, String(v('<x>', '<y>', '<z>'))] as [string, string]] : []
  })
  for (const all of [{ replaceTitle: main.replaceTitle, dropInto: main.dropInto }, { replaceTitle: de.main.replaceTitle, dropInto: de.main.dropInto }, { replaceTitle: ru.main.replaceTitle, dropInto: ru.main.dropInto }, de.words, ru.words]) {
    for (const [key, said] of names(all).filter(([k]) => !/Failed$|^deleted|^trashed/.test(k) || /rename|meta/.test(k))) assert.match(said, /<x>/, key)
  }
})

test('the language that shows is the one that is read', () => {
  assert.equal(strings.addFiles, 'Add files')
  setLanguage('de')
  assert.equal(strings.addFiles, 'Dateien hinzufügen')
  assert.equal(strings.files(1200), '1.200 Dateien')
  assert.equal(words.moveFailed(1), '1 Element konnte nicht verschoben werden')
  setLanguage('ru')
  assert.deepEqual([1, 2, 5, 11, 21, 104].map(n => strings.files(n)), ['1 файл', '2 файла', '5 файлов', '11 файлов', '21 файл', '104 файла'])
  assert.deepEqual([1, 3, 5].map(n => strings.added(n)), ['Добавлен 1 файл', 'Добавлено 3 файла', 'Добавлено 5 файлов'])
  assert.equal(unityStrings.changedNames(21), 'Изменено 21 имя, чтобы файлы работали в любой системе.')
})

test('where it runs, some of it can be said another way', () => {
  const said = spoken({ en: { a: 'save', b: 'b' }, de: { a: 'speichern', b: 'b' }, ru: { a: 'сохранить', b: 'b' } })
  reword(said, { en: { a: 'download' }, de: { a: 'herunterladen' }, ru: {} })
  assert.deepEqual([said.a, said.b], ['download', 'b'])
  setLanguage('de')
  assert.equal(said.a, 'herunterladen')
  setLanguage('ru')
  assert.equal(said.a, 'сохранить')
})
