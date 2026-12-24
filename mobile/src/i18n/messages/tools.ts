import type { Area } from './area'

/** A project's files, terminal and browser. */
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
} satisfies Area
