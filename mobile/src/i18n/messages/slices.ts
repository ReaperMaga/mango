import type { Area } from './area'

/** A run of slices on the phone. Most of its words are the desktop's (`slices.*`). */
export const slices = {
  provider: [
    '{agent} runs with an API key, and keys stay on your computers. Start or resume this run there.',
    '{agent} läuft mit einem API-Schlüssel, und Schlüssel bleiben auf deinen Computern. Starte diesen Lauf dort, oder setze ihn dort fort.',
    '{agent} работает с ключом API, а ключи остаются на ваших компьютерах. Запустите или продолжите этот запуск там.',
  ],
  opens: ['Shows its details', 'Zeigt Einzelheiten', 'Показывает подробности'],
  output: ['Shows what it printed', 'Zeigt die Ausgabe', 'Показывает вывод'],
  leaveOutHint: ['The plan goes on without it', 'Der Plan geht ohne das weiter', 'План останется без этого'],
  detail: ['Details', 'Einzelheiten', 'Подробности'],
  unknownPart: ['This is not part of the run any more.', 'Das gehört nicht mehr zum Lauf.', 'Этого в запуске больше нет.'],
  toRun: ['Show the run', 'Lauf zeigen', 'Показать запуск'],
  noGit: ['Open its terminal', 'Terminal öffnen', 'Открыть терминал'],
} as const satisfies Area
