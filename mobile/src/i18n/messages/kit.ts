import type { Area } from './area'

/** The controls in `src/ui`. Close, Back, Clear and the like are the desktop's `common.actions`, a chat's status its `shell.status`. */
export const kit = {
  clearSearch: ['Clear search', 'Suche leeren', 'Очистить поиск'],
  dismiss: ['Dismiss', 'Ausblenden', 'Скрыть'],
  undo: ['Undo', 'Rückgängig', 'Вернуть'],
  /** Read out after what was done: "Settled “Release notes”. Undo is available." */
  undoReady: ['Undo is available.', 'Das lässt sich rückgängig machen.', 'Это можно вернуть.'],
  /** The way back in a question: do not delete, do not archive. */
  keep: ['Keep it', 'Behalten', 'Оставить'],
  expand: ['Expand', 'Aufklappen', 'Развернуть'],
  collapse: ['Collapse', 'Zuklappen', 'Свернуть'],
  /** Read out after a heading that folds: what a press does. */
  showsRows: ['Shows the list', 'Zeigt die Liste', 'Показывает список'],
  hidesRows: ['Hides the list', 'Blendet die Liste aus', 'Скрывает список'],
  on: ['On', 'Ein', 'Включено'],
  off: ['Off', 'Aus', 'Выключено'],
} satisfies Area
