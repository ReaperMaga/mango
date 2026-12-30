/** The table view, in German. */

import type { Strings } from '../../views/table/strings.ts'

const num = (n: number) => n.toLocaleString('de')
const titled = (title: string) => `„${title || 'Ohne Titel'}“`

export const table: Strings = {
  grid: name => `Tabelle ${titled(name)}`,
  title: 'Titel',
  untitled: 'Ohne Titel',
  open: 'Öffnen',
  openItem: title => `${titled(title)} öffnen`,
  newItem: word => `${word} hinzufügen`,
  newItemIn: (word, group) => `${word} in „${group}“ hinzufügen`,
  addProperty: 'Eigenschaft hinzufügen',
  selectRow: title => `${titled(title)} auswählen`,
  selectAll: 'Alle auswählen',
  reorder: 'Zum Umordnen ziehen',
  checked: 'Angehakt',
  unchecked: 'Nicht angehakt',
  noGroup: property => `Ohne ${property || 'Wert'}`,
  edit: column => `„${column}“ bearbeiten`,
  sortAscending: 'Aufsteigend sortieren',
  sortDescending: 'Absteigend sortieren',
  removeSort: 'Sortierung entfernen',
  filter: 'Danach filtern',
  moveLeft: 'Nach links',
  moveRight: 'Nach rechts',
  resetWidth: 'Breite zurücksetzen',

  selected: (n, word) => `${num(n)} ${word} ausgewählt`,
  setProperty: 'Eigenschaft setzen',
  duplicate: 'Duplizieren',
  delete: 'Löschen',
  clear: 'Auswahl aufheben',
  selectionActions: many => `Ausgewählte ${many}`,

  count: (n, word) => `${num(n)} ${word}`,
  countOf: (n, total, word) => `${num(n)} von ${num(total)} ${word}`,
  sum: n => `Summe ${n}`,
  checkedOf: (n, total) => `${num(n)} von ${num(total)}`,
  empty: many => `Noch keine ${many}`,
  notPasted: n => (n === 1 ? '1 Wert passte nicht in seine Spalte' : `${num(n)} Werte passten nicht in ihre Spalten`),
}
