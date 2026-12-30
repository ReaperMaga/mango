/** The table view's words. */

import { table as de } from '../../i18n/de/table.ts'
import { spoken } from '../../i18n/language.ts'
import { table as ru } from '../../i18n/ru/table.ts'

export const en = {
  grid: (name: string) => `${name || 'Untitled'} table`,
  title: 'Title',
  untitled: 'Untitled',
  open: 'Open',
  openItem: (title: string) => `Open ${title || 'Untitled'}`,
  newItem: (word: string) => `New ${word}`,
  newItemIn: (word: string, group: string) => `New ${word} in ${group}`,
  addProperty: 'Add a property',
  selectRow: (title: string) => `Select ${title || 'Untitled'}`,
  selectAll: 'Select all',
  reorder: 'Drag to reorder',
  checked: 'Checked',
  unchecked: 'Not checked',
  noGroup: (property: string) => `No ${property.toLowerCase()}`,
  edit: (column: string) => `Edit ${column}`,
  sortAscending: 'Sort ascending',
  sortDescending: 'Sort descending',
  removeSort: 'Remove sort',
  filter: 'Filter on this',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  resetWidth: 'Reset width',

  selected: (n: number, word: string) => `${n} ${word} selected`,
  setProperty: 'Set property',
  duplicate: 'Duplicate',
  delete: 'Delete',
  clear: 'Clear selection',
  selectionActions: (many: string) => `Selected ${many}`,

  count: (n: number, word: string) => `${n} ${word}`,
  countOf: (n: number, total: number, word: string) => `${n} of ${total} ${word}`,
  sum: (n: string) => `Sum ${n}`,
  checkedOf: (n: number, total: number) => `${n} of ${total}`,
  empty: (many: string) => `No ${many} yet`,
  notPasted: (n: number) => (n === 1 ? '1 value did not fit its column' : `${n} values did not fit their columns`),
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })
