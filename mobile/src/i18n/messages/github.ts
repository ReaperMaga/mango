import type { Area } from './area'

/** Pull requests, issues, workflow runs and releases, on GitHub and GitLab. */
export const github = {
  searchRuns: ['Search recent runs', 'Letzte Läufe durchsuchen', 'Поиск по недавним запускам'],
  noRuns: ['No matching runs', 'Keine passenden Läufe', 'Подходящих запусков нет'],
  readingRuns: ['Reading runs…', 'Läufe werden gelesen …', 'Чтение запусков…'],
  updateTarget: ['Update target branch', 'Zielbranch aktualisieren', 'Обновить целевую ветку'],

  /** Linking a pull request or issue to a chat: the list of the open ones, and a reference typed itself. */
  refTry: ['Paste a github.com or GitLab link to a pull request, merge request or issue, or type owner/repo#12, #12 or !12.', 'Füge einen Link von github.com oder GitLab zu einem Pull Request, Merge Request oder Issue ein, oder tippe owner/repo#12, #12 oder !12.', 'Вставьте ссылку с github.com или GitLab на pull request, merge request или issue либо введите owner/repo#12, #12 или !12.'],
  linkThis: ['Link this one', 'Diesen Eintrag verknüpfen', 'Привязать это'],
  linkNumber: ['Link {number}', '{number} verknüpfen', 'Привязать {number}'],
  /** Read out once it is linked. */
  nowLinked: ['{number} is linked to this chat: {title}', '{number} ist mit diesem Chat verknüpft: {title}', '{number} теперь привязан к этому чату: {title}'],
  linkFailed: ['Could not link it', 'Verknüpfen fehlgeschlagen', 'Не удалось привязать'],
  noMatchOpen: [
    'Nothing open matches. Paste a link, or type a number to link a closed one.',
    'Nichts Offenes passt. Füge einen Link ein oder tippe eine Nummer, um etwas Geschlossenes zu verknüpfen.',
    'Среди открытых ничего не найдено. Вставьте ссылку или введите номер, чтобы привязать закрытое.',
  ],
  noneOpen: [
    'Nothing open in {repo}. Paste a link, or type a number to link a closed one.',
    'Nichts offen in {repo}. Füge einen Link ein oder tippe eine Nummer, um etwas Geschlossenes zu verknüpfen.',
    'В {repo} нет ничего открытого. Вставьте ссылку или введите номер, чтобы привязать закрытое.',
  ],

  /** A linked pull request or issue. */
  readable: [
    'Only pull requests, merge requests and issues on github.com or a GitLab server can be read here.',
    'Hier lassen sich nur Pull Requests, Merge Requests und Issues auf github.com oder einem GitLab-Server lesen.',
    'Здесь можно прочитать только pull request, merge request и issue на github.com или сервере GitLab.',
  ],
  notReadable: ['Not readable here', 'Hier nicht lesbar', 'Здесь не прочитать'],
  unlinked: ['Not linked any more', 'Nicht mehr verknüpft', 'Больше не привязано'],
  unlinkedHint: [
    'It was unlinked from this chat, here or on another computer.',
    'Die Verknüpfung mit diesem Chat wurde hier oder auf einem anderen Computer gelöst.',
    'Связь с этим чатом убрали здесь или на другом компьютере.',
  ],
  /** Older than a week: a date stands where "3h ago" would. */
  openedOn: ['{who} opened on {date}', 'Am {date} von {who} geöffnet', '{who}: открыто {date}'],
  unlinkAsk: ['Unlink {number} from this chat?', 'Verknüpfung von {number} mit diesem Chat lösen?', 'Отвязать {number} от этого чата?'],
  unlinkBody: [
    'It leaves this chat on every computer. Nothing changes on {forge}, and it can be linked again.',
    'Der Eintrag verschwindet auf jedem Computer aus diesem Chat. Auf {forge} ändert sich nichts, und er lässt sich wieder verknüpfen.',
    'Он исчезнет из этого чата на всех компьютерах. На {forge} ничего не изменится, и его можно привязать снова.',
  ],
  keepLinked: ['Keep it linked', 'Verknüpft lassen', 'Не отвязывать'],
  opensLog: ['Shows its log', 'Zeigt das Log', 'Показывает лог'],
  opensBrowser: ['Opens its details in the browser', 'Öffnet die Details im Browser', 'Открывает подробности в браузере'],

  /** Merging: the methods as short words side by side, and what the question adds. */
  squash: ['Squash', 'Squash', 'Squash'],
  merge: ['Merge', 'Merge', 'Merge'],
  rebase: ['Rebase', 'Rebase', 'Rebase'],
  mergeReach: ['This changes {base} for everyone.', 'Das ändert {base} für alle.', 'Это изменит {base} для всех.'],

  /** A check's log. */
  noLog: ['No log here', 'Kein Log vorhanden', 'Лога здесь нет'],
  noLogHint: [
    'Only GitHub Actions jobs on github.com and GitLab CI jobs have a log here.',
    'Nur Jobs von GitHub Actions auf github.com und von GitLab CI haben hier ein Log.',
    'Лог здесь есть только у заданий GitHub Actions на github.com и GitLab CI.',
  ],
  logGrows: [
    'The job is still running. Its log updates here as it goes.',
    'Der Job läuft noch. Sein Log aktualisiert sich hier laufend.',
    'Задание ещё выполняется. Его лог обновляется здесь по ходу.',
  ],
} satisfies Area
