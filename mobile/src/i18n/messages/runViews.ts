import type { Area } from './area'

/** A run's timeline, results and find, and the list of runs. Most of its words are the desktop's (`teamUI`, `runUI`). */
export const runViews = {
  none: ['No runs yet', 'Noch keine Läufe', 'Запусков пока нет'],
  showAll: ['Show the runs', 'Läufe anzeigen', 'Показать запуски'],
  phases: ['Phases', 'Phasen', 'Этапы'],
  // A member's line in the timeline, read out
  worked: [
    '{name}, {n} step, {time} of work | {name}, {n} steps, {time} of work',
    '{name}, {n} Schritt, {time} Arbeit | {name}, {n} Schritte, {time} Arbeit',
    '{name}, {n} шаг, {time} работы | {name}, {n} шага, {time} работы | {name}, {n} шагов, {time} работы',
  ],
  workedCounted: ['{n} decided how long the run took', '{n} bestimmte die Dauer des Laufs | {n} bestimmten die Dauer des Laufs', 'на длительность запуска повлиял {n} | на длительность запуска повлияли {n} | на длительность запуска повлияли {n}'],
  workedLikely: ['{n} probably decided how long the run took', '{n} bestimmte wahrscheinlich die Dauer des Laufs | {n} bestimmten wahrscheinlich die Dauer des Laufs', 'на длительность запуска, вероятно, повлиял {n} | на длительность запуска, вероятно, повлияли {n} | на длительность запуска, вероятно, повлияли {n}'],
  showsSteps: ['Shows the steps with their times', 'Zeigt die Schritte mit ihren Zeiten', 'Показывает шаги и их время'],
  counted: ['decided the length', 'bestimmte die Dauer', 'повлиял на длительность'],
  likely: ['probably decided the length', 'bestimmte wohl die Dauer', 'вероятно, повлиял на длительность'],
  // The desktop's `teamUI.time.lead` calls them brighter, which the light theme draws darker; here they are taller in both.
  lead: ['One line for each member of the team. The taller steps decided how long the run took: making any other one faster changes nothing.', 'Eine Zeile für jedes Mitglied des Teams. Die höheren Schritte bestimmten die Dauer des Laufs: Schnellere andere Schritte ändern nichts.', 'По строке на каждого участника команды. Более высокие шаги определили длительность запуска: ускорение остальных ничего не изменит.'],
  estimated: ['Which steps stand out is an estimate: it comes from their order alone.', 'Welche Schritte hervorgehoben sind, ist geschätzt: nur aus ihrer Reihenfolge.', 'Выделенные шаги выбраны приблизительно: только по порядку шагов.'],
  // Pictures of the same thing
  before: ['Before', 'Vorher', 'До'],
  after: ['After', 'Nachher', 'После'],
  moreFiles: ['And {n} more file. | And {n} more files.', 'Und {n} weitere Datei. | Und {n} weitere Dateien.', 'И ещё {n} файл. | И ещё {n} файла. | И ещё {n} файлов.'],
  // Find
  hits: ['What was found', 'Gefunden', 'Найдено'],
  prevHit: ['Previous match', 'Vorheriger Treffer', 'Предыдущее совпадение'],
  nextHit: ['Next match', 'Nächster Treffer', 'Следующее совпадение'],
  closeFind: ['Close find', 'Suche schließen', 'Закрыть поиск'],
} satisfies Area
