import type { GraphNodeKind, GraphNodeState, GraphReason, GraphStatus } from '../../types/runGraph.ts'
import type { RunAttempt } from '../../types/orchestration.ts'

type Words = Record<string, [string, string, string]>

type GraphLabels = {
  times: Record<keyof typeof times, string>
  inspect: Record<keyof typeof inspect, string>
  kind: Record<GraphNodeKind, string>
  status: Record<GraphStatus, string>
  reason: Record<GraphReason['code'], string>
  detail: Record<keyof typeof detail, string>
  metric: Record<keyof typeof metric, string>
  operation: Record<NonNullable<GraphNodeState['operation']>, string>
  wait: Record<NonNullable<RunAttempt['wait']>, string>
  stage: Record<RunAttempt['kind'], string>
}

const labels = {
  waitFor: ['Waiting for {node}', 'Wartet auf {node}', 'Ожидание узла «{node}»'],
  because: ['Because of {node}', 'Wegen {node}', 'Причина — «{node}»'],
  fileBy: ['{node} reserved {label}', '{node} hat {label} reserviert', 'Узел «{node}» занял {label}'],
  resourceBy: ['{node} is using {label}', '{node} nutzt {label}', 'Узел «{node}» использует {label}'],
  overlap: ['Steps can overlap, so their total may exceed elapsed time.', 'Bei parallelen Schritten kann die Summe die Gesamtdauer übersteigen.', 'Шаги могут пересекаться, поэтому сумма может превышать общее время.'],
  noHistory: ['No timing history recorded', 'Kein Zeitverlauf erfasst', 'История времени не записана'],
  attempts: ['Attempts', 'Versuche', 'Попытки'],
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

const detail = {
  checkOf: ['Check {n} of {max}', 'Prüfung {n} von {max}', 'Проверка {n} из {max}'],
} satisfies Words

const metric = {
  startedAt: ['Started', 'Start', 'Начало'],
  wallMs: ['Elapsed', 'Gesamtdauer', 'Прошло'],
  activeMs: ['Active', 'Aktiv', 'Активное время'],
  tokens: ['Tokens', 'Token', 'Токены'],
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
  stale: ['Remote copy as of {at}. This may be out of date.', 'Entfernte Kopie vom {at}. Eventuell veraltet.', 'Удалённая копия от {at}. Сведения могут быть устаревшими.'],
  staleUnknown: ['Remote copy may be out of date.', 'Entfernte Kopie ist eventuell veraltet.', 'Удалённая копия может быть устаревшей.'],
  partial: ['Part of this run’s history was not recorded.', 'Ein Teil des Verlaufs wurde nicht erfasst.', 'Часть истории запуска не записана.'],
  critical: ['On the critical path (estimate)', 'Auf dem kritischen Pfad (Schätzung)', 'На критическом пути (оценка)'],
  r_file: ['{label} is reserved', '{label} ist reserviert', '{label} зарезервирован'],
  r_resource: ['Shared resource {label} in use', 'Gemeinsame Ressource {label} belegt', 'Общий ресурс {label} занят'],
} satisfies Words

const times = {
  basisDependencies: ['From dependencies only, without durations.', 'Nur aus Abhängigkeiten, ohne Dauer.', 'Только по зависимостям, без длительности.'],
  basisDurations: ['From recorded durations.', 'Aus erfassten Dauern.', 'По записанной длительности.'],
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
    status: translate(status),
    reason: translate(reason),
    detail: translate(detail),
    metric: translate(metric),
    operation: translate(operation),
    wait: translate(wait),
  } satisfies GraphLabels
}

export const graphUI = { en: messages(0), de: messages(1), ru: messages(2) }
