import type { Area } from './area'

/** Home and a project's page. */
export const home = {
  empty: ['No chats yet', 'Noch keine Chats', 'Чатов пока нет'],
  emptyHint: ['Start one in any project of your environments. Chats from your computer show up here too.', 'Starte einen in einem Projekt deiner Umgebungen. Chats von deinem Computer erscheinen auch hier.', 'Начните чат в любом проекте ваших окружений. Чаты с компьютера тоже появятся здесь.'],
  unread: ['Chats could not be loaded', 'Chats konnten nicht geladen werden', 'Не удалось загрузить чаты'],
  search: ['Search chats', 'Chats suchen', 'Поиск чатов'],
  noMatch: ['No chats match', 'Keine passenden Chats', 'Подходящих чатов нет'],
  noMatchHint: ['Nothing in your chats has “{query}”. Search reads titles, projects and what was said.', 'In deinen Chats kommt „{query}“ nicht vor. Die Suche liest Titel, Projekte und Nachrichten.', 'В ваших чатах нет «{query}». Поиск смотрит названия, проекты и сообщения.'],
  lastUsed: ['Last used', 'Zuletzt aktiv', 'Недавние'],
  unsettled: ['Unsettled', 'Noch offen', 'Открытые'],

  /** Nothing saved yet: the ways in. */
  joinTitle: ['Open an environment', 'Umgebung öffnen', 'Откройте окружение'],
  joinHint: ['In Mango on your computer, share an environment and scan its code here, or paste the link it gives you. Chats then sync both ways.', 'Teile in Mango auf deinem Computer eine Umgebung und scanne hier ihren Code, oder füge den Link ein. Chats werden dann in beide Richtungen abgeglichen.', 'В Mango на компьютере поделитесь окружением и отсканируйте его код здесь или вставьте ссылку. Чаты будут синхронизироваться в обе стороны.'],
  scan: ['Scan share code', 'Code scannen', 'Сканировать код'],
  paste: ['Paste link', 'Link einfügen', 'Вставить ссылку'],
  addServer: ['Add a server', 'Server hinzufügen', 'Добавить сервер'],

  /** An environment that does not answer. */
  cantReach: ['Can\'t reach {name}', '{name} ist nicht erreichbar', 'Нет связи с {name}'],
  cantReachSome: ['Can\'t reach {n} environment | Can\'t reach {n} environments', '{n} Umgebung nicht erreichbar | {n} Umgebungen nicht erreichbar', 'Нет связи с {n} окружением | Нет связи с {n} окружениями | Нет связи с {n} окружениями'],
  noAnswer: ['It did not answer.', 'Sie hat nicht geantwortet.', 'Оно не ответило.'],

  /** A project's row. */
  openProject: ['Open project', 'Projekt öffnen', 'Открыть проект'],

  /** A chat's second line, where the desktop has no words for it. */
  worksElsewhere: ['Working on another computer', 'Arbeitet auf einem anderen Computer', 'Работает на другом компьютере'],
  waitsElsewhere: ['Needs you on another computer', 'Braucht dich auf einem anderen Computer', 'Ждёт вас на другом компьютере'],
  reconnecting: ['Reconnecting…', 'Verbindet sich wieder…', 'Подключается снова…'],

  /** After a swipe, with a way to take it back. */
  didSettle: ['Settled “{title}”', '„{title}“ erledigt', 'Завершён: «{title}»'],
  didReopen: ['Reopened “{title}”', '„{title}“ wieder geöffnet', 'Снова открыт: «{title}»'],
  didArchive: ['Archived “{title}”', '„{title}“ archiviert', 'В архиве: «{title}»'],
  aChat: ['Chat', 'Chat', 'Чат'],
} satisfies Area
