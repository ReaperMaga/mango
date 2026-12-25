import type { Area } from './area'

/** A run's menu, its goal and its settings. Most of its words are the desktop's (`teamUI`, `runUI`). */
export const runMenu = {
  pauseFirst: ['Pause the run to rename it', 'Pausiere den Lauf, um ihn umzubenennen', 'Чтобы переименовать запуск, поставьте его на паузу'],
  archiveAsk: ['Archive this run?', 'Diesen Lauf archivieren?', 'Убрать этот запуск в архив?'],
  archiveHint: [
    'It moves to Earlier runs and can only be read there. The team’s chats and what it made stay.',
    'Er kommt zu den früheren Läufen und lässt sich dort nur noch lesen. Die Chats des Teams und die Ergebnisse bleiben erhalten.',
    'Он уйдёт в прошлые запуски, там его можно только читать. Чаты команды и результаты останутся.',
  ],

  /** The goal, on a run that rests: saving never starts it from a phone. */
  goalRests: [
    'The new goal holds at once, but nothing starts by itself. After Resume the lead hears of it and revises the plan.',
    'Das neue Ziel gilt sofort, aber nichts startet von selbst. Nach dem Fortsetzen erfährt die Leitung davon und passt den Plan an.',
    'Новая цель действует сразу, но само ничего не запустится. После продолжения лид узнает о ней и пересмотрит план.',
  ],
  goalChanged: [
    'The goal was changed meanwhile. Your text is kept: compare it with the current goal, then save again.',
    'Das Ziel wurde inzwischen geändert. Dein Text bleibt erhalten: Vergleiche ihn mit dem aktuellen Ziel und speichere dann erneut.',
    'Цель тем временем изменили. Ваш текст сохранён: сравните его с текущей целью и сохраните ещё раз.',
  ],
  goalFailed: ['The goal was not saved. Your text is kept.', 'Das Ziel wurde nicht gespeichert. Dein Text bleibt erhalten.', 'Цель не сохранена. Ваш текст остался.'],
  goalEmpty: ['Write the goal first.', 'Schreibe zuerst das Ziel.', 'Сначала напишите цель.'],

  settingsFailed: ['The changes were not saved. They are kept here.', 'Die Änderungen wurden nicht gespeichert. Sie bleiben hier erhalten.', 'Изменения не сохранены. Они остались здесь.'],
  settingsOver: ['Only a paused or failed run can be changed.', 'Nur ein pausierter oder fehlgeschlagener Lauf lässt sich ändern.', 'Изменить можно только запуск на паузе или завершившийся ошибкой.'],
  unsaved: ['Save your changes?', 'Änderungen speichern?', 'Сохранить изменения?'],
  unsavedHint: ['Without saving they are lost.', 'Ohne Speichern gehen sie verloren.', 'Без сохранения они пропадут.'],
} satisfies Area
