import type { Area } from './area'

/** Environments: the list, the page of one, joining one and adding a server. Most words are the desktop's `envs`. */
export const envs = {
  ownerInstalls: ['Only the owner can install components.', 'Nur der Eigentümer kann Komponenten installieren.', 'Устанавливать компоненты может только владелец.'],

  /** What is next, where the phone has a thing of its own to say. */
  askNew: ['Ask {from} for a new link.', 'Bitte {from} um einen neuen Link.', 'Попросите новую ссылку: {from}.'],

  /** A server's page. */
  loading: ['Loading environments', 'Umgebungen werden geladen', 'Загрузка окружений'],
  none: ['No environments on this server yet', 'Auf diesem Server gibt es noch keine Umgebungen', 'На этом сервере пока нет окружений'],
  noneHint: ['Create one in Mango on your computer, then pull down to refresh.', 'Erstelle eine in Mango auf deinem Computer und ziehe dann nach unten, um zu aktualisieren.', 'Создайте его в Mango на компьютере, затем потяните вниз, чтобы обновить.'],
  removed: ['This environment is gone', 'Diese Umgebung gibt es nicht mehr', 'Этого окружения больше нет'],
  removedHint: ['It was removed from this phone.', 'Sie wurde von diesem Gerät entfernt.', 'Оно удалено с этого телефона.'],
  home: ['Back to Home', 'Zur Startseite', 'На главный экран'],

  /** Start, stop and install. */
  menuOf: ['Actions for {name}', 'Aktionen für {name}', 'Действия: {name}'],
  stopTitle: ['Stop {name}?', '{name} stoppen?', 'Остановить {name}?'],
  stopHint: ['Agents, terminals and everything else running in it are interrupted.', 'Agenten, Terminals und alles andere, was darin läuft, werden unterbrochen.', 'Агенты, терминалы и всё, что в нём работает, будут прерваны.'],
  tools: ['Add or update tools…', 'Werkzeuge hinzufügen oder aktualisieren…', 'Добавить или обновить инструменты…'],
  toolsTitle: ['Add or update tools', 'Werkzeuge hinzufügen oder aktualisieren', 'Добавить или обновить инструменты'],
  installTitle: ['Install {tool} in {name}?', '{tool} in {name} installieren?', 'Установить {tool} в {name}?'],
  installHint: ['This installs or updates system software as root in this environment. Keep Mango open until it finishes.', 'Das installiert oder aktualisiert Systemsoftware als root in dieser Umgebung. Lass Mango geöffnet, bis es fertig ist.', 'Системные программы в этом окружении будут установлены или обновлены от имени root. Не закрывайте Mango до завершения.'],
  installFailed: ['{tool} could not be installed', '{tool} konnte nicht installiert werden', 'Не удалось установить {tool}'],

  /** Its sheet: this phone's key, leaving it, removing it. */
  check: ['Check connection', 'Verbindung prüfen', 'Проверить подключение'],
  key: ['This phone\'s key', 'Schlüssel dieses Geräts', 'Ключ этого телефона'],
  keyHint: ['The line that lets this phone in. It belongs in ~/.ssh/authorized_keys of {user} on {host}.', 'Die Zeile, die dieses Gerät hereinlässt. Sie gehört in ~/.ssh/authorized_keys von {user} auf {host}.', 'Строка, которая даёт доступ этому телефону. Её место в ~/.ssh/authorized_keys пользователя {user} на {host}.'],
  keyMissing: ['This phone\'s key for the server is missing. Remove the server and add it again.', 'Der Schlüssel dieses Geräts für den Server fehlt. Entferne den Server und füge ihn neu hinzu.', 'Ключа этого телефона для сервера нет. Удалите сервер и добавьте его снова.'],
  copyKey: ['Copy key', 'Schlüssel kopieren', 'Скопировать ключ'],
  removeKey: ['This phone deletes its key for it. Take the key\'s line out of ~/.ssh/authorized_keys there as well.', 'Dieses Gerät löscht seinen Schlüssel dafür. Entferne die Zeile des Schlüssels dort auch aus ~/.ssh/authorized_keys.', 'Телефон удалит свой ключ для него. Уберите строку с ключом и из ~/.ssh/authorized_keys на сервере.'],
  leaveNote: ['Its chats stay there. To come back you need a new share link.', 'Ihre Chats bleiben dort. Um zurückzukommen, brauchst du einen neuen Link.', 'Его чаты останутся там. Чтобы вернуться, понадобится новая ссылка.'],

  /** Adding a server: where it is, then this phone's key and the server's fingerprint. */
  addLede: ['A server you reach over SSH that runs Incus. Mango makes a key for it that never leaves this phone.', 'Ein Server mit Incus, den du über SSH erreichst. Mango erstellt dafür einen Schlüssel, der dieses Gerät nie verlässt.', 'Сервер с Incus, доступный по SSH. Mango создаст для него ключ, который не покидает этот телефон.'],
  destHint: ['user@host, as you would type it after ssh.', 'user@host, wie du es nach ssh eingeben würdest.', 'user@host, как после команды ssh.'],
  destInvalid: ['Use user@host, such as ops@203.0.113.10.', 'Verwende user@host, zum Beispiel ops@203.0.113.10.', 'Укажите user@host, например ops@203.0.113.10.'],
  nameHint: ['Leave it empty to use the host.', 'Ohne Namen zeigt Mango den Host.', 'Если оставить пустым, будет показан хост.'],
  giveKey: ['Give the server this phone\'s key', 'Gib dem Server den Schlüssel dieses Geräts', 'Добавьте на сервер ключ этого телефона'],
  compare: ['Compare the server\'s fingerprint', 'Vergleiche den Fingerabdruck des Servers', 'Сверьте отпечаток сервера'],
  compareHint: ['{host} answered with this host key. Trust it only if the server itself prints the same for:', '{host} hat mit diesem Host-Schlüssel geantwortet. Vertraue ihm nur, wenn der Server selbst dasselbe ausgibt für:', '{host} ответил этим ключом хоста. Доверяйте ему, только если сам сервер выводит то же самое по команде:'],
  trust: ['Trust and add', 'Vertrauen und hinzufügen', 'Доверять и добавить'],

  /** Joining from a share code or link. The title has to fit beside "Cancel". */
  join: ['Join environment', 'Umgebung beitreten', 'Присоединиться'],
  scanHint: ['Scan the code Mango shows on your computer when an environment is shared.', 'Scanne den Code, den Mango auf dem Computer zeigt, wenn eine Umgebung geteilt wird.', 'Отсканируйте код, который Mango показывает на компьютере, когда окружением делятся.'],
  pointCamera: ['Point the camera at the code on the computer.', 'Richte die Kamera auf den Code am Computer.', 'Наведите камеру на код на экране компьютера.'],
  startingCamera: ['Starting the camera', 'Kamera startet', 'Камера включается'],
  needsCamera: ['Mango needs the camera to scan a code', 'Zum Scannen braucht Mango die Kamera', 'Чтобы сканировать код, Mango нужна камера'],
  cameraUse: ['It is used only while this screen is open.', 'Sie wird nur verwendet, solange dieser Bildschirm offen ist.', 'Она используется, только пока открыт этот экран.'],
  cameraOff: ['Camera access is off for Mango. Turn it on in the phone\'s Settings, or paste the link below.', 'Mango darf die Kamera nicht verwenden. Erlaube es in den Einstellungen des Geräts, oder füge unten den Link ein.', 'Mango не разрешён доступ к камере. Включите его в настройках телефона или вставьте ссылку ниже.'],
  allowCamera: ['Allow camera', 'Kamera erlauben', 'Разрешить камеру'],
  openSettings: ['Open Settings', 'Einstellungen öffnen', 'Открыть настройки'],
  cameraFailed: ['The camera could not start: {why}', 'Die Kamera konnte nicht starten: {why}', 'Камера не включилась: {why}'],
  notACode: ['That isn\'t a Mango share code. Scan the one Mango shows when an environment is shared.', 'Das ist kein Mango-Code. Scanne den, den Mango beim Teilen einer Umgebung zeigt.', 'Это не код Mango. Отсканируйте тот, что Mango показывает, когда окружением делятся.'],
  orPaste: ['Or paste the link', 'Oder füge den Link ein', 'Или вставьте ссылку'],
  noLinkCopied: ['There is no Mango share link in the clipboard. Copy the whole line that starts with mango://join/.', 'In der Zwischenablage ist kein Mango-Link zum Teilen. Kopiere die ganze Zeile, die mit mango://join/ beginnt.', 'В буфере обмена нет ссылки доступа Mango. Скопируйте всю строку, которая начинается с mango://join/.'],
  clipboardFailed: ['Mango couldn\'t read the clipboard. Paste the link into the field instead.', 'Mango konnte die Zwischenablage nicht lesen. Füge den Link in das Feld ein.', 'Mango не смог прочитать буфер обмена. Вставьте ссылку в поле.'],
  paste: ['Paste', 'Einfügen', 'Вставить'],
  badLink: ['This link is incomplete or damaged. Copy the whole line that starts with mango://join/.', 'Dieser Link ist unvollständig oder beschädigt. Kopiere die ganze Zeile, die mit mango://join/ beginnt.', 'Ссылка неполная или повреждена. Скопируйте всю строку, которая начинается с mango://join/.'],
  newerLink: ['This link is from a newer Mango. Update Mango to join it.', 'Dieser Link stammt aus einem neueren Mango. Aktualisiere Mango, um beizutreten.', 'Эта ссылка из более новой версии Mango. Обновите Mango, чтобы присоединиться.'],
  otherLink: ['Use another link', 'Anderen Link verwenden', 'Другая ссылка'],
} satisfies Area
