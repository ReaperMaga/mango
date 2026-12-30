/** data, in German. */

import type { Strings } from '../../data/strings.ts'

export const data: Strings = {
  thisComputer: 'Dieser Computer',
  tooManyDocs: (n, most) => `Das sind ${n.toLocaleString('de')} Dokumente auf einmal. Höchstens ${most.toLocaleString('de')} sind möglich, daher wurde nichts geändert.`,
  idTaken: id => `Ein Dokument mit der ID ${id} gibt es schon.`,

  connecting: 'Verbindung zum Planner-Server wird hergestellt…',
  notConnected: 'Der zugehörige Planner-Server ist nicht verbunden.',
  lost: 'Die Verbindung zum Planner-Server ist abgebrochen.',
  unreachable: 'Der Planner-Server ist nicht erreichbar.',
  noAnswer: 'Der Planner-Server hat nicht rechtzeitig geantwortet.',
  webPage: 'Der Planner-Server ist nicht erreichbar: Stattdessen hat eine Webseite geantwortet.',
  otherAnswered: status => `Der Planner-Server ist nicht erreichbar: Etwas anderes hat geantwortet (${status}).`,
  answered: status => `Der Planner-Server hat mit ${status} geantwortet.`,
  tooLarge: 'Das ist mehr, als der Planner-Server auf einmal annimmt.',
  unreadable: 'Der Planner-Server hat etwas geantwortet, das diese Version des Planners nicht lesen kann.',
  notAServer: 'Diese Adresse antwortet nicht wie ein Planner-Server.',
  otherVersion: (theirs, ours) => `Der Planner-Server spricht Version ${theirs} des Protokolls, dieser Planner Version ${ours}. Aktualisiere, was von beiden älter ist.`,
  tokenEnded: 'Der Planner-Server akzeptiert das Zugriffstoken nicht mehr.',
  tokenReads: 'Mit diesem Zugriffstoken lässt der Planner-Server nur Lesen zu.',
  readOnlyIn: space => `Du kannst in ${space} nur lesen.`,

  badAddress: 'Das ist keine Webadresse. Sie sieht so aus: https://planner.example.com.',
  noToken: 'Füge das Zugriffstoken ein, das du vom Server bekommen hast.',
  tokenRefused: 'Der Server hat dieses Zugriffstoken nicht akzeptiert.',
  newToken: 'Füge unter Einstellungen > Planner-Server ein neues Zugriffstoken ein.',
  cloudFirst: 'Verbinde zuerst diesen Computer unter Einstellungen > Mango Cloud.',
  otherCloud: 'Dieser Computer ist jetzt bei einer anderen Mango Cloud angemeldet. Verbinde den Planner unter Einstellungen > Mango Cloud mit ihr.',
  serverFirst: 'Verbinde dich zuerst mit einem Planner-Server.',
  noName: 'Gib den Namen ein, den alle im Bereich sehen sollen.',
  nameWithAt: 'Ein Name beginnt nicht mit @.',
}
