/** views, in German. */

import type { Strings } from '../../views/strings.ts'

export const views: Strings = {
  board: 'Board', table: 'Tabelle', calendar: 'Kalender', gallery: 'Galerie', list: 'Liste', timeline: 'Zeitachse',
  showAs: 'Anzeigen als…', addDate: 'Datumseigenschaft hinzufügen', today: 'Heute',
  openFull: 'Ganze Datenbank öffnen', independent: 'Eigene Ansicht erstellen', missing: 'Datenbank nicht verfügbar',
  noDate: 'Ohne Termin', prev: 'Vorheriger Monat', next: 'Nächster Monat',
  noDateField: 'Wähle eine Datumseigenschaft, um Einträge zu planen.',
  noItems: 'Keine Einträge in diesem Monat', more: count => `+${count} weitere`, less: 'Weniger zeigen',
  newItem: word => `${word} hinzufügen`,
  newItemOn: (word, day) => `${word} hinzufügen, ${day}`,
}
