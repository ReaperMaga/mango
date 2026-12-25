import type { Area } from './area'

/**
 * What Mango says about the device it runs on, its connections and what works in them: Settings > Agents, Notifications,
 * Voice, Plugins, Archive and About, and a project's tools. Sentences that name the device come once for an iPhone and
 * once for any other phone, because German and Russian bend the words around it (`src/device.ts` picks). `{system}` is iOS or Android.
 */
export const device = {
  /** Agents: where they are looked for. */
  noEnv: ['No environment yet', 'Noch keine Umgebung', 'Окружений пока нет'],
  noEnvHint: ['Agents run in an environment. Open one, and its agents show up here.', 'Agenten laufen in einer Umgebung. Öffne eine, dann erscheinen ihre Agenten hier.', 'Агенты работают в окружении. Откройте его, и его агенты появятся здесь.'],
  notRunning: ['This environment is not running', 'Diese Umgebung läuft nicht', 'Это окружение не запущено'],
  noneRunning: ['No environment is running', 'Keine Umgebung läuft', 'Ни одно окружение не запущено'],
  notRunningHint: ['An agent\'s sign-in is kept in its environment. Start it, then pull down to look again.', 'Die Anmeldung eines Agenten liegt in seiner Umgebung. Starte sie und ziehe dann nach unten, um erneut zu suchen.', 'Вход агента хранится в его окружении. Запустите окружение и потяните вниз, чтобы проверить снова.'],
  openEnvs: ['Open environments', 'Umgebungen öffnen', 'Открыть окружения'],
  lookingForEnvs: ['Looking for running environments…', 'Laufende Umgebungen werden gesucht …', 'Поиск запущенных окружений…'],
  ownSignIns: ['Each environment keeps its own agents and sign-ins.', 'Jede Umgebung hat ihre eigenen Agenten und Anmeldungen.', 'В каждом окружении свои агенты и свои входы.'],
  /** OpenCode with nothing connected. */
  freeModels: ['Free models only', 'Nur kostenlose Modelle', 'Только бесплатные модели'],

  /** What an installer or a sign-in does, before it starts. */
  beforeInstall: ['Runs {name}\'s own installer in {place}. It downloads the newest version from the internet.', 'Startet den Installer von {name} in {place}. Er lädt die neueste Version aus dem Internet.', 'Запускает установщик {name}. Окружение: {place}. Последняя версия загрузится из интернета.'],
  beforeSignIn: ['Starts {name}\'s own sign-in in {place}. The sign-in stays there and counts for everyone who uses this environment.', 'Startet die Anmeldung von {name} in {place}. Sie bleibt dort und gilt für alle, die diese Umgebung nutzen.', 'Запускает вход {name}. Окружение: {place}. Вход сохраняется там и действует для всех, кто пользуется этим окружением.'],
  startSignIn: ['Start sign-in', 'Anmeldung starten', 'Начать вход'],
  installUnfinished: ['{name} was not installed', '{name} wurde nicht installiert', '{name} не установлен'],
  simulatedAgents: ['This preview has no SSH connection: the sign-ins and limits are made up.', 'Diese Vorschau hat keine SSH-Verbindung: Anmeldungen und Limits sind erfunden.', 'В этом предпросмотре нет подключения SSH: входы и лимиты вымышлены.'],

  /** Notifications, where the phone differs from the desktop's `notifications`. */
  notifyHint: ['When a chat needs you, finishes or fails.', 'Wenn ein Chat dich braucht, fertig ist oder fehlschlägt.', 'Когда чату нужны вы, он завершил работу или произошёл сбой.'],
  awake: ['Mango can tell you only while {system} keeps it awake after you leave. Your agents keep working in their environment either way, and the chats are up to date when you come back.', 'Mango kann dich nur benachrichtigen, solange {system} die App nach dem Verlassen wach hält. Deine Agenten arbeiten in ihrer Umgebung trotzdem weiter, und die Chats sind aktuell, wenn du zurückkommst.', 'Mango может уведомлять, только пока {system} не приостановит приложение после выхода. Агенты в любом случае продолжают работать в своём окружении, а к вашему возвращению чаты обновятся.'],
  notifyOff: ['Notifications are off for Mango', 'Mitteilungen sind für Mango ausgeschaltet', 'Уведомления для Mango выключены'],
  notifyOffIos: ['iOS is not letting Mango show them. Allow them in Settings > Notifications > Mango.', 'iOS lässt Mango keine anzeigen. Erlaube sie unter Einstellungen > Mitteilungen > Mango.', 'iOS не разрешает Mango их показывать. Разрешите их в «Настройки» > «Уведомления» > Mango.'],
  notifyOffAndroid: ['Android is not letting Mango show them. Allow them in Settings > Apps > Mango > Notifications.', 'Android lässt Mango keine anzeigen. Erlaube sie unter Einstellungen > Apps > Mango > Benachrichtigungen.', 'Android не разрешает Mango их показывать. Разрешите их в «Настройки» > «Приложения» > Mango > «Уведомления».'],
  /** Android's list of what Mango notifies about, in the system's settings. */
  channel: ['Chats', 'Chats', 'Чаты'],
  channelHint: ['A chat needs you, finishes or fails.', 'Ein Chat braucht dich, ist fertig oder schlägt fehl.', 'Чату нужны вы, он завершил работу или произошёл сбой.'],
  channelQuiet: ['Chats without sound', 'Chats ohne Ton', 'Чаты без звука'],
  channelQuietHint: ['The same, when “{sound}” is off in Mango.', 'Dasselbe, wenn „{sound}“ in Mango ausgeschaltet ist.', 'То же, когда в Mango выключено «{sound}».'],
  openSettings: ['Open Settings', 'Einstellungen öffnen', 'Открыть настройки'],
  previewHint: ['Off, a notification only says that something happened, so nothing from your work shows on a locked screen.', 'Aus: Die Mitteilung sagt nur, dass etwas passiert ist. So erscheint nichts aus deiner Arbeit auf dem Sperrbildschirm.', 'Если выключено, уведомление лишь сообщает о событии, и на экране блокировки ничего из вашей работы не видно.'],
  simulatedNotify: ['This preview has no notifications. The switches are saved, but nothing is shown.', 'Diese Vorschau hat keine Mitteilungen. Die Schalter werden gespeichert, angezeigt wird nichts.', 'В этом предпросмотре нет уведомлений. Переключатели сохраняются, но ничего не показывается.'],

  /** Voice: where speech becomes text. */
  systemLanguage: ['The language set in {system}.', 'Die in {system} eingestellte Sprache.', 'Язык, выбранный в {system}.'],
  browserLanguage: ['The language of this browser.', 'Die Sprache dieses Browsers.', 'Язык этого браузера.'],
  oneLanguage: ['The language you dictate in. Only one is recognized at a time.', 'Die Sprache, in der du diktierst. Es wird immer nur eine erkannt.', 'Язык, на котором вы диктуете. Одновременно распознаётся только один.'],
  sendAfterHint: ['Send the message as soon as you stop dictating, instead of leaving it in the box to check.', 'Die Nachricht sofort nach dem Diktieren senden, statt sie zum Prüfen im Eingabefeld zu lassen.', 'Отправлять сообщение сразу после диктовки, а не оставлять его в поле для проверки.'],
  recognized: ['Speech is recognized', 'Spracherkennung', 'Распознавание речи'],
  onIphone: ['On this iPhone', 'Auf diesem iPhone', 'На этом iPhone'],
  onPhone: ['On this phone', 'Auf diesem Telefon', 'На этом телефоне'],
  onApple: ['On Apple\'s servers', 'Auf Apples Servern', 'На серверах Apple'],
  onService: ['By a speech service', 'Durch einen Sprachdienst', 'Службой речи'],
  onBrowser: ['By this browser', 'Durch diesen Browser', 'Этим браузером'],
  noRecognizer: ['Not in this build', 'Nicht in diesem Build', 'Нет в этой сборке'],
  onIphoneNote: ['Tap the microphone in a message to dictate it. iOS turns your speech into text on this iPhone, so recordings stay on it. A language it cannot recognize offline goes to Apple\'s servers instead.', 'Tippe in einer Nachricht auf das Mikrofon, um sie zu diktieren. iOS wandelt deine Sprache auf diesem iPhone in Text um, Aufnahmen bleiben also darauf. Eine Sprache, die es offline nicht erkennt, geht stattdessen an Apples Server.', 'Чтобы продиктовать сообщение, нажмите в нём на микрофон. iOS превращает речь в текст на этом iPhone, и записи остаются на нём. Язык, который не распознаётся без сети, обрабатывают серверы Apple.'],
  onAppleNote: ['Tap the microphone in a message to dictate it. This iPhone cannot recognize speech offline, so iOS sends recordings to Apple to turn them into text.', 'Tippe in einer Nachricht auf das Mikrofon, um sie zu diktieren. Dieses iPhone erkennt Sprache nicht offline, daher sendet iOS Aufnahmen zur Umwandlung in Text an Apple.', 'Чтобы продиктовать сообщение, нажмите в нём на микрофон. Этот iPhone не распознаёт речь без сети, поэтому iOS отправляет записи в Apple, чтобы превратить их в текст.'],
  onPhoneNote: ['Tap the microphone in a message to dictate it. Android turns your speech into text on this phone for the languages downloaded for it, so recordings stay on it. Any other language goes to the phone\'s speech service (usually Google\'s) instead.', 'Tippe in einer Nachricht auf das Mikrofon, um sie zu diktieren. Für heruntergeladene Sprachen wandelt Android deine Sprache auf diesem Telefon in Text um, Aufnahmen bleiben also darauf. Jede andere Sprache geht an den Sprachdienst des Telefons (meist von Google).', 'Чтобы продиктовать сообщение, нажмите в нём на микрофон. Для загруженных языков Android превращает речь в текст на этом телефоне, и записи остаются на нём. Другие языки обрабатывает служба речи телефона (обычно от Google).'],
  onServiceNote: ['Tap the microphone in a message to dictate it. This phone cannot recognize speech offline for Mango, so Android\'s speech service (usually Google\'s) may receive recordings to turn them into text.', 'Tippe in einer Nachricht auf das Mikrofon, um sie zu diktieren. Dieses Telefon erkennt Sprache für Mango nicht offline, daher kann der Sprachdienst von Android (meist von Google) Aufnahmen zur Umwandlung in Text erhalten.', 'Чтобы продиктовать сообщение, нажмите в нём на микрофон. Этот телефон не распознаёт речь для Mango без сети, поэтому записи может получать служба речи Android (обычно от Google).'],
  onBrowserNote: ['Tap the microphone in a message to dictate it. In the web preview your browser recognizes speech, which may send recordings to its maker.', 'Tippe in einer Nachricht auf das Mikrofon, um sie zu diktieren. In der Webvorschau erkennt dein Browser die Sprache und sendet Aufnahmen dabei möglicherweise an seinen Hersteller.', 'Чтобы продиктовать сообщение, нажмите в нём на микрофон. В веб-версии речь распознаёт браузер и может отправлять записи своему разработчику.'],
  simulatedVoice: ['This browser has no speech recognition, so the preview simulates dictation.', 'Dieser Browser hat keine Spracherkennung, daher simuliert die Vorschau das Diktat.', 'В этом браузере нет распознавания речи, поэтому диктовка имитируется.'],
  noRecognizerNote: ['This build of Mango has no speech recognition. Install the latest build to dictate messages.', 'Dieser Build von Mango hat keine Spracherkennung. Installiere den neuesten Build, um Nachrichten zu diktieren.', 'В этой сборке Mango нет распознавания речи. Чтобы диктовать сообщения, установите последнюю сборку.'],

  /** Plugins. */
  missionControl: ['Track agents and review results across projects.', 'Behalte Agenten im Blick und prüfe Ergebnisse aus allen Projekten.', 'Следите за агентами и проверяйте результаты по всем проектам.'],
  missionControlOn: ['The radar icon on Home opens it too.', 'Das Radarsymbol auf der Startseite öffnet es ebenfalls.', 'Его открывает и значок радара на главном экране.'],

  /** Archive. */
  archivedHint: ['Archive a chat from its menu to put it away without deleting it.', 'Archiviere einen Chat über sein Menü, um ihn wegzuräumen, ohne ihn zu löschen.', 'Отправьте чат в архив из его меню, чтобы убрать его, не удаляя.'],

  /** About. */
  connection: ['Connection', 'Verbindung', 'Подключение'],
  gallery: ['Component gallery', 'Komponentengalerie', 'Галерея компонентов'],
  simulatedApp: ['This preview has no SSH connection: the environments, their git repositories and every agent reply are simulated.', 'Diese Vorschau hat keine SSH-Verbindung: Umgebungen, Git-Repositorys und alle Antworten der Agenten sind simuliert.', 'В этом предпросмотре нет подключения SSH: окружения, их репозитории git и все ответы агентов имитируются.'],
} satisfies Area
