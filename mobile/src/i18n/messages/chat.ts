import type { Area } from './area'

/** A chat: its messages, tools, approvals and questions. */
export const chat = {
  providerElsewhere: ['Open this provider chat on your computer to continue.', 'Öffne diesen Chat auf deinem Computer, um ihn fortzusetzen: Er läuft über einen Anbieter.', 'Этот чат работает через провайдера. Продолжите его на компьютере.'],
  teamReadOnly: ['This team chat is read-only.', 'Dieser Teamchat ist schreibgeschützt.', 'Чат команды доступен только для чтения.'],
  prompts: ['Your prompts', 'Deine Prompts', 'Ваши промпты'],

  /** Under a message: the way to its actions, and what the sheet says. */
  actions: ['Message actions', 'Nachrichtenaktionen', 'Действия с сообщением'],
  actionsWait: ['Editing and asking again wait until the agent has stopped.', 'Bearbeiten und erneut fragen geht erst, wenn der Agent fertig ist.', 'Изменить сообщение или спросить снова можно, когда агент остановится.'],
  againTitle: ['Ask again?', 'Erneut fragen?', 'Спросить снова?'],
  againBody: [
    'The answer and the message after it are removed, and the question before it runs once more. | The answer and the {n} messages after it are removed, and the question before it runs once more.',
    'Die Antwort und die Nachricht danach werden entfernt, und die Frage davor läuft noch einmal. | Die Antwort und die {n} Nachrichten danach werden entfernt, und die Frage davor läuft noch einmal.',
    'Ответ и {n} сообщение после него будут удалены, а вопрос перед ним будет задан снова. | Ответ и {n} сообщения после него будут удалены, а вопрос перед ним будет задан снова. | Ответ и {n} сообщений после него будут удалены, а вопрос перед ним будет задан снова.',
  ],
  againKeep: ['Not now', 'Nicht jetzt', 'Не сейчас'],
  againRemoves: ['Removes {n} later message | Removes {n} later messages', 'Entfernt {n} spätere Nachricht | Entfernt {n} spätere Nachrichten', 'Удалит {n} следующее сообщение | Удалит {n} следующих сообщения | Удалит {n} следующих сообщений'],

  /** Find in a chat. */
  matches: ['{n} message | {n} messages', '{n} Nachricht | {n} Nachrichten', '{n} сообщение | {n} сообщения | {n} сообщений'],
  matchesFirst: ['Showing the first {n}. Type more to narrow it down.', 'Die ersten {n} werden angezeigt. Gib mehr ein, um die Suche einzugrenzen.', 'Показаны первые {n}. Уточните запрос, чтобы сузить поиск.'],
  nothingPinned: ['Nothing pinned yet. Pin a message from its actions.', 'Noch nichts angeheftet. Hefte eine Nachricht über ihre Aktionen an.', 'Пока ничего не закреплено. Закрепите сообщение через его действия.'],

  /** The files a reply changed. */
  files: ['{n} file | {n} files', '{n} Datei | {n} Dateien', '{n} файл | {n} файла | {n} файлов'],
  editOf: ['Edit {at} of {total}', 'Änderung {at} von {total}', 'Правка {at} из {total}'],
  gitFailed: ['Could not read git', 'Git konnte nicht gelesen werden', 'Не удалось прочитать git'],
  noChangeLeft: ['Git has no change left for this file: it was committed since, or changed back.', 'Git hat für diese Datei keine Änderung mehr: Sie wurde inzwischen committet oder zurückgesetzt.', 'В git больше нет изменений этого файла: их закоммитили или отменили.'],
  noRepository: ['This folder is not a git repository, so there is no diff to read.', 'Dieser Ordner ist kein Git-Repository, daher gibt es keinen Diff.', 'Эта папка не является репозиторием git, поэтому диффа нет.'],
  recorded: ['Here is what this reply changed.', 'Das hat diese Antwort geändert.', 'Вот что изменил этот ответ.'],
  notRecorded: ['The agent recorded no lines for this file, only that it changed.', 'Der Agent hat für diese Datei keine Zeilen aufgezeichnet, nur dass sie geändert wurde.', 'Агент не записал строки этого файла, только сам факт изменения.'],

  retryPicture: ['Tries to load it again', 'Versucht, es erneut zu laden', 'Загрузить ещё раз'],
  openItem: ['Open {number}', '{number} öffnen', 'Открыть {number}'],
  /** A box in an agent's list of tasks, read out. */
  taskDone: ['Done', 'Erledigt', 'Готово'],
  taskOpen: ['Not done', 'Nicht erledigt', 'Не готово'],

  /** A run another computer has going in the chat. */
  elsewhere: ['On another computer', 'Auf einem anderen Computer', 'На другом компьютере'],
  /** `time` is the desktop's short one: "12m", "3h". */
  elsewhereQuiet: ['On another computer · quiet for {time}', 'Auf einem anderen Computer · seit {time} still', 'На другом компьютере · без новостей {time}'],
  elsewhereWaiting: ['Waiting for you on another computer', 'Wartet auf einem anderen Computer auf dich', 'Ждёт вас на другом компьютере'],
  elsewhereWorking: ['Working on another computer…', 'Arbeitet auf einem anderen Computer …', 'Работает на другом компьютере…'],

  /** Notices Mango keeps in English in the chat (`chat/texts.ts`). */
  handoffNothing: ['Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.', 'Noch nichts zu übergeben: /handoff beginnt aus einer längeren Unterhaltung einen neuen Chat.', 'Передавать пока нечего: /handoff начинает новый чат из уже продолжительного разговора.'],
  handoffFrom: ['Continues “{title}”. {agent} gets this handoff with your first message, not the conversation before it.', 'Setzt „{title}“ fort. {agent} erhält mit deiner ersten Nachricht diese Übergabe, nicht die Unterhaltung davor.', 'Продолжение чата «{title}». С первым сообщением {agent} получит эту передачу дел, а не прежний разговор.'],
  handoffTo: ['Continued in a new chat: “{title}”.', 'In einem neuen Chat fortgesetzt: „{title}“.', 'Продолжено в новом чате: «{title}».'],
  askNested: ['Only a top-level chat can ask another agent.', 'Nur ein Chat der obersten Ebene kann einen anderen Agenten fragen.', 'Спросить другого агента можно только из чата верхнего уровня.'],
  askUsage: ['Use /ask codex <question> with a plain text question and no attachments.', 'Schreibe /ask codex <Frage>, mit einer reinen Textfrage und ohne Anhänge.', 'Напишите /ask codex <вопрос>: только текст, без вложений.'],
  askFailed: ['The call failed.', 'Der Aufruf ist fehlgeschlagen.', 'Вызов не удался.'],
  /** Work in the background that ended after the reply, and wakes the agent again. `title` is the agent's own. */
  woke: ['A background task finished.', 'Eine Hintergrundaufgabe ist fertig.', 'Фоновая задача завершена.'],
  subFinished: ['Sub-agent finished: {title}', 'Sub-Agent fertig: {title}', 'Субагент завершил работу: {title}'],
  subFailed: ['Sub-agent failed: {title}', 'Sub-Agent fehlgeschlagen: {title}', 'Субагент завершился с ошибкой: {title}'],
  subStopped: ['Sub-agent was stopped: {title}', 'Sub-Agent gestoppt: {title}', 'Субагент остановлен: {title}'],
  commandFinished: ['Background command finished: {title}', 'Hintergrundbefehl fertig: {title}', 'Фоновая команда завершена: {title}'],
  commandFailed: ['Background command failed: {title}', 'Hintergrundbefehl fehlgeschlagen: {title}', 'Фоновая команда завершилась с ошибкой: {title}'],
  commandStopped: ['Background command was stopped: {title}', 'Hintergrundbefehl gestoppt: {title}', 'Фоновая команда остановлена: {title}'],
  taskFinished: ['Background task finished: {title}', 'Hintergrundaufgabe fertig: {title}', 'Фоновая задача завершена: {title}'],
  taskFailed: ['Background task failed: {title}', 'Hintergrundaufgabe fehlgeschlagen: {title}', 'Фоновая задача завершилась с ошибкой: {title}'],
  taskStopped: ['Background task was stopped: {title}', 'Hintergrundaufgabe gestoppt: {title}', 'Фоновая задача остановлена: {title}'],

  /** The names Mango gives a chat or a task nobody named. Files keep the English one (`chatTitle` and `taskTitle`). */
  titlePr: ['Create a pull request', 'Pull Request erstellen', 'Создать pull request'],
  titleMr: ['Create a merge request', 'Merge Request erstellen', 'Создать merge request'],
  titleRelease: ['Create a release', 'Release erstellen', 'Создать релиз'],
  titleSub: ['Sub-agent', 'Sub-Agent', 'Субагент'],
  titleMember: ['Team member', 'Teammitglied', 'Участник команды'],
  titleCommand: ['Background command', 'Hintergrundbefehl', 'Фоновая команда'],
  titleTask: ['Background task', 'Hintergrundaufgabe', 'Фоновая задача'],
  titleBranch: ['{title} (branch)', '{title} (Abzweigung)', '{title} (ответвление)'],
  titleContinued: ['{title} (continued)', '{title} (Fortsetzung)', '{title} (продолжение)'],

  askedAgent: ['Asked {agent}', '{agent} wurde gefragt', 'Вопрос отправлен: {agent}'],
} satisfies Area
