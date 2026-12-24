import type { Area } from './area'

/** Settings. The names of its groups and most rows are the desktop's (`settings`, `general`, `rules`, `agents`). */
export const settings = {
  about: ['About', 'Über Mango', 'О Mango'],
  technical: ['Technical', 'Technik', 'Технические'],
  /** The language: whichever one the phone uses. */
  system: ['System', 'System', 'Системный'],
  manageAgents: ['Manage agents', 'Agenten verwalten', 'Управление агентами'],
  checkingAgents: ['Checking the agents', 'Agenten werden geprüft', 'Проверка агентов'],
  agentsUnchecked: ['Could not check the agents', 'Die Agenten konnten nicht geprüft werden', 'Не удалось проверить агентов'],
  runInstaller: ['Run vendor installer', 'Installer des Anbieters starten', 'Запустить установщик поставщика'],
  startSignIn: ['Start CLI sign-in', 'CLI-Anmeldung starten', 'Войти через CLI'],
  commandRules: ['Command rules', 'Befehlsregeln', 'Правила команд'],
  rulesEverywhere: ['All projects on this phone. A prefix matches additional arguments. Deny takes precedence.', 'Gilt für alle Projekte auf diesem Gerät, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Для всех проектов на этом телефоне. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  rulesHere: ['Only this project. A prefix matches additional arguments. Deny takes precedence.', 'Gilt nur für dieses Projekt, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Только для этого проекта. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  confirmEverywhere: ['Confirm for all projects', 'Für alle Projekte bestätigen', 'Подтвердить для всех проектов'],
  confirmHere: ['Confirm for this project', 'Für dieses Projekt bestätigen', 'Подтвердить для этого проекта'],

  /** Appearance, where the phone differs from the desktop's `appearance`. */
  modeHint: ['System follows the phone\'s light or dark setting.', 'System folgt der Einstellung des Telefons für Hell oder Dunkel.', '«Системная» следует настройке телефона.'],
  fontsHint: ['The interface font is for chats and settings; the code font for code, paths and branches.', 'Die Oberflächenschrift gilt für Chats und Einstellungen, die Code-Schrift für Code, Pfade und Branches.', 'Шрифт интерфейса — для чатов и настроек, шрифт кода — для кода, путей и веток.'],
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
