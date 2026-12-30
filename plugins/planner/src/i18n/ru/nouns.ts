/**
 * What a collection calls its items, in the forms Russian needs. Only Mango's own words have them: a word somebody
 * typed cannot be declined, so a sentence that would need that says «запись» instead.
 */

import { counted } from '../language.ts'
import { data } from './data.ts'

export interface Noun {
  /** 1 задача, 2 задачи, 5 задач. */
  one: string; few: string; many: string
  /** Several without a number: задачи, баги. */
  plural: string
  /** Удалить задачу. */
  accusative: string
  /** Новая задача. */
  fresh: string
}

const NOUNS: Record<string, Noun> = {
  задача: { one: 'задача', few: 'задачи', many: 'задач', plural: 'задачи', accusative: 'задачу', fresh: 'Новая задача' },
  баг: { one: 'баг', few: 'бага', many: 'багов', plural: 'баги', accusative: 'баг', fresh: 'Новый баг' },
  заметка: { one: 'заметка', few: 'заметки', many: 'заметок', plural: 'заметки', accusative: 'заметку', fresh: 'Новая заметка' },
  запись: { one: 'запись', few: 'записи', many: 'записей', plural: 'записи', accusative: 'запись', fresh: 'Новая запись' },
}
const ITEM = NOUNS['запись']!

/** `word`: one or several, as `itemWord` gives it. */
export function noun(word: string): Noun {
  return Object.values(NOUNS).find(n => n.one === word || n.plural === word) ?? ITEM
}

/** `5 задач`. */
export function items(n: number, word: string): string {
  const w = noun(word)
  return counted.ru(n, w.one, w.few, w.many)
}

/** As an object, where only the form of one differs: удалить 1 задачу, 2 задачи, 5 задач. */
export function itemsAccusative(n: number, word: string): string {
  const w = noun(word)
  return counted.ru(n, w.accusative, w.few, w.many)
}

/** Where something goes and where it is: this computer has a name of its own that can be declined, a space has not. */
export const toPlace = (place: string) => (place === data.thisComputer ? 'на этот компьютер' : `в «${place}»`)
export const inPlace = (place: string) => (place === data.thisComputer ? 'на этом компьютере' : `в «${place}»`)
