import type { Area } from './area'

/** A project's page and its tools, the sheets that start and manage chats, and the small words screens share (`screens/names.ts`). */
export const tools = {
  filterFolder: ['Filter folder', 'Ordner filtern', 'Фильтр по папке'],
  reading: ['Reading…', 'Wird gelesen…', 'Чтение…'],
  up: ['Up', 'Übergeordneter Ordner', 'Вверх'],
  sensitive: ['Sensitive file. Changes stay in memory until saved.', 'Vertrauliche Datei. Änderungen bleiben bis zum Speichern nur im Arbeitsspeicher.', 'Конфиденциальный файл. До сохранения правки остаются только в памяти.'],
  unsaved: ['Unsaved changes. Save the file or tap Discard edits to leave.', 'Ungespeicherte Änderungen. Speichere die Datei oder tippe auf „Änderungen verwerfen“, um sie zu verlassen.', 'Есть несохранённые изменения. Сохраните файл или нажмите «Отменить правки», чтобы выйти.'],
  discardEdits: ['Discard edits', 'Änderungen verwerfen', 'Отменить правки'],
  keepEditing: ['Keep editing', 'Weiter bearbeiten', 'Продолжить правку'],
  play: ['Play', 'Abspielen', 'Воспроизвести'],

  port: ['Development server port', 'Port des Entwicklungsservers', 'Порт сервера разработки'],
  portHint: ['While open, this port is accessible to other apps on this phone. Only open trusted HTTP development servers.', 'Solange die Vorschau offen ist, können andere Apps auf diesem Gerät den Port erreichen. Öffne nur vertrauenswürdige HTTP-Entwicklungsserver.', 'Пока предпросмотр открыт, порт доступен другим приложениям на телефоне. Открывайте только HTTP-серверы разработки, которым доверяете.'],
  openPreview: ['Open preview', 'Vorschau öffnen', 'Открыть предпросмотр'],
  previewClosed: ['Preview closed in the background. Reopen to reconnect.', 'Die Vorschau wurde im Hintergrund geschlossen. Öffne sie erneut, um sie wieder zu verbinden.', 'Предпросмотр закрылся в фоновом режиме. Откройте его снова.'],

  connecting: ['Connecting', 'Verbindet', 'Подключение'],
  disconnected: ['Disconnected', 'Getrennt', 'Отключено'],
  reconnect: ['Reconnect', 'Neu verbinden', 'Подключиться снова'],
  previousCommand: ['Previous command', 'Vorheriger Befehl', 'Предыдущая команда'],
  nextCommand: ['Next command', 'Nächster Befehl', 'Следующая команда'],
  savedCommands: ['Saved commands', 'Gespeicherte Befehle', 'Сохранённые команды'],
  savedHint: ['Saved commands stay on this device. Avoid secrets.', 'Gespeicherte Befehle bleiben auf diesem Gerät. Speichere keine Geheimnisse.', 'Сохранённые команды остаются на этом устройстве. Не сохраняйте секреты.'],
  savedUse: ['Tap to edit before sending. Long press to remove.', 'Tippe, um den Befehl vor dem Senden zu bearbeiten. Zum Entfernen gedrückt halten.', 'Нажмите, чтобы изменить перед отправкой. Удерживайте для удаления.'],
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
  title: ['Title', 'Titel', 'Название'],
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

  /** What is new in this version. */
  seeAll: ['See all {n}', 'Alle {n} ansehen', 'Показать все: {n}'],
  seeDetails: ['See details', 'Details ansehen', 'Подробнее'],

  /** `screens/names.ts`. */
  chats: ['{n} chat | {n} chats', '{n} Chat | {n} Chats', '{n} чат | {n} чата | {n} чатов'],
  noChats: ['No chats', 'Keine Chats', 'Нет чатов'],
  envConnecting: ['Connecting…', 'Verbindet…', 'Подключение…'],
  envReconnecting: ['Reconnecting…', 'Verbindet wieder…', 'Повторное подключение…'],
  cantConnect: ['Can\'t connect', 'Keine Verbindung', 'Не удаётся подключиться'],
  cantConnectWhy: ['Can\'t connect: {why}', 'Keine Verbindung: {why}', 'Не удаётся подключиться: {why}'],
  notChecked: ['Not checked yet', 'Noch nicht geprüft', 'Ещё не проверено'],
  stateUnknown: ['Unknown state', 'Status unbekannt', 'Неизвестное состояние'],
  noEnd: ['No end date', 'Kein Enddatum', 'Без срока окончания'],
  until: ['Until {when}', 'Bis {when}', 'До {when}'],
  ended: ['Ended {when}', 'Beendet am {when}', 'Закончился {when}'],
  and: ['{a} and {b}', '{a} und {b}', '{a} и {b}'],
} satisfies Area
