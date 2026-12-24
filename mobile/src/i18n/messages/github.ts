import type { Area } from './area'

/** Pull requests, issues, workflow runs and releases, on GitHub and GitLab. */
export const github = {
  searchRuns: ['Search recent runs', 'Letzte Läufe durchsuchen', 'Поиск по недавним запускам'],
  noRuns: ['No matching runs', 'Keine passenden Läufe', 'Подходящих запусков нет'],
  readingRuns: ['Reading runs…', 'Läufe werden gelesen…', 'Чтение запусков…'],
  updateTarget: ['Update target branch', 'Zielbranch aktualisieren', 'Обновить целевую ветку'],

  /** Linking a pull request or issue to a chat; one row for each forge, since GitLab has merge requests. */
  noLinksGithub: [
    'When the agent opens a pull request or an issue in this chat, it shows up here.',
    'Öffnet der Agent in diesem Chat einen Pull Request oder ein Issue, erscheint es hier.',
    'Когда агент откроет в этом чате pull request или issue, они появятся здесь.',
  ],
  noLinksGitlab: [
    'When the agent opens a merge request or an issue in this chat, it shows up here.',
    'Öffnet der Agent in diesem Chat einen Merge Request oder ein Issue, erscheint es hier.',
    'Когда агент откроет в этом чате merge request или issue, они появятся здесь.',
  ],
  linkGithub: ['Link a pull request or issue', 'Pull Request oder Issue verknüpfen', 'Связать pull request или issue'],
  linkGitlab: ['Link a merge request or issue', 'Merge Request oder Issue verknüpfen', 'Связать merge request или issue'],
  refGithub: ['Pull request or issue', 'Pull Request oder Issue', 'Pull request или issue'],
  refGitlab: ['Merge request or issue', 'Merge Request oder Issue', 'Merge request или issue'],
  refTry: ['Paste a github.com or GitLab link to a pull request, merge request or issue, or type owner/repo#12, #12 or !12.', 'Füge einen Link von github.com oder GitLab zu einem Pull Request, Merge Request oder Issue ein, oder tippe owner/repo#12, #12 oder !12.', 'Вставьте ссылку с github.com или GitLab на pull request, merge request или issue либо введите owner/repo#12, #12 или !12.'],
  refShapeGithub: ['Link, owner/repo#12 or #12', 'Link, owner/repo#12 oder #12', 'Ссылка, owner/repo#12 или #12'],
  refShapeGitlab: ['Link, !12 or #12', 'Link, !12 oder #12', 'Ссылка, !12 или #12'],
  refHintGithub: [
    'A number is looked up in this project\'s repository.',
    'Eine Nummer wird im Repository dieses Projekts gesucht.',
    'Номер ищется в репозитории этого проекта.',
  ],
  refHintGitlab: [
    'A number is looked up in this project\'s repository: !12 is a merge request, #12 an issue.',
    'Eine Nummer wird im Repository dieses Projekts gesucht: !12 ist ein Merge Request, #12 ein Issue.',
    'Номер ищется в репозитории этого проекта: !12 — это merge request, #12 — issue.',
  ],
} satisfies Area
