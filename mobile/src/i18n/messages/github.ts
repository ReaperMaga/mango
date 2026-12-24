import type { Area } from './area'

/** Pull requests, issues, workflow runs and releases, on GitHub and GitLab. */
export const github = {
  searchRuns: ['Search recent runs', 'Letzte Läufe durchsuchen', 'Поиск по недавним запускам'],
  noRuns: ['No matching runs', 'Keine passenden Läufe', 'Подходящих запусков нет'],
  readingRuns: ['Reading runs…', 'Läufe werden gelesen…', 'Чтение запусков…'],
  updateTarget: ['Update target branch', 'Zielbranch aktualisieren', 'Обновить целевую ветку'],
} satisfies Area
