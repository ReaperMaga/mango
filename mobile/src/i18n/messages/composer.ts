import type { Area } from './area'

/** Writing a message: attachments, replies, asking another agent. */
export const composer = {
  /** The working line: another computer's run needs the person, and what pressing the line does. */
  waitsForYou: ['Waiting for you', 'Wartet auf dich', 'Ждёт вас'],
  showWaiting: ['Shows what it waits for', 'Zeigt, worauf er wartet', 'Показывает, чего он ждёт'],

  /** The model's sheet. */
  currentModel: ['Current model', 'Aktuelles Modell', 'Текущая модель'],
  refreshModels: ['Refresh models', 'Modelle aktualisieren', 'Обновить список моделей'],
  readingModels: ['Reading models', 'Modelle werden gelesen', 'Чтение списка моделей'],
  modelsFailed: ['Couldn\'t refresh the models. Some may be missing.', 'Die Modelle ließen sich nicht aktualisieren. Einige fehlen vielleicht.', 'Не удалось обновить список моделей. Некоторых может не хватать.'],
  noCommand: ['No {agent} command matches /{query}. It is sent as written.', 'Kein Befehl von {agent} passt zu /{query}. Der Text wird so gesendet.', 'У {agent} нет команды /{query}. Текст отправится как есть.'],

  /** The agents' own commands, until their CLI has listed them. */
  cmdCompact: ['Free up context by summarizing the conversation so far', 'Kontext freigeben: das bisherige Gespräch zusammenfassen', 'Освободить контекст, кратко пересказав разговор'],
  cmdCompactArgs: ['<optional custom summarization instructions>', '<eigene Anweisungen für die Zusammenfassung, optional>', '<свои указания для пересказа, необязательно>'],
  cmdContext: ['Show current context usage', 'Anzeigen, wie voll der Kontext ist', 'Показать, насколько заполнен контекст'],
  cmdCodeReview: ['Review the current diff for correctness bugs', 'Den aktuellen Diff auf Fehler prüfen', 'Проверить текущий diff на ошибки'],
  cmdSecurityReview: ['Complete a security review of the pending changes on the current branch', 'Die offenen Änderungen im aktuellen Branch auf Sicherheitslücken prüfen', 'Проверить безопасность текущих изменений в этой ветке'],
  cmdInit: ['Initialize a new CLAUDE.md file with codebase documentation', 'Eine neue CLAUDE.md mit einer Beschreibung der Codebasis anlegen', 'Создать CLAUDE.md с описанием кодовой базы'],
  cmdUsage: ['Show session cost, plan usage, and what is contributing to your limits', 'Kosten der Sitzung, Verbrauch im Tarif und was auf deine Limits zählt', 'Показать стоимость сеанса, расход по тарифу и что расходует лимиты'],
  cmdReview: ['Review the uncommitted changes, or what the instructions ask for', 'Die nicht committeten Änderungen prüfen, oder was in den Anweisungen steht', 'Проверить незакоммиченные изменения или то, что сказано в указаниях'],
  cmdReviewArgs: ['[instructions]', '[Anweisungen]', '[указания]'],
  cmdCompactCodex: ['Summarize the conversation so far to free up context', 'Das bisherige Gespräch zusammenfassen, um Kontext freizugeben', 'Кратко пересказать разговор, чтобы освободить контекст'],
  cmdInitCodex: ['Create an AGENTS.md with instructions for Codex', 'Eine AGENTS.md mit Anweisungen für Codex anlegen', 'Создать AGENTS.md с указаниями для Codex'],

  /** The chat's screen. */
  gone: ['This chat is gone', 'Diesen Chat gibt es nicht mehr', 'Этого чата больше нет'],
  goneHint: ['It was deleted, here or on another computer.', 'Er wurde gelöscht, hier oder auf einem anderen Computer.', 'Его удалили здесь или на другом компьютере.'],
  goBack: ['Go back', 'Zurück', 'Вернуться'],
  backToBoard: ['Back to Mission Control', 'Zurück zu Mission Control', 'Назад в Mission Control'],
  chatActions: ['Chat actions', 'Chat-Aktionen', 'Действия с чатом'],
  offlineBusy: ['{agent} keeps working in {name}. Mango reconnects when this phone is back online.', '{agent} arbeitet in {name} weiter. Mango verbindet sich wieder, sobald dieses Gerät online ist.', '{agent} продолжает работать в {name}. Mango подключится снова, когда телефон будет в сети.'],
  offlineIdle: ['Messages can go out once this phone is back online.', 'Nachrichten gehen wieder raus, sobald dieses Gerät online ist.', 'Сообщения можно будет отправить, когда телефон снова будет в сети.'],
  cantSend: ['{name} can\'t be reached right now, so messages can\'t go out. {why}', '{name} ist gerade nicht erreichbar, deshalb gehen keine Nachrichten raus. {why}', 'Нет связи с {name}, поэтому сообщения не отправляются. {why}'],
  worktreeHint: ['Your first message makes a worktree with its own folder and branch.', 'Deine erste Nachricht erstellt einen Worktree mit eigenem Ordner und Branch.', 'Первое сообщение создаст worktree со своей папкой и веткой.'],

  /** Attaching files. */
  attachFiles: ['Attach files', 'Dateien anhängen', 'Прикрепить файлы'],
  attachHint: ['Files go into {name}, where {agent} reads them. Pictures are also shown to it directly.', 'Dateien kommen nach {name}, wo {agent} sie liest. Bilder sieht {agent} auch direkt.', 'Файлы попадут в {name}, где их прочитает {agent}. Изображения {agent} видит и напрямую.'],
  notAttached: ['Not attached', 'Nicht angehängt', 'Не прикреплено'],
  photoLibrary: ['Photo Library', 'Fotomediathek', 'Медиатека'],
  takePhoto: ['Take Photo', 'Foto aufnehmen', 'Сделать фото'],
  chooseFile: ['Choose File', 'Datei auswählen', 'Выбрать файл'],

  onlyFirst: [
    'Only the first file went along: a message can carry up to {max} files. | Only the first {n} went along: a message can carry up to {max} files.',
    'Nur die erste Datei wurde angehängt: Eine Nachricht kann bis zu {max} Dateien enthalten. | Nur die ersten {n} wurden angehängt: Eine Nachricht kann bis zu {max} Dateien enthalten.',
    'Прикреплён только {n} файл: в сообщении может быть до {max} файлов. | Прикреплены только первые {n} файла: в сообщении может быть до {max} файлов. | Прикреплены только первые {n} файлов: в сообщении может быть до {max} файлов.',
  ],
  cameraDenied: ['Mango may not use the camera. Allow it in Settings > Mango > Camera.', 'Mango darf die Kamera nicht verwenden. Erlaube es unter Einstellungen > Mango > Kamera.', 'Mango не разрешено использовать камеру. Разрешите это в «Настройки» > Mango > «Камера».'],
  cameraDeniedAndroid: ['Mango may not use the camera. Allow it in Settings > Apps > Mango > Permissions.', 'Mango darf die Kamera nicht verwenden. Erlaube es unter Einstellungen > Apps > Mango > Berechtigungen.', 'Mango не разрешено использовать камеру. Разрешите это в «Настройки» > «Приложения» > Mango > «Разрешения».'],

  listening: ['Listening…', 'Hört zu …', 'Слушает…'],
  finishing: ['Finishing…', 'Wird abgeschlossen …', 'Завершение…'],
  stopDictation: ['Stop dictation', 'Diktat beenden', 'Остановить диктовку'],
  openSettings: ['Open Settings', 'Einstellungen öffnen', 'Открыть Настройки'],
  voiceSettings: ['Voice settings', 'Spracheingabe einstellen', 'Настройки голосового ввода'],

  /** Dictation. `device` is one of the three rows below, `language` the recognizer's or `yourLanguage`, which starts the German and Russian sentences. */
  onIphone: ['iPhone', 'auf diesem iPhone', 'на этом iPhone'],
  onPhone: ['phone', 'auf diesem Telefon', 'на этом телефоне'],
  onBrowser: ['browser', 'in diesem Browser', 'в этом браузере'],
  yourLanguage: ['your language', 'Deine Sprache', 'Ваш язык'],
  /** The dictation language in Settings: the phone's own. */
  autoLanguage: ['Automatic', 'Automatisch', 'Автоматически'],
  voiceDenied: ['Mango may not use the microphone or speech recognition. Allow both for Mango in the {device}\'s Settings.', 'Mango darf {device} Mikrofon oder Spracherkennung nicht verwenden. Erlaube beides in den Einstellungen unter Mango.', 'Mango не разрешено использовать {device} микрофон или распознавание речи. Разрешите и то и другое для Mango в Настройках.'],
  voiceDeniedAndroid: ['Mango may not use the microphone. Allow it in Settings > Apps > Mango > Permissions.', 'Mango darf das Mikrofon nicht verwenden. Erlaube es unter Einstellungen > Apps > Mango > Berechtigungen.', 'Mango не разрешено использовать микрофон. Разрешите это в «Настройки» > «Приложения» > Mango > «Разрешения».'],
  voiceRestricted: ['Speech recognition is turned off on this {device} by Screen Time. Allow it under Content & Privacy Restrictions.', 'Die Spracherkennung ist {device} durch die Bildschirmzeit gesperrt. Erlaube sie dort unter „Beschränkungen“.', 'Распознавание речи {device} отключено Экранным временем. Разрешите его в разделе «Контент и конфиденциальность».'],
  voiceLanguage: ['This {device} can\'t recognize {language}. Pick another language in Settings > Voice.', '{language} wird {device} nicht erkannt. Wähle unter Einstellungen > Spracheingabe eine andere Sprache.', '{language} не распознаётся {device}. Выберите другой язык в «Настройки» > «Голосовой ввод».'],
  voiceUnavailable: ['Speech recognition isn\'t available on this {device} right now. Check that Dictation is on in Settings > General > Keyboard, then try again.', 'Die Spracherkennung ist {device} gerade nicht verfügbar. Prüfe, ob unter Einstellungen > Allgemein > Tastatur die Diktierfunktion aktiviert ist, und versuch es erneut.', 'Распознавание речи {device} сейчас недоступно. Проверьте, что в «Настройки» > «Основные» > «Клавиатура» включена диктовка, и повторите попытку.'],
  voiceUnavailableAndroid: ['Speech recognition isn\'t available on this {device} right now. Check that a speech recognition service (such as Speech Recognition & Synthesis from Google) is installed and on, then try again.', 'Die Spracherkennung ist {device} gerade nicht verfügbar. Prüfe, ob ein Dienst zur Spracherkennung (etwa „Spracherkennung & Sprachsynthese“ von Google) installiert und aktiviert ist, und versuch es erneut.', 'Распознавание речи {device} сейчас недоступно. Проверьте, что служба распознавания речи (например, «Распознавание и синтез речи» от Google) установлена и включена, и повторите попытку.'],
  voiceNoModule: ['This build of Mango has no speech recognition. Install the latest build to dictate.', 'Dieser Build von Mango hat keine Spracherkennung. Installiere den neuesten Build, um zu diktieren.', 'В этой сборке Mango нет распознавания речи. Чтобы диктовать, установите последнюю сборку.'],
  voiceNothing: ['Nothing was heard. Tap the microphone and speak.', 'Es war nichts zu hören. Tippe auf das Mikrofon und sprich.', 'Ничего не слышно. Нажмите на микрофон и говорите.'],
  voiceNetwork: ['Recognizing {language} needs a connection here. Connect and try again, or pick a language this {device} recognizes offline.', '{language} wird {device} nur mit Internetverbindung erkannt. Stell eine Verbindung her und versuch es erneut, oder wähle eine Sprache, die offline erkannt wird.', '{language} распознаётся {device} только при подключении к интернету. Подключитесь и повторите попытку или выберите язык, который распознаётся без сети.'],
  voiceAudio: ['The microphone could not be opened. Close other apps that are recording, then try again.', 'Das Mikrofon konnte nicht geöffnet werden. Schließ andere Apps, die gerade aufnehmen, und versuch es erneut.', 'Не удалось открыть микрофон. Закройте другие приложения, которые ведут запись, и повторите попытку.'],
  voiceInterrupted: ['Dictation stopped: something else took the microphone. What was heard is kept.', 'Diktat beendet: Das Mikrofon wird anderweitig verwendet. Was schon erkannt wurde, bleibt erhalten.', 'Диктовка остановлена: микрофон занят другим приложением. Уже распознанное сохранено.'],
  voiceBusy: ['Speech recognition is busy. Try again in a moment.', 'Die Spracherkennung ist gerade beschäftigt. Versuch es gleich noch einmal.', 'Распознавание речи занято. Повторите попытку чуть позже.'],
  voiceNoBrowser: ['This browser has no speech recognition.', 'Dieser Browser hat keine Spracherkennung.', 'В этом браузере нет распознавания речи.'],
  voiceStopped: ['Dictation stopped: {error}', 'Diktat beendet: {error}', 'Диктовка остановлена: {error}'],
  voiceFailed: ['Dictation stopped with an error. Try again.', 'Das Diktat wurde wegen eines Fehlers beendet. Versuch es erneut.', 'Диктовка остановлена из-за ошибки. Повторите попытку.'],
} satisfies Area
