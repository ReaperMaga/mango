import type { Messages } from '../en/index.ts'

export const general: Messages['general'] = {
  description: 'Sprache, Fenster und die Fragen, die Mango stellt, bevor es deine Chats ändert.',
  language: {
    title: 'Sprache',
    hint: 'Antworten der Agenten und Terminalausgaben werden nicht übersetzt.',
    label: 'Sprache der Oberfläche',
    system: 'System',
  },
  modes: {
    plan: {
      label: 'Planen',
      hint: 'Nur Lesen. Der Agent sieht sich um und schlägt einen Plan vor, ändert aber nichts.',
    },
    ask: {
      label: 'Erst fragen',
      hint: 'Der Agent fragt vor jeder Änderung und jedem Befehl.',
    },
    edits: {
      label: 'Änderungen erlauben',
      hint: 'Der Agent ändert Dateien ohne Nachfrage, fragt aber weiterhin vor Befehlen.',
    },
    auto: {
      label: 'Vollautomatisch',
      hint: 'Der Agent fragt nie. Er ändert Dateien und führt Befehle selbstständig aus.',
    },
  },
  confirm: {
    title: 'Bestätigungen',
    archive: 'Vor dem Archivieren eines Chats',
    delete: 'Vor dem Löschen eines Chats',
    deleteHint: 'Beim Löschen sind der Chat und seine Nachrichten endgültig weg.',
  },
  windows: {
    sidebar: 'Seitenleistenansicht',
    project: 'Einzelnes Projekt',
    default: 'Standard',
    workspace: 'Arbeitsbereich',
    projectHint: 'Chats des aktiven Projekts anzeigen.',
    workspaceHint: 'Chats in diesem Fenster nach Projekt gruppieren.',
    newWindowHint: 'Wähle unter „Projekt öffnen in“ den Eintrag „Diesem Fenster“, um Projekte hier zu gruppieren.',
    title: 'Fenster',
    openIn: 'Projekt öffnen in',
    openInHint: 'Wenn in diesem Fenster schon andere Projekte offen sind.',
    ask: 'Jedes Mal fragen',
    this: 'Diesem Fenster',
    new: 'Neuem Fenster',
  },
}
