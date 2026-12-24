import type { Area } from './area'

/** An Orchestrator run. Most of its words are the desktop's (`orchestrator`, `runUI`, `teamUI`, `graphUI`). */
export const run = {
  progress: ['Team progress', 'Teamfortschritt', 'Прогресс команды'],
  planning: ['Planning', 'Planung', 'Планирование'],
  wholeTeam: ['Whole team', 'Ganzes Team', 'Вся команда'],
  instruction: ['Instruction to the team', 'Anweisung an das Team', 'Указание команде'],
  after: ['After {name}', 'Nach {name}', 'После «{name}»'],
  phases: ['{done}/{total} phases complete', '{done}/{total} Phasen abgeschlossen', 'Завершено этапов: {done}/{total}'],
  validation: ['Validation', 'Validierung', 'Проверка'],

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
  confirmResume: ['Confirm resume', 'Fortsetzen bestätigen', 'Подтвердить продолжение'],
  resumeCost: ['Resuming uses agent quota and full auto permissions in this environment.', 'Fortsetzen verbraucht Kontingent, und das Team arbeitet in dieser Umgebung vollautomatisch.', 'Продолжение расходует квоту. Команда работает в этом окружении в режиме «Полный автомат».'],
  recheck: ['Recheck goal', 'Ziel erneut prüfen', 'Проверить цель ещё раз'],
  confirmRecheck: ['Confirm recheck', 'Erneute Prüfung bestätigen', 'Подтвердить проверку'],
  queued: ['Queued for Resume', 'Bis zum Fortsetzen vorgemerkt', 'В очереди до продолжения'],
  queuedHint: ['Choose Resume to send the queued instruction to the lead. New turns use quota.', 'Wähle „Fortsetzen“, um die vorgemerkte Anweisung an die Leitung zu senden. Neue Runden verbrauchen Kontingent.', 'Нажмите «Продолжить», чтобы передать указание руководителю. Новые ходы расходуют квоту.'],
  askForPhase: ['Ask the lead to add a phase, then resume. Resume alone adds no checks.', 'Bitte die Leitung um eine weitere Phase und setze den Lauf dann fort. Fortsetzen allein fügt keine Prüfungen hinzu.', 'Попросите руководителя добавить этап, затем продолжите запуск. Само продолжение не добавляет проверок.'],
  goalOnDesktop: ['Open this run on desktop to revise the goal.', 'Öffne diesen Lauf auf dem Desktop, um das Ziel zu ändern.', 'Чтобы изменить цель, откройте этот запуск на компьютере.'],
  roundsOnDesktop: ['You can increase review rounds on desktop, up to five.', 'Auf dem Desktop kannst du die Review-Runden auf bis zu fünf erhöhen.', 'На компьютере можно увеличить число раундов ревью до пяти.'],

  approvePlan: ['Approve plan', 'Plan freigeben', 'Утвердить план'],
  clarify: ['Ask for clarification', 'Nachfragen', 'Попросить уточнить'],

  elsewhere: ['Controlled by another computer', 'Von einem anderen Computer gesteuert', 'Управляется с другого компьютера'],
  waitingForRun: ['Waiting for the shared run…', 'Wartet auf den geteilten Lauf…', 'Ожидание общего запуска…'],
  gone: ['This run is no longer available.', 'Dieser Lauf ist nicht mehr verfügbar.', 'Этот запуск больше недоступен.'],
  notLoaded: ['This run has not been loaded on this device yet.', 'Dieser Lauf wurde auf diesem Gerät noch nicht geladen.', 'Этот запуск ещё не загружен на это устройство.'],
} satisfies Area
