import type { Area } from './area'

/** Settings. The names of its groups and most rows are the desktop's (`settings`, `general`, `rules`, `agents`). */
export const settings = {
  about: ['About', 'Über Mango', 'О Mango'],
  /** How many of the plugins are on, in the list of settings. */
  enabled: ['{n} on', '{n} aktiv', 'Включено: {n}'],
  checkingAgents: ['Checking the agents', 'Agenten werden geprüft', 'Проверка агентов'],
  agentsUnchecked: ['Could not check the agents', 'Die Agenten konnten nicht geprüft werden', 'Не удалось проверить агентов'],
  rulesEverywhere: ['All projects on this phone. A prefix matches additional arguments. Deny takes precedence.', 'Gilt für alle Projekte auf diesem Gerät, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Для всех проектов на этом телефоне. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  rulesHere: ['Only this project. A prefix matches additional arguments. Deny takes precedence.', 'Gilt nur für dieses Projekt, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Только для этого проекта. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  ruleRemoved: ['Rule removed', 'Regel entfernt', 'Правило удалено'],

  /** Chats: what each agent's new chats start with. */
  modelAndEffort: ['Model and effort', 'Modell und Aufwand', 'Модель и усилие'],
  perAgentHint: ['Each agent keeps its own. Default follows the agent\'s own setting. Where an environment does not offer the model, chats start with the default.', 'Jeder Agent behält seine eigenen Werte. Standard folgt der Einstellung des Agenten. Bietet eine Umgebung das Modell nicht an, starten Chats dort mit dem Standard.', 'У каждого агента свои значения. «По умолчанию» следует настройке агента. Если окружение не предлагает модель, чат начнётся с модели по умолчанию.'],
  /** A chosen model no list has any more. */
  notListed: ['Not in the current list', 'Nicht in der aktuellen Liste', 'Нет в текущем списке'],
  /** In the new-chat sheet: the chosen model does not run in this environment. */
  notOffered: ['{model} is not offered here, so the chat starts with {agent}\'s own model.', '{model} wird hier nicht angeboten. Der Chat startet mit dem Standardmodell von {agent}.', '{model} здесь недоступна, поэтому чат начнётся со стандартной модели {agent}.'],
  whileWorking: ['Messages while the agent works', 'Nachrichten, während der Agent arbeitet', 'Сообщения во время работы агента'],
  queue: ['Queue', 'Einreihen', 'В очередь'],
  queueHint: ['A message waits until the agent has finished its turn.', 'Eine Nachricht wartet, bis der Agent fertig ist.', 'Сообщение ждёт, пока агент закончит.'],
  steer: ['Steer', 'Direkt senden', 'Сразу агенту'],
  steerHint: ['It goes to the agent at once, to change course while it works.', 'Sie geht sofort an den Agenten, um ihn während der Arbeit umzulenken.', 'Оно сразу уходит агенту, чтобы направить его по ходу работы.'],
  home: ['Home', 'Startseite', 'Главный экран'],
  homeList: ['Chat list', 'Chatliste', 'Список чатов'],
  byProject: ['By project', 'Nach Projekt', 'По проектам'],
  byProjectHint: ['A folder for each project, with its chats under it.', 'Ein Ordner für jedes Projekt mit seinen Chats darunter.', 'Папка для каждого проекта, под ней его чаты.'],
  byStatus: ['By status', 'Nach Status', 'По статусу'],
  byStatusHint: ['The chats of every project together, those that need you first.', 'Die Chats aller Projekte zusammen, zuerst die, die dich brauchen.', 'Чаты всех проектов вместе, сначала те, что ждут вас.'],

  /** Appearance, where the phone differs from the desktop's `appearance`. */
  modeHint: ['System follows the phone\'s light or dark setting.', 'System folgt der Einstellung des Telefons für Hell oder Dunkel.', '«Системная» следует настройке телефона.'],
  fontsHint: ['The interface font is for chats and settings; the code font for code, paths and branches.', 'Die Oberflächenschrift gilt für Chats und Einstellungen, die Code-Schrift für Code, Pfade und Branches.', 'Шрифт интерфейса используется в чатах и настройках, шрифт кода в коде, путях и ветках.'],
  textSizeHint: ['The phone\'s own text size applies on top.', 'Die Textgröße des Telefons kommt noch dazu.', 'Размер текста телефона применяется дополнительно.'],
  motionHint: ['Reduced turns transitions off. System follows the phone\'s setting.', 'Reduziert schaltet Übergänge aus. System folgt der Einstellung des Telefons.', '«Меньше» отключает переходы. «Системные» следуют настройке телефона.'],
  /** The look in a row of Settings: "Blue · Large text". */
  lookText: ['{size} text', 'Text: {size}', 'Текст: {size}'],
  lookPreview: ['Preview of the chosen look', 'Vorschau des gewählten Aussehens', 'Предпросмотр выбранного вида'],
  /** The chat in that preview. A function's name in the code font follows `previewText`. */
  previewTitle: ['Cart total is off by a cent', 'Warenkorb um einen Cent daneben', 'Сумма корзины не сходится на цент'],
  previewText: ['The total is rounded to cents before the shipping is added, in', 'Die Summe wird jetzt vor dem Versand auf Cent gerundet, in', 'Сумма округляется до центов до добавления доставки, в'],
  previewLater: ['Not now', 'Nicht jetzt', 'Не сейчас'],

  /** An agent that needs no sign-in to work. */
  ready: ['Ready to use', 'Einsatzbereit', 'Готов к работе'],
} satisfies Area
