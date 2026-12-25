import type { Area } from './area'

/** A project's page and its tools, the sheets that start and manage chats, and the small words screens share (`screens/names.ts`). */
export const tools = {
  filterFolder: ['Filter folder', 'Ordner filtern', 'Фильтр по папке'],
  reading: ['Reading…', 'Wird gelesen…', 'Чтение…'],
  sensitive: ['Sensitive file. Changes stay in memory until saved.', 'Vertrauliche Datei. Änderungen bleiben bis zum Speichern nur im Arbeitsspeicher.', 'Конфиденциальный файл. До сохранения правки остаются только в памяти.'],
  unsaved: ['Unsaved changes. Save the file or tap Discard edits to leave.', 'Ungespeicherte Änderungen. Speichere die Datei oder tippe auf „Änderungen verwerfen“, um sie zu verlassen.', 'Есть несохранённые изменения. Сохраните файл или нажмите «Отменить правки», чтобы выйти.'],
  keepEditing: ['Keep editing', 'Weiter bearbeiten', 'Продолжить правку'],
  play: ['Play', 'Abspielen', 'Воспроизвести'],
  preview: ['Preview', 'Vorschau', 'Предпросмотр'],
  showMore: ['Show {n} more', '{n} weitere anzeigen', 'Показать ещё {n}'],
  unsavedTitle: ['Unsaved changes', 'Ungespeicherte Änderungen', 'Несохранённые изменения'],
  leaveUnsaved: ['Leaving discards what you changed in {name} since it was last saved.', 'Beim Verlassen geht verloren, was du seit dem letzten Speichern in {name} geändert hast.', 'Если выйти, правки в {name} после последнего сохранения пропадут.'],
  discard: ['Discard', 'Verwerfen', 'Не сохранять'],
  draftKept: ['Your edits are still here and not saved.', 'Deine Änderungen sind noch hier und nicht gespeichert.', 'Ваши правки остались здесь, но не сохранены.'],
  sizeLimit: ['Mango opens up to {size} of this kind of file on the phone.', 'Dateien dieser Art öffnet Mango auf dem Handy bis {size}.', 'На телефоне Mango открывает такие файлы размером до {size}.'],
  notTextHint: ['It holds binary data, or text in an encoding other than UTF-8.', 'Sie enthält Binärdaten oder Text in einer anderen Kodierung als UTF-8.', 'В нём двоичные данные или текст не в кодировке UTF-8.'],
  wrongKind: ['What it holds does not match its name.', 'Ihr Inhalt passt nicht zu ihrem Namen.', 'Содержимое не соответствует имени.'],
  gone: ['It is no longer there. It may have been renamed or deleted.', 'Hier ist nichts mehr. Vielleicht wurde es umbenannt oder gelöscht.', 'Здесь этого больше нет. Возможно, это переименовали или удалили.'],
  denied: ['The agent\'s user may not read this.', 'Der Benutzer des Agenten darf das nicht lesen.', 'У пользователя агента нет прав на чтение.'],
  readOnly: ['The file is read-only or shared with another place.', 'Die Datei ist schreibgeschützt oder mit einem anderen Ort verknüpft.', 'Файл доступен только для чтения или связан с другим местом.'],
  outside: ['This is not a path inside the project.', 'Dieser Pfad liegt nicht im Projekt.', 'Этот путь не внутри проекта.'],

  port: ['Development server port', 'Port des Entwicklungsservers', 'Порт сервера разработки'],
  portHint: ['While open, this port is accessible to other apps on this phone. Only open trusted HTTP development servers.', 'Solange die Vorschau offen ist, können andere Apps auf diesem Gerät den Port erreichen. Öffne nur vertrauenswürdige HTTP-Entwicklungsserver.', 'Пока предпросмотр открыт, порт доступен другим приложениям на телефоне. Открывайте только HTTP-серверы разработки, которым доверяете.'],
  portRange: ['Choose a port from 1024 to 65535.', 'Wähle einen Port von 1024 bis 65535.', 'Укажите порт от 1024 до 65535.'],
  portsFound: ['Found in the terminal', 'Im Terminal gefunden', 'Найдено в терминале'],
  previewEnded: ['The preview ended', 'Die Vorschau wurde beendet', 'Предпросмотр завершён'],
  previewPhone: ['The preview needs the app on a phone: a browser cannot open a tunnel over SSH.', 'Die Vorschau braucht die App auf einem Handy: Ein Browser kann keinen Tunnel über SSH öffnen.', 'Для предпросмотра нужно приложение на телефоне: браузер не может открыть туннель через SSH.'],
  openPreview: ['Open preview', 'Vorschau öffnen', 'Открыть предпросмотр'],
  previewClosed: ['Preview closed in the background. Reopen to reconnect.', 'Die Vorschau wurde im Hintergrund geschlossen. Öffne sie erneut, um sie wieder zu verbinden.', 'Предпросмотр закрылся в фоновом режиме. Откройте его снова.'],

  connecting: ['Connecting', 'Verbindet', 'Подключение'],
  disconnected: ['Disconnected', 'Getrennt', 'Отключено'],
  reconnect: ['Reconnect', 'Neu verbinden', 'Подключиться снова'],
  previousCommand: ['Previous command', 'Vorheriger Befehl', 'Предыдущая команда'],
  nextCommand: ['Next command', 'Nächster Befehl', 'Следующая команда'],
  savedCommands: ['Saved commands', 'Gespeicherte Befehle', 'Сохранённые команды'],
  savedHint: ['Saved commands stay on this device. Avoid secrets.', 'Gespeicherte Befehle bleiben auf diesem Gerät. Speichere keine Geheimnisse.', 'Сохранённые команды остаются на этом устройстве. Не сохраняйте секреты.'],
  noSaved: ['No saved commands', 'Keine gespeicherten Befehle', 'Нет сохранённых команд'],
  noSavedHint: ['Type a command in the terminal, then open this list to save it.', 'Tippe einen Befehl ins Terminal und öffne dann diese Liste, um ihn zu speichern.', 'Введите команду в терминале и откройте этот список, чтобы сохранить её.'],
  saveCommand: ['Save this command', 'Diesen Befehl speichern', 'Сохранить эту команду'],
  removeNamed: ['Remove {name}', '{name} entfernen', 'Удалить {name}'],
  command: ['Command', 'Befehl', 'Команда'],
  answerCli: ['Answer the CLI', 'Antwort an die CLI', 'Ответ для CLI'],
  savedPick: ['A tap puts a command in the field; nothing runs before you send it.', 'Tippen übernimmt einen Befehl ins Feld. Ausgeführt wird er erst, wenn du ihn sendest.', 'Нажатие вставит команду в поле. Выполнится она только после отправки.'],
  exited: ['Ended with code {code}', 'Mit Code {code} beendet', 'Завершено с кодом {code}'],
  cliHint: ['Follow the CLI instructions. Do not enter a password or API key here.', 'Folge den Hinweisen der CLI. Gib hier kein Passwort und keinen API-Schlüssel ein.', 'Следуйте инструкциям CLI. Не вводите здесь пароль или ключ API.'],

  /** A project's page: its groups of tools and what their rows say. */
  code: ['Code', 'Code', 'Код'],
  run: ['Run', 'Ausführen', 'Запуск'],
  project: ['Project', 'Projekt', 'Проект'],
  openRepo: ['Opens the repository in the browser', 'Öffnet das Repository im Browser', 'Открывает репозиторий в браузере'],
  unavailable: ['Not available', 'Nicht verfügbar', 'Недоступно'],
  building: ['Building {name}', '{name} wird gebaut', 'Собирается {name}'],
  buildsRunning: ['{n} build running | {n} builds running', '{n} Build läuft | {n} Builds laufen', 'Идёт {n} сборка | Идут {n} сборки | Идёт {n} сборок'],
  buildFailed: ['Build failed: {name}', 'Build fehlgeschlagen: {name}', 'Сборка не удалась: {name}'],
  noChatsHint: ['Chats you start here also show up on your computer.', 'Chats, die du hier beginnst, erscheinen auch auf deinem Computer.', 'Чаты, начатые здесь, появятся и на компьютере.'],
  envGone: ['This environment is no longer on this phone', 'Diese Umgebung ist nicht mehr auf diesem Gerät', 'Этого окружения больше нет на телефоне'],
  envGoneHint: ['Join it again to open its projects.', 'Tritt ihr erneut bei, um ihre Projekte zu öffnen.', 'Подключитесь к нему снова, чтобы открыть его проекты.'],
  noAnswer: ['The environment did not answer.', 'Die Umgebung hat nicht geantwortet.', 'Окружение не ответило.'],

  /** Permissions for new chats in a project. */
  modeDefault: ['Use the default', 'Standard verwenden', 'По умолчанию'],
  modeDefaultHint: ['{mode}, as set in Settings > Chats.', '{mode}, wie in Einstellungen > Chats festgelegt.', '{mode}, как задано в «Настройки > Чаты».'],
  modeHint: ['How new chats in this project start. You can change it in any chat.', 'Damit beginnen neue Chats in diesem Projekt. Du kannst es in jedem Chat ändern.', 'С этим начинаются новые чаты проекта. Изменить можно в любом чате.'],

  /** The new-chat sheet. */
  startChat: ['Start chat', 'Chat starten', 'Начать чат'],
  otherFolder: ['Another folder', 'Anderer Ordner', 'Другая папка'],
  pickFolder: ['Another folder…', 'Anderer Ordner…', 'Другая папка…'],
  continue: ['Continue', 'Weiter', 'Продолжить'],
  folderHint: ['An absolute path inside the environment. The agent starts there.', 'Ein absoluter Pfad in der Umgebung. Dort startet der Agent.', 'Абсолютный путь внутри окружения. Агент запустится там.'],
  noRepos: ['No git repositories were found in the agent\'s home folder. Pick the folder yourself.', 'Im Home-Ordner des Agenten wurden keine Git-Repositorys gefunden. Wähle den Ordner selbst.', 'В домашней папке агента нет репозиториев git. Укажите папку сами.'],
  nowhere: ['Nowhere to run a chat', 'Kein Ort für einen Chat', 'Негде запустить чат'],
  nothingRuns: ['None of the instances is running. Start one from Mango on your computer, then try again.', 'Keine Instanz läuft. Starte eine in Mango auf deinem Computer und versuche es dann erneut.', 'Ни один экземпляр не запущен. Запустите его в Mango на компьютере и попробуйте снова.'],
  joinFirst: ['Join an environment first.', 'Tritt zuerst einer Umgebung bei.', 'Сначала подключитесь к окружению.'],
  readingEnvs: ['Reading the environments', 'Umgebungen werden gelesen', 'Чтение окружений'],
  readingProjects: ['Looking for projects', 'Projekte werden gesucht', 'Поиск проектов'],
  noAgents: ['No agent is installed here', 'Hier ist kein Agent installiert', 'Здесь не установлен ни один агент'],
  noAgentsHint: ['Install one in this environment from Mango on your computer.', 'Installiere einen in dieser Umgebung mit Mango auf deinem Computer.', 'Установите агента в этом окружении через Mango на компьютере.'],
  modelLater: ['The model can be changed in the chat.', 'Das Modell kannst du im Chat ändern.', 'Модель можно изменить в чате.'],

  /** A chat's sheet. */
  statusWaiting: ['The agent needs you. Answer it or stop the run to change the status.', 'Der Agent braucht dich. Antworte ihm oder stoppe den Lauf, um den Status zu ändern.', 'Агент ждёт вас. Ответьте ему или остановите запуск, чтобы изменить статус.'],
  statusBusy: ['The agent is working. Its run sets the status until it stops.', 'Der Agent arbeitet. Bis er fertig ist, bestimmt sein Lauf den Status.', 'Агент работает. До остановки статус задаёт его запуск.'],
  statusFailed: ['The last run failed. Pick a status to move on.', 'Der letzte Lauf ist fehlgeschlagen. Wähle einen Status, um weiterzumachen.', 'Последний запуск не удался. Выберите статус, чтобы продолжить.'],
  deleteBusy: ['A chat can be deleted once its agent has stopped.', 'Ein Chat lässt sich löschen, sobald sein Agent gestoppt ist.', 'Удалить чат можно после остановки агента.'],
  deleteEverywhere: ['Every computer that opens this environment loses it too.', 'Er verschwindet auch auf jedem Computer, der diese Umgebung öffnet.', 'Он исчезнет и на всех компьютерах, где открыто это окружение.'],

  /** An environment's projects. */
  loadingProjects: ['Loading projects', 'Projekte werden geladen', 'Загрузка проектов'],
  projectsFailed: ['Could not list the projects', 'Projekte konnten nicht geladen werden', 'Не удалось загрузить проекты'],
  projectsStale: ['Not refreshed: {why}', 'Nicht aktualisiert: {why}', 'Не обновлено: {why}'],
  noProjects: ['No projects here yet', 'Hier gibt es noch keine Projekte', 'Проектов здесь пока нет'],
  noProjectsHint: ['Mango lists the git repositories in the agent\'s home folder, and every folder a chat works in. New chat starts one in any folder.', 'Mango zeigt die Git-Repositorys im Home-Ordner des Agenten und jeden Ordner, in dem ein Chat arbeitet. Mit „Neuer Chat“ beginnst du in einem beliebigen Ordner.', 'Mango показывает репозитории git в домашней папке агента и каждую папку, где работает чат. «Новый чат» можно начать в любой папке.'],

  /** The history. */
  noCommitMatchHint: ['Search looks in commit messages. author:name finds one person\'s commits, and a hash opens its commit.', 'Die Suche durchsucht Commit-Nachrichten. author:name findet die Commits einer Person, ein Hash öffnet seinen Commit.', 'Поиск идёт по сообщениям коммитов. author:name находит коммиты одного человека, а хеш открывает свой коммит.'],
  checkoutNamed: ['Check out {name}', '{name} auschecken', 'Перейти на {name}'],
  branchName: ['Name', 'Name', 'Название'],
  searchBranches: ['Search branches', 'Branches durchsuchen', 'Поиск веток'],
  pickBranch: ['Shows one branch. Pick another branch or all of them.', 'Zeigt einen Branch. Wähle einen anderen oder alle.', 'Показана одна ветка. Выберите другую или все.'],
  noDiffHere: ['Could not read this file\'s changes', 'Die Änderungen dieser Datei konnten nicht gelesen werden', 'Не удалось прочитать изменения этого файла'],

  /** What is new in this version. */
  seeAll: ['See all {n}', 'Alle {n} ansehen', 'Показать все: {n}'],
  seeDetails: ['See details', 'Details ansehen', 'Подробнее'],

  /** `screens/names.ts`. */
  chats: ['{n} chat | {n} chats', '{n} Chat | {n} Chats', '{n} чат | {n} чата | {n} чатов'],
  noChats: ['No chats', 'Keine Chats', 'Нет чатов'],
  envReconnecting: ['Reconnecting…', 'Verbindet wieder…', 'Повторное подключение…'],
  cantConnect: ['Can\'t connect', 'Keine Verbindung', 'Не удаётся подключиться'],
  stateUnknown: ['Unknown state', 'Status unbekannt', 'Неизвестное состояние'],
  and: ['{a} and {b}', '{a} und {b}', '{a} и {b}'],
} satisfies Area
