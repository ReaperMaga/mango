import type { Area } from './area'

/** An Orchestrator run. Most of its words are the desktop's (`orchestrator`, `runUI`, `teamUI`, `graphUI`). */
export const run = {
  progress: ['Team progress', 'Teamfortschritt', 'Прогресс команды'],
  after: ['After {name}', 'Nach {name}', 'После «{name}»'],
  phases: ['{done}/{total} phases complete', '{done}/{total} Phasen abgeschlossen', 'Завершено этапов: {done}/{total}'],

  complete: ['Complete', 'Abgeschlossen', 'Выполнено'],
  completeExceptions: ['Complete with exceptions', 'Mit Ausnahmen abgeschlossen', 'Выполнено с исключениями'],
  goalNotMet: ['The goal is not met. Nothing restarts by itself.', 'Das Ziel ist nicht erreicht. Nichts startet von selbst neu.', 'Цель не достигнута. Ничего не перезапускается само.'],
  notProven: ['The team finished, but Mango could not verify every required check.', 'Das Team ist fertig, aber Mango konnte nicht jede erforderliche Prüfung bestätigen.', 'Команда закончила, но Mango не смог подтвердить все обязательные проверки.'],
  interrupted: ['The run was interrupted before it finished.', 'Der Lauf wurde vor dem Ende unterbrochen.', 'Запуск прерван до завершения.'],
  noProgress: ['The completion check found work left and added none.', 'Die Abschlussprüfung fand offene Arbeit und fügte keine hinzu.', 'Финальная проверка нашла незавершённую работу, но новой не добавила.'],
  someUnverified: ['Some work could not be verified.', 'Einige Arbeit konnte nicht bestätigt werden.', 'Часть работы не удалось подтвердить.'],
  withExceptions: ['Accepted with exceptions.', 'Mit Ausnahmen akzeptiert.', 'Принято с исключениями.'],
  partial: ['Some saved observations were unreadable. Timings may be missing.', 'Einige gespeicherte Messungen waren nicht lesbar. Zeiten können fehlen.', 'Некоторые сохранённые наблюдения не читаются. Время может отсутствовать.'],

  confirmStop: ['Confirm stop', 'Stoppen bestätigen', 'Подтвердить остановку'],
  resumeCost: ['Resuming uses agent quota and full auto permissions in this environment.', 'Fortsetzen verbraucht Kontingent, und das Team arbeitet in dieser Umgebung vollautomatisch.', 'Продолжение расходует квоту. Команда работает в этом окружении в режиме «Полный автомат».'],

  working: ['Working: {names}', 'Arbeitet: {names}', 'Работают: {names}'],
  waitingForYou: ['Waiting for you: {names}', 'Wartet auf dich: {names}', 'Ждут вас: {names}'],
  sideBySide: ['{n} of {total} at the same time', '{n} von {total} gleichzeitig', '{n} из {total} одновременно'],

  approvePlan: ['Approve plan', 'Plan freigeben', 'Утвердить план'],

  waitingForRun: ['Waiting for the shared run…', 'Wartet auf den geteilten Lauf …', 'Ожидание общего запуска…'],
  gone: ['This run is no longer available.', 'Dieser Lauf ist nicht mehr verfügbar.', 'Этот запуск больше недоступен.'],
  notLoaded: ['This run has not been loaded on this device yet.', 'Dieser Lauf wurde auf diesem Gerät noch nicht geladen.', 'Этот запуск ещё не загружен на это устройство.'],
} satisfies Area
