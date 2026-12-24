import type { Area } from './area'

/** Home and a project's page. */
export const home = {
  empty: ['No chats yet', 'Noch keine Chats', 'Чатов пока нет'],
  search: ['Search chats', 'Chats suchen', 'Поиск чатов'],
  noMatch: ['No chats match', 'Keine passenden Chats', 'Подходящих чатов нет'],
  lastUsed: ['Last used', 'Zuletzt aktiv', 'Недавние'],
  unsettled: ['Unsettled', 'Noch offen', 'Открытые'],
} satisfies Area
