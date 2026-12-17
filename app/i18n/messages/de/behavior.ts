import type { Messages } from '../en/index.ts'

export const behavior: Messages['behavior'] = {
  description: 'Womit neue Chats starten, wie das Eingabefeld sendet und was ein Chat zeigt, während der Agent arbeitet.',
  newChats: 'Neue Chats',
  agent: {
    label: 'Agent',
    hint: 'Du kannst in jedem Chat einen anderen Agenten wählen.',
    missing: '{name} ist noch nicht installiert, neue Chats können damit also nicht starten. Installiere ihn unter {agents}.',
    signedOut: '{name} ist noch nicht angemeldet. Melde dich unter {agents} an, bevor du einen Chat damit startest.',
    noKey: 'Für {name} ist noch kein Schlüssel gespeichert, neue Chats können damit nicht laufen. Füge unter {agents} einen hinzu.',
  },
  permissions: {
    label: 'Berechtigungen',
    note: 'Du kannst das in jedem Chat ändern. Ein Projekt kann unter {projects} eigene haben.',
  },
  composer: 'Eingabefeld',
  sendKey: {
    label: 'Senden mit',
    hint: 'Die andere Kombination fügt eine neue Zeile ein.',
  },
  followUp: {
    label: 'Während der Agent arbeitet',
    hint: 'Lenken geht beim nächsten Schritt in den laufenden Durchgang, Einreihen wartet, bis er endet, Sofort stoppt ihn und sendet gleich. {shortcut} sendet eine Nachricht stattdessen mit {other}; der Pfeil neben Senden bietet alle drei.',
    queue: 'Einreihen',
    steer: 'Lenken',
    now: 'Sofort',
  },
  activity: 'Aktivität',
  toolCalls: {
    label: 'Werkzeugaufrufe',
    hint: '„Erfolgreiche ausblenden“ behält Fehlschläge, Zen zeigt nur Endantworten. Freigaben, Fragen und Fehler sind immer sichtbar.',
    all: 'Alle zeigen',
    'hide-ok': 'Erfolgreiche ausblenden',
    hide: 'Alle ausblenden',
    zen: 'Zen',
  },
  breaks: {
    title: 'Lange Pausen',
    label: 'Große Claude-Code-Chats nach einer Pause',
    hint: 'Nach etwa einer Stunde wird der ganze Chat erneut gelesen. Vorher zu komprimieren behält eine Zusammenfassung und verbraucht weniger, kann aber Details verlieren. Automatisch verbraucht ungefragt etwas von deinem Limit.',
    ask: 'Bei Rückkehr fragen',
    auto: 'Automatisch komprimieren',
    off: 'Aus',
    above: 'Ab',
    aboveHint: 'Ein Projekt kann eine eigene Größe haben.',
    tokens: '{n} Tokens',
  },
}
