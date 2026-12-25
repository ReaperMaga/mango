import type { Area } from './area'

/** What stands under a run: its state, its question, the message to the team. Most of its words are the desktop's (`teamUI`, `runUI`). */
export const runDock = {
  showStep: ['Shows it in the run', 'Zeigt es im Lauf', 'Показывает это в запуске'],
  moreQuestions: ['{n} more question waits | {n} more questions wait', '{n} weitere Frage wartet | {n} weitere Fragen warten', 'Ждёт ещё {n} вопрос | Ждут ещё {n} вопроса | Ждут ещё {n} вопросов'],

  approveStarts: ['Approving starts the team. Its turns use quota.', 'Mit der Freigabe beginnt das Team. Seine Runden verbrauchen Kontingent.', 'После утверждения команда начнёт работу. Её ходы расходуют квоту.'],
  approveWaits: ['Approving starts nothing yet. The team goes on after Resume.', 'Die Freigabe startet noch nichts. Das Team macht nach „Fortsetzen“ weiter.', 'Утверждение пока ничего не запускает. Команда продолжит после «Продолжить».'],
  phaseCost: ['Tell the lead what is missing, then resume. New turns use quota.', 'Sag der Leitung, was fehlt, und setze den Lauf dann fort. Neue Runden verbrauchen Kontingent.', 'Скажите руководителю, чего не хватает, затем продолжите запуск. Новые ходы расходуют квоту.'],

  sendAs: ['Send as', 'Senden als', 'Отправить как'],
  toPerson: ['Or write to', 'Oder schreib an', 'Или напишите'],
  answerHint: ['The team goes on with it', 'Das Team macht damit weiter', 'Команда продолжит с этим ответом'],
  clarifyHint: ['Asks back before you decide', 'Fragt nach, bevor du entscheidest', 'Уточнить, прежде чем решать'],
  changesHint: ['The lead works them in and asks you again', 'Die Leitung arbeitet sie ein und fragt dich erneut', 'Руководитель внесёт их и спросит снова'],
  acceptHint: ['Goes on as it is. Your reason stays in the record', 'Geht so weiter. Deine Begründung bleibt im Protokoll', 'Продолжить как есть. Причина останется в записи'],

  // What Mango itself asks, word for word as `~/utils/runDecisions` writes it: found by its English.
  signOff: ['Phase sign-off required', 'Diese Phase braucht deine Freigabe', 'Этап нужно подтвердить'],
  noTests: ['Required tests have no current result', 'Für verlangte Tests gibt es kein aktuelles Ergebnis', 'Нет свежего результата обязательных тестов'],
  readPlan: ['Review and approve the proposed plan.', 'Prüfe den vorgeschlagenen Plan und gib ihn frei.', 'Проверьте предложенный план и утвердите его.'],

  provider: ['This team uses an API provider. Its key stays on your computers, so steer the run there.', 'Dieses Team nutzt einen API-Anbieter. Dessen Schlüssel bleibt auf deinen Computern: Steuere den Lauf dort.', 'Эта команда работает через API-провайдера. Его ключ хранится на ваших компьютерах, управляйте запуском там.'],
  computer: ['This run belongs to a computer. Go on with it there.', 'Dieser Lauf gehört zu einem Computer. Mach dort damit weiter.', 'Этот запуск принадлежит компьютеру. Продолжайте его там.'],

  // Refusals, word for word as `REFUSED` (`remote/teams.ts`) and the backend say them: they are found by their English.
  workspace: ['This run belongs to another workspace.', 'Dieser Lauf gehört zu einem anderen Arbeitsbereich.', 'Этот запуск относится к другому рабочему пространству.'],
  elsewhere: ['This run is controlled elsewhere.', 'Dieser Lauf wird woanders gesteuert.', 'Этим запуском управляют в другом месте.'],
  changed: ['The run changed. Refresh it and try again.', 'Der Lauf hat sich geändert. Aktualisiere ihn und versuche es erneut.', 'Запуск изменился. Обновите его и повторите попытку.'],
  driven: ['The team is working. Pause the run first.', 'Das Team arbeitet. Pausiere zuerst den Lauf.', 'Команда работает. Сначала поставьте запуск на паузу.'],
  empty: ['Write something first.', 'Schreib zuerst etwas.', 'Сначала напишите что-нибудь.'],
  goalLong: ['The goal is too long. Shorten it to 20000 characters.', 'Das Ziel ist zu lang. Kürze es auf 20000 Zeichen.', 'Цель слишком длинная. Сократите её до 20000 символов.'],
  messageLong: ['The message is too long. Shorten it to 4000 characters.', 'Die Nachricht ist zu lang. Kürze sie auf 4000 Zeichen.', 'Сообщение слишком длинное. Сократите его до 4000 символов.'],
  goalRecipient: ['A new goal goes to the whole run, not to one person.', 'Ein neues Ziel gilt für den ganzen Lauf, nicht für eine Person.', 'Новая цель относится ко всему запуску, а не к одному участнику.'],
  sameGoal: ['That is the goal already.', 'Das ist bereits das Ziel.', 'Это уже и есть цель.'],
  message: ['This run cannot take that message.', 'Dieser Lauf kann diese Nachricht nicht annehmen.', 'Этот запуск не может принять такое сообщение.'],
  late: ['This question has changed. Refresh the run.', 'Diese Frage hat sich geändert. Aktualisiere den Lauf.', 'Вопрос изменился. Обновите запуск.'],
  refused: ['This answer was not accepted. Check the latest decision.', 'Diese Antwort wurde nicht angenommen. Sieh dir die letzte Entscheidung an.', 'Этот ответ не принят. Посмотрите последнее решение.'],
  large: ['That message is too large. Send fewer or smaller files.', 'Diese Nachricht ist zu groß. Sende weniger oder kleinere Dateien.', 'Сообщение слишком большое. Отправьте меньше файлов или файлы поменьше.'],
  change: ['That cannot be changed now.', 'Das lässt sich jetzt nicht ändern.', 'Сейчас это изменить нельзя.'],
  refreshResume: ['Refresh the run before resuming.', 'Aktualisiere den Lauf, bevor du ihn fortsetzt.', 'Обновите запуск, прежде чем продолжать.'],
  refreshControl: ['Refresh this team before controlling it.', 'Aktualisiere dieses Team, bevor du es steuerst.', 'Обновите команду, прежде чем управлять ею.'],
  cliTeam: ['Use a CLI team in full auto mode.', 'Nutze ein CLI-Team im vollautomatischen Modus.', 'Используйте команду на CLI в режиме «Полный автомат».'],
  install: ['Install the selected agents in Settings first.', 'Installiere zuerst die gewählten Agenten in den Einstellungen.', 'Сначала установите выбранных агентов в настройках.'],
} satisfies Area
