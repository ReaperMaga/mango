import type {
  GraphDestination, GraphDetail, GraphEdge, GraphLiveState, GraphMeasurements, GraphNodeKind,
  GraphNodeState, GraphReason, GraphStatus,
} from '../../types/runGraph.ts'
import type { RunAttempt } from '../../types/orchestration.ts'

type Words = Record<string, [string, string, string]>

type GraphLabels = {
  times: Record<keyof typeof times, string>
  inspect: Record<keyof typeof inspect, string>
  kind: Record<GraphNodeKind, string>
  status: Record<GraphStatus, string>
  reason: Record<GraphReason['code'], string>
  edge: Record<GraphEdge['kind'] | 'planned', string>
  freshness: Record<GraphLiveState['freshness'], string>
  history: Record<GraphLiveState['history'], string>
  detail: Record<GraphDetail['kind'], string>
  destination: Record<GraphDestination['view'], string>
  evidence: Record<Extract<GraphDetail, { kind: 'evidence' }>['result'], string>
  metric: Record<keyof GraphMeasurements, string>
  operation: Record<NonNullable<GraphNodeState['operation']>, string>
  wait: Record<NonNullable<RunAttempt['wait']>, string>
  stage: Record<RunAttempt['kind'], string>
}

const labels = {
  hint: ['Arrow keys move between steps, Home and End go to the first and last. Arrow up from an expanded phase’s top row reaches its header. Enter selects. Plus and minus expand or collapse a phase, or zoom. 0 fits the graph, / searches, Escape clears.', 'Pfeiltasten wechseln zwischen Schritten, Pos1 und Ende springen zum ersten und letzten. Pfeil nach oben aus der obersten Reihe einer aufgeklappten Phase erreicht ihre Kopfzeile. Eingabe wählt aus. Plus und Minus klappen eine Phase auf oder zu oder zoomen. 0 zeigt alles, / sucht, Esc hebt auf.', 'Стрелки переходят между шагами, Home и End — к первому и последнему. Стрелка вверх из верхнего ряда раскрытого этапа ведёт к его заголовку. Enter выбирает. Плюс и минус раскрывают или сворачивают этап либо меняют масштаб. 0 показывает весь граф, / — поиск, Escape — сброс.'],
  match: ['Matches the search', 'Passt zur Suche', 'Совпадает с поиском'],
  after: ['After {list}', 'Nach {list}', 'После: {list}'],
  steps: ['{n} step | {n} steps', '{n} Schritt | {n} Schritte', '{n} шаг | {n} шага | {n} шагов'],
  elapsed: ['{time} elapsed', '{time} vergangen', 'прошло {time}'],
  unknownStep: ['Unknown step', 'Unbekannter Schritt', 'Неизвестный шаг'],
  noLive: ['Only the saved structure is available.', 'Kein Live-Zustand: nur die gespeicherte Struktur.', 'Нет текущего состояния: показана только сохранённая структура.'],
  capped: ['Zoom in or use Outline to see the remaining steps.', 'Zu viele Schritte für diese Zoomstufe: vergrößern oder die Gliederung nutzen, um alle zu sehen.', 'При этом масштабе шагов слишком много: увеличьте масштаб или откройте список, чтобы увидеть все.'],
  empty: ['Nothing to show yet.', 'Noch nichts zu zeigen.', 'Пока нечего показать.'],
  estimateDurations: ['Estimated critical path · {time} from recorded durations', 'Kritischer Pfad: Schätzung aus gemessenen Dauern, {time}', 'Критический путь: оценка по измеренной длительности, {time}'],
  estimateDependencies: ['Critical path estimated from dependencies alone', 'Kritischer Pfad: Schätzung nur aus Abhängigkeiten, ohne Dauern', 'Критический путь: оценка только по зависимостям, без длительности'],
  stale: ['Remote copy last read {ago}. Details may be outdated.', 'Remote-Stand zuletzt {ago} gelesen. Angaben eventuell veraltet.', 'Удалённая копия прочитана {ago}. Данные могли устареть.'],
  noDetails: ['No more details recorded', 'Keine weiteren Details erfasst', 'Других сведений нет'],
  plannedNote: ['Planned, yet to start', 'Geplant, noch nicht begonnen', 'Запланировано, ещё не начато'],
  openChat: ['Open chat with {name}', 'Chat mit {name} öffnen', 'Открыть чат с агентом {name}'],
  waitFor: ['Waiting for {node}', 'Wartet auf {node}', 'Ожидание узла «{node}»'],
  because: ['Because of {node}', 'Wegen {node}', 'Причина — «{node}»'],
  fileBy: ['{node} reserved {label}', '{node} hat {label} reserviert', 'Узел «{node}» занял {label}'],
  resourceBy: ['{node} is using {label}', '{node} nutzt {label}', 'Узел «{node}» использует {label}'],
  criticalSteps: ['{n} step on the path | {n} steps on the path', '{n} Schritt auf dem Pfad | {n} Schritte auf dem Pfad', '{n} шаг на пути | {n} шага на пути | {n} шагов на пути'],
  overlap: ['Steps can overlap, so their total may exceed elapsed time.', 'Bei parallelen Schritten kann die Summe die Gesamtdauer übersteigen.', 'Шаги могут пересекаться, поэтому сумма может превышать общее время.'],
  noHistory: ['No timing history recorded', 'Kein Zeitverlauf erfasst', 'История времени не записана'],
  waits: ['Waits', 'Wartezeiten', 'Ожидание'],
  stages: ['Stages', 'Abschnitte', 'Стадии работы'],
  longest: ['Longest steps', 'Längste Schritte', 'Самые долгие шаги'],
  attempts: ['Attempts', 'Versuche', 'Попытки'],
  graph: ['Graph', 'Graph', 'Граф'],
  title: ['Run graph', 'Laufgraph', 'Граф запуска'],
  overview: ['Overview', 'Übersicht', 'Обзор'],
  back: ['Back to overview', 'Zur Übersicht', 'К обзору'],
  open: ['Open run graph', 'Laufgraph öffnen', 'Открыть граф запуска'],
  close: ['Close graph', 'Graph schließen', 'Закрыть граф'],
  readOnly: ['Read-only', 'Schreibgeschützt', 'Только просмотр'],
  simulation: ['Simulation', 'Simulation', 'Симуляция'],
  toolbar: ['Graph controls', 'Graphsteuerung', 'Управление графом'],
  zoomLevel: ['Zoom {n}%', 'Zoom {n} %', 'Масштаб {n} %'],
  activeCount: ['Active {n}', 'Aktiv {n}', 'Активно {n}'],
  blockedCount: ['Blocked {n}', 'Blockiert {n}', 'Заблокировано {n}'],
  outline: ['Outline', 'Gliederung', 'Структура'],
  followHint: ['Keep active work in view', 'Aktive Arbeit im Blick behalten', 'Удерживать активные узлы в поле зрения'],
  search: ['Search nodes', 'Knoten suchen', 'Поиск узлов'],
  clearSearch: ['Clear search', 'Suche löschen', 'Очистить поиск'],
  prevHit: ['Previous match', 'Vorheriger Treffer', 'Предыдущее совпадение'],
  nextHit: ['Next match', 'Nächster Treffer', 'Следующее совпадение'],
  noHits: ['No matching nodes', 'Keine passenden Knoten', 'Совпадений нет'],
  searchHits: ['{n} of {total}', '{n} von {total}', '{n} из {total}'],
  zoomIn: ['Zoom in', 'Vergrößern', 'Приблизить'],
  zoomOut: ['Zoom out', 'Verkleinern', 'Отдалить'],
  fit: ['Fit graph', 'Graph einpassen', 'Вписать граф'],
  reset: ['Reset view', 'Ansicht zurücksetzen', 'Сбросить вид'],
  expand: ['Expand phase', 'Phase aufklappen', 'Развернуть этап'],
  collapse: ['Collapse phase', 'Phase zuklappen', 'Свернуть этап'],
  expandAll: ['Expand all', 'Alle aufklappen', 'Развернуть всё'],
  collapseAll: ['Collapse all', 'Alle zuklappen', 'Свернуть всё'],
  focusActive: ['Show active work', 'Aktive Arbeit zeigen', 'Показать активные узлы'],
  focusBlocked: ['Show blocked work', 'Blockierte Arbeit zeigen', 'Показать заблокированные узлы'],
  follow: ['Follow active work', 'Aktiver Arbeit folgen', 'Следить за работой'],
  highlight: ['Highlight', 'Hervorheben', 'Выделить'],
  ancestors: ['Ancestors', 'Vorgänger', 'Предки'],
  descendants: ['Descendants', 'Nachfolger', 'Потомки'],
  highlightNone: ['No highlight', 'Keine Hervorhebung', 'Без выделения'],
  criticalPath: ['Critical path (estimate)', 'Kritischer Pfad (Schätzung)', 'Критический путь (оценка)'],
  dependencies: ['Estimated from dependencies', 'Aus Abhängigkeiten geschätzt', 'Оценка по зависимостям'],
  durations: ['Estimated from recorded durations', 'Aus erfassten Zeiten geschätzt', 'Оценка по измеренному времени'],
  help: ['Keyboard shortcuts', 'Tastenkürzel', 'Сочетания клавиш'],
  keyboardHelp: ['Use arrow keys to navigate nodes and Enter to inspect.', 'Mit Pfeiltasten zum Knoten wechseln und mit Enter Details anzeigen.', 'Переходите между узлами стрелками. Нажмите Enter для просмотра.'],
  legend: ['Legend', 'Legende', 'Условные обозначения'],
  list: ['Node list', 'Knotenliste', 'Список узлов'],
  inspector: ['Node details', 'Knotendetails', 'Сведения об узле'],
  closeInspector: ['Close details', 'Details schließen', 'Закрыть сведения'],
  selectNode: ['Select a node for details', 'Knoten für Details auswählen', 'Выберите узел для просмотра'],
  owner: ['Owner', 'Zuständig', 'Ответственный'],
  model: ['Model', 'Modell', 'Модель'],
  round: ['Round {n}', 'Runde {n}', 'Раунд {n}'],
  attempt: ['Attempt {n}', 'Versuch {n}', 'Попытка {n}'],
  retryAttempt: ['Retry · attempt {n}', 'Wiederholung · Versuch {n}', 'Повтор · попытка {n}'],
  withAttempt: ['{node} ({attempt})', '{node} ({attempt})', '{node} ({attempt})'],
  region: ['Showing steps near {node}.', 'Schritte in der Nähe von {node}.', 'Шаги рядом с «{node}».'],
  regionStart: ['Showing the start of the run.', 'Anfang des Laufs.', 'Начало запуска.'],
  fitWhole: ['Fit whole run', 'Ganzen Lauf einpassen', 'Вписать весь запуск'],
  openOutline: ['Open outline', 'Gliederung öffnen', 'Открыть структуру'],
  revision: ['Revision {n}', 'Revision {n}', 'Редакция {n}'],
  inputs: ['Inputs', 'Eingaben', 'Входные данные'],
  dependents: ['Dependents', 'Abhängige Knoten', 'Зависимые узлы'],
  truncated: ['Showing an excerpt', 'Auszug angezeigt', 'Показан фрагмент'],
  unavailable: ['Not recorded', 'Nicht erfasst', 'Нет данных'],
  observedAt: ['Last update {time}', 'Letzte Aktualisierung {time}', 'Обновлено {time}'],
  timing: ['Timing', 'Zeiten', 'Время'],
  usage: ['Usage', 'Verbrauch', 'Расход'],
  bottlenecks: ['Bottlenecks', 'Engpässe', 'Задержки'],
  wallHint: ['Elapsed time including pauses', 'Gesamtdauer mit Pausen', 'Время с учётом пауз'],
  activeHint: ['Run time excluding pauses', 'Laufzeit ohne Pausen', 'Время без пауз'],
  agentHint: ['Sum of agent time, including overlapping turns', 'Summe der Agentenzeiten einschließlich paralleler Schritte', 'Сумма времени агентов с учётом параллельной работы'],
} satisfies Words

const kind = {
  goal: ['Goal', 'Ziel', 'Цель'],
  plan: ['Plan', 'Plan', 'План'],
  approval: ['Plan approval', 'Planfreigabe', 'Утверждение плана'],
  phase: ['Phase', 'Phase', 'Этап'],
  assign: ['Assign tasks', 'Aufgaben verteilen', 'Распределение задач'],
  task: ['Task', 'Aufgabe', 'Задача'],
  decision: ['Decision', 'Entscheidung', 'Решение'],
  steer: ['Steering', 'Kursänderung', 'Корректировка'],
  build: ['Implementation', 'Umsetzung', 'Реализация'],
  investigation: ['Investigation', 'Untersuchung', 'Исследование'],
  diagnosis: ['Analysis', 'Analyse', 'Анализ'],
  report: ['Report', 'Bericht', 'Отчёт'],
  integration: ['Integration', 'Integration', 'Интеграция'],
  verification: ['Verification', 'Prüfung', 'Проверка'],
  earlyReview: ['Early review', 'Vorabreview', 'Раннее ревью'],
  review: ['Review', 'Review', 'Ревью'],
  finding: ['Finding', 'Befund', 'Замечание'],
  fix: ['Fix', 'Korrektur', 'Исправление'],
  recheck: ['Recheck', 'Nachprüfung', 'Повторная проверка'],
  repair: ['Reply repair', 'Antwortkorrektur', 'Исправление ответа'],
  commit: ['Commit', 'Commit', 'Коммит'],
  ci: ['CI', 'CI', 'CI'],
  publication: ['Publication', 'Veröffentlichung', 'Публикация'],
  completion: ['Completion check', 'Abschlussprüfung', 'Итоговая проверка'],
  summary: ['Summary', 'Zusammenfassung', 'Сводка'],
  outcome: ['Outcome', 'Ergebnis', 'Итог'],
} satisfies Words

const edge = {
  history: ['History', 'Verlauf', 'История'],
  dependency: ['Dependency', 'Abhängigkeit', 'Зависимость'],
  planned: ['Planned', 'Geplant', 'По плану'],
} satisfies Words

const status = {
  unknown: ['Unknown', 'Unbekannt', 'Неизвестно'],
  planned: ['Planned', 'Geplant', 'Запланировано'],
  queued: ['Queued', 'Eingereiht', 'В очереди'],
  ready: ['Ready', 'Bereit', 'К запуску'],
  running: ['Running', 'Läuft', 'В работе'],
  waiting: ['Waiting', 'Wartet', 'Ожидание'],
  blocked: ['Blocked', 'Blockiert', 'Заблокировано'],
  integrating: ['Integrating', 'Integration läuft', 'Идёт интеграция'],
  reviewing: ['In review', 'Im Review', 'На ревью'],
  verifying: ['Verifying', 'Prüfung läuft', 'Идёт проверка'],
  failed: ['Failed', 'Fehlgeschlagen', 'Ошибка'],
  skipped: ['Skipped', 'Übersprungen', 'Пропущено'],
  paused: ['Paused', 'Pausiert', 'На паузе'],
  interrupted: ['Interrupted', 'Unterbrochen', 'Прервано'],
  stopped: ['Stopped', 'Gestoppt', 'Остановлено'],
  incomplete: ['Incomplete', 'Unvollständig', 'Не завершено'],
  superseded: ['Superseded', 'Ersetzt', 'Заменено'],
  finished: ['Finished', 'Beendet', 'Завершено'],
  unverified: ['Unverified', 'Ungeprüft', 'Не проверено'],
  'accepted-exception': ['Exception accepted', 'Ausnahme akzeptiert', 'Исключение принято'],
} satisfies Words

const reason = {
  prerequisite: ['Waiting for a prerequisite', 'Wartet auf Vorarbeit', 'Ожидание зависимостей'],
  issueSync: ['Waiting for the revised issue to sync', 'Wartet auf die Synchronisierung des geänderten Issues', 'Ожидание синхронизации обновлённой задачи'],
  decision: ['Waiting for a decision', 'Wartet auf Entscheidung', 'Ожидание решения'],
  approval: ['Waiting for approval', 'Wartet auf Freigabe', 'Ожидание утверждения'],
  integration: ['Waiting for integration', 'Wartet auf Integration', 'Ожидание интеграции'],
  file: ['File scope reserved or unknown', 'Dateibereich belegt oder unbekannt', 'Файлы заняты или не указаны'],
  resource: ['Shared resource in use', 'Gemeinsame Ressource belegt', 'Общий ресурс занят'],
  worker: ['Waiting for a worker', 'Wartet auf freien Worker', 'Нет свободных исполнителей'],
  permission: ['Waiting for permission in chat', 'Wartet auf Erlaubnis im Chat', 'Ожидание разрешения в чате'],
  ci: ['Waiting for CI', 'Wartet auf CI', 'Ожидание CI'],
  steering: ['Waiting for updated instructions', 'Wartet auf neue Anweisungen', 'Ожидание новых указаний'],
  'changed-input': ['Inputs changed', 'Eingaben geändert', 'Входные данные изменились'],
  conflict: ['Integration conflict', 'Integrationskonflikt', 'Конфликт интеграции'],
  limit: ['Limit reached', 'Grenze erreicht', 'Достигнут лимит'],
  'no-progress': ['No progress', 'Kein Fortschritt', 'Нет продвижения'],
  timeout: ['Timed out', 'Zeitlimit erreicht', 'Время истекло'],
  'missing-history': ['History unavailable', 'Verlauf fehlt', 'Нет данных об истории'],
  unverified: ['Verification missing', 'Prüfung fehlt', 'Нет подтверждения'],
  unknown: ['Reason unknown', 'Grund unbekannt', 'Причина неизвестна'],
} satisfies Words

const freshness = {
  local: ['Local', 'Lokal', 'Локально'],
  'remote-current': ['Remote snapshot', 'Remote-Stand', 'Удалённый снимок'],
  'remote-stale': ['Remote data may be outdated', 'Remote-Daten eventuell veraltet', 'Удалённые данные могли устареть'],
  unknown: ['Freshness unknown', 'Aktualität unbekannt', 'Актуальность неизвестна'],
} satisfies Words

const history = {
  complete: ['Full history', 'Vollständiger Verlauf', 'Полная история'],
  partial: ['Partial history', 'Lückenhafter Verlauf', 'Частичная история'],
  unknown: ['History coverage unknown', 'Verlaufsumfang unbekannt', 'Полнота истории неизвестна'],
} satisfies Words

const detail = {
  brief: ['Brief', 'Auftrag', 'Задание'],
  report: ['Report', 'Bericht', 'Отчёт'],
  scope: ['File scope', 'Dateibereich', 'Файлы задачи'],
  change: ['Changes', 'Änderungen', 'Изменения'],
  finding: ['Findings', 'Befunde', 'Замечания'],
  fix: ['Fixes', 'Korrekturen', 'Исправления'],
  artifact: ['Artifacts', 'Artefakte', 'Артефакты'],
  evidence: ['Evidence', 'Nachweise', 'Подтверждения'],
  exitCode: ['Exit {n}', 'Exit-Code {n}', 'Код выхода {n}'],
  checkOf: ['Check {n} of {max}', 'Prüfung {n} von {max}', 'Проверка {n} из {max}'],
  reusedSource: ['Reused from an earlier run', 'Aus einem früheren Lauf übernommen', 'Взято из прошлого запуска'],
} satisfies Words

const evidence = {
  reported: ['Reported only', 'Nur berichtet', 'Только по отчёту'],
  unknown: ['Result unknown', 'Ergebnis unbekannt', 'Результат неизвестен'],
  stale: ['Outdated', 'Veraltet', 'Устарело'],
  interrupted: ['Check interrupted', 'Prüfung unterbrochen', 'Проверка прервана'],
  'observed-pass': ['Observed success', 'Erfolg beobachtet', 'Зафиксирован успех'],
  'observed-fail': ['Observed failure', 'Fehler beobachtet', 'Зафиксирована ошибка'],
  manual: ['Confirmed by a person', 'Von einer Person bestätigt', 'Подтверждено человеком'],
  reused: ['Reused success', 'Erfolg übernommen', 'Успех взят из прошлого запуска'],
} satisfies Words

const destination = {
  chat: ['Open chat', 'Chat öffnen', 'Открыть чат'],
  decision: ['View decision', 'Entscheidung ansehen', 'Открыть решение'],
  tasks: ['View task', 'Aufgabe ansehen', 'Открыть задачу'],
  results: ['View results', 'Ergebnisse ansehen', 'Открыть результаты'],
  reviews: ['View reviews', 'Reviews ansehen', 'Открыть ревью'],
  changes: ['View changes', 'Änderungen ansehen', 'Открыть изменения'],
  artifacts: ['View artifacts', 'Artefakte ansehen', 'Открыть артефакты'],
  plan: ['View plan', 'Plan ansehen', 'Открыть план'],
} satisfies Words

const metric = {
  startedAt: ['Started', 'Start', 'Начало'],
  endedAt: ['Ended', 'Ende', 'Окончание'],
  wallMs: ['Elapsed', 'Gesamtdauer', 'Прошло'],
  activeMs: ['Active', 'Aktiv', 'Активное время'],
  agentMs: ['Total agent time', 'Agentenzeit gesamt', 'Суммарное время агентов'],
  turns: ['Turns', 'Schritte', 'Ходы'],
  tokens: ['Tokens', 'Token', 'Токены'],
  costUsd: ['Cost (USD)', 'Kosten (USD)', 'Стоимость (USD)'],
  conflicts: ['Conflicts', 'Konflikte', 'Конфликты'],
  duplicateChecksAvoided: ['Duplicate checks avoided', 'Doppelprüfungen vermieden', 'Сэкономлено проверок'],
  agentWallMs: ['Time with active agents', 'Zeit mit aktiven Agenten', 'Время работы агентов'],
  parallelMs: ['Parallel work', 'Parallele Arbeit', 'Параллельная работа'],
  peakAgents: ['Peak concurrent agents', 'Max. gleichzeitige Agenten', 'Максимум агентов одновременно'],
  firstImplementationMs: ['Time to implementation', 'Zeit bis zur Umsetzung', 'До начала реализации'],
} satisfies Words

const operation = {
  create: ['Create issue', 'Issue erstellen', 'Создание задачи'],
  comment: ['Add comment', 'Kommentar schreiben', 'Комментарий'],
  edit: ['Update issue', 'Issue aktualisieren', 'Обновление задачи'],
  close: ['Close issue', 'Issue schließen', 'Закрытие задачи'],
  publish: ['Publish changes', 'Änderungen veröffentlichen', 'Публикация изменений'],
  open: ['Open pull request', 'Pull Request erstellen', 'Создание запроса на слияние'],
  merge: ['Merge changes', 'Änderungen zusammenführen', 'Слияние изменений'],
} satisfies Words

const wait = {
  dependency: ['Prerequisites', 'Vorarbeiten', 'Зависимости'],
  reservation: ['File reservation', 'Dateireservierung', 'Резервирование файлов'],
  resource: ['Shared resources', 'Gemeinsame Ressourcen', 'Общие ресурсы'],
  capacity: ['Worker availability', 'Verfügbare Worker', 'Свободные исполнители'],
  decision: ['Decisions', 'Entscheidungen', 'Решения'],
  integration: ['Integration', 'Integration', 'Интеграция'],
  ci: ['CI', 'CI', 'CI'],
} satisfies Words

const inspect = {
  in_dependency: ['prerequisite', 'Voraussetzung', 'зависимость'],
  in_history: ['came before', 'davor', 'раньше'],
  in_planned: ['planned', 'geplant', 'запланировано'],
  out_dependency: ['needs this', 'braucht dies', 'зависит от этого'],
  out_history: ['came after', 'danach', 'позже'],
  out_planned: ['planned', 'geplant', 'запланировано'],
  open: ['Open', 'Öffnen', 'Открыть'],
  stale: ['Remote copy as of {at}. This may be out of date.', 'Entfernte Kopie vom {at}. Eventuell veraltet.', 'Удалённая копия от {at}. Сведения могут быть устаревшими.'],
  staleUnknown: ['Remote copy may be out of date.', 'Entfernte Kopie ist eventuell veraltet.', 'Удалённая копия может быть устаревшей.'],
  freshUnknown: ['Not known how current this copy is.', 'Unklar, wie aktuell diese Kopie ist.', 'Неизвестно, насколько актуальна эта копия.'],
  partial: ['Part of this run’s history was not recorded.', 'Ein Teil des Verlaufs wurde nicht erfasst.', 'Часть истории запуска не записана.'],
  noState: ['No live state for this step.', 'Kein aktueller Zustand für diesen Schritt.', 'Нет текущего состояния для этого шага.'],
  missing: ['This step is no longer in the run.', 'Dieser Schritt ist nicht mehr im Lauf.', 'Этого шага больше нет в запуске.'],
  critical: ['On the critical path (estimate)', 'Auf dem kritischen Pfad (Schätzung)', 'На критическом пути (оценка)'],
  r_file: ['{label} is reserved', '{label} ist reserviert', '{label} зарезервирован'],
  r_resource: ['Shared resource {label} in use', 'Gemeinsame Ressource {label} belegt', 'Общий ресурс {label} занят'],
} satisfies Words

const times = {
  basisDependencies: ['From dependencies only, without durations.', 'Nur aus Abhängigkeiten, ohne Dauer.', 'Только по зависимостям, без длительности.'],
  basisDurations: ['From recorded durations.', 'Aus erfassten Dauern.', 'По записанной длительности.'],
  notMeasured: ['Not measured for this step.', 'Für diesen Schritt nicht erfasst.', 'Для этого шага не измерено.'],
  partial: ['Some history is missing. Totals cover recorded steps only, and agent totals are left out.', 'Ein Teil des Verlaufs fehlt. Summen umfassen nur erfasste Schritte, Agentensummen fehlen.', 'Часть истории отсутствует. Итоги учитывают только записанные шаги, суммы по агентам не показаны.'],
  stale: ['Remote copy as of {at}. Times may be behind.', 'Entfernte Kopie vom {at}. Zeiten können veraltet sein.', 'Удалённая копия от {at}. Время может отставать.'],
  staleUnknown: ['Remote copy may be out of date. Times may be behind.', 'Entfernte Kopie ist eventuell veraltet. Zeiten können veraltet sein.', 'Удалённая копия может быть устаревшей. Время может отставать.'],
  running: ['still running', 'läuft noch', 'ещё идёт'],
} satisfies Words

function messages(index: 0 | 1 | 2) {
  const translate = <T extends Words>(words: T) => Object.fromEntries(
    Object.entries(words).map(([key, row]) => [key, row[index]]),
  ) as Record<keyof T, string>
  return {
    ...translate(labels),
    times: translate(times),
    inspect: translate(inspect),
    kind: translate(kind),
    stage: translate({
      ...kind, work: kind.task, check: kind.completion, wrap: kind.summary,
      idle: ['Idle', 'Leerlauf', 'Простой'],
    }),
    edge: translate(edge),
    status: translate(status),
    reason: translate(reason),
    freshness: translate(freshness),
    history: translate(history),
    detail: translate(detail),
    evidence: translate(evidence),
    destination: translate(destination),
    metric: translate(metric),
    operation: translate(operation),
    wait: translate(wait),
  } satisfies GraphLabels
}

export const graphUI = { en: messages(0), de: messages(1), ru: messages(2) }
