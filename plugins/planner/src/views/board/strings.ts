/** The board's words. */

import { board as de } from '../../i18n/de/board.ts'
import { spoken } from '../../i18n/language.ts'
import { board as ru } from '../../i18n/ru/board.ts'

export const en = {
  board: (collection: string) => `${collection} board`,
  column: (group: string, n: number, word: string) => `${group}, ${n} ${word}`,
  newItem: (word: string) => `New ${word}`,
  newItemIn: (word: string, group: string) => `New ${word} in ${group}`,
  dropHere: (words: string) => `Drop ${words} here or press + to add one`,
  hasText: 'Has text',
  tasks: (done: number, all: number) => `${done} of ${all} tasks done`,
  itemTitle: 'Title',
  addHint: 'Enter adds it, Escape stops',
  addedHidden: (title: string) => `${title} was added`,
  addedHiddenBody: 'The search or filter of this view hides it.',
  open: 'Open',
  columnMenu: (group: string) => `Options of ${group}`,
  rename: 'Rename',
  colour: 'Color…',
  colourOf: (group: string) => `Color of ${group}`,
  setDefault: (words: string) => `Default for new ${words}`,
  collapse: 'Collapse',
  expand: (group: string) => `Expand ${group}`,
  hide: 'Hide column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  deleteGroup: 'Delete',
  addGroup: (word: string) => `Add ${word}`,
  editGroups: (words: string) => `Edit ${words}…`,
  groupName: 'Name',
  hidden: 'Hidden',
  showGroup: (group: string) => `Show ${group}`,
  linkedChats: (n: number) => (n === 1 ? 'A chat is linked' : `${n} chats are linked`),
  selected: (n: number, word: string) => `${n} ${word} selected`,
  /** What is moved, when it is not one with a title. */
  several: (n: number, word: string) => `${n} ${word}`,
  moved: (what: string, group: string) => `${what} moved to ${group}`,
  movedTo: (what: string, group: string, at: number, of: number) => `${what} moved to ${group}, ${at} of ${of}`,
  added: (title: string, group: string) => `${title} added to ${group}`,
  cannotOrder: 'This view is sorted, so the order cannot be changed by hand',
  columnMoved: (group: string, at: number, of: number) => `${group} moved, column ${at} of ${of}`,
  dragging: (what: string) => `Moving ${what}. Escape cancels.`,
  cancelled: 'Move cancelled',
  groupTitle: 'Choose what the columns are',
  groupBody: 'A board has a column for each value of a property.',
  createStatus: 'Create a Status property',
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
