import type { Area } from './area'

/** Settings > Mango Cloud: signing this phone in, what the account may use, and the server's environments. */
export const server = {
  lede: ['A program for a Linux server of your own. Your computers, your phone and your team share its environments. Mango works fully without it.', 'Ein Programm für deinen eigenen Linux-Server. Deine Computer, dein Telefon und dein Team teilen sich seine Umgebungen. Mango funktioniert auch ohne ihn vollständig.', 'Программа для вашего собственного Linux-сервера. Его окружения общие для ваших компьютеров, телефона и команды. Mango полностью работает и без него.'],
  address: ['Address', 'Adresse', 'Адрес'],
  addressHint: ['The one you open in a browser.', 'Die, die du im Browser öffnest.', 'Тот, который вы открываете в браузере.'],
  connect: ['Connect', 'Verbinden', 'Подключить'],
  again: ['Connect again', 'Erneut verbinden', 'Подключить снова'],

  /** A sign-in under way. */
  compare: ['Allow this phone in the browser', 'Erlaube dieses Gerät im Browser', 'Разрешите этот телефон в браузере'],
  compareHint: ['Sign in on {host} and allow it only if the page shows this code:', 'Melde dich auf {host} an und erlaube es nur, wenn die Seite diesen Code zeigt:', 'Войдите на {host} и разрешайте, только если на странице этот код:'],
  code: ['Code {code}', 'Code {code}', 'Код {code}'],
  openBrowser: ['Open browser', 'Browser öffnen', 'Открыть браузер'],
  waiting: ['Waiting until {time}', 'Wartet bis {time}', 'Ожидание до {time}'],
  denied: ['The request was refused in the browser', 'Die Anfrage wurde im Browser abgelehnt', 'Запрос отклонён в браузере'],
  deniedHint: ['This phone was not signed in. Connect again to ask anew.', 'Dieses Gerät wurde nicht angemeldet. Verbinde es erneut, um noch einmal zu fragen.', 'Телефон не вошёл. Подключите его снова, чтобы повторить запрос.'],
  expired: ['The code has expired', 'Der Code ist abgelaufen', 'Срок действия кода истёк'],
  expiredHint: ['Nobody allowed this phone in time. Connect again for a new code.', 'Niemand hat dieses Gerät rechtzeitig erlaubt. Verbinde es erneut, um einen neuen Code zu bekommen.', 'Телефон не разрешили вовремя. Подключите его снова, чтобы получить новый код.'],
  browserFailed: ['The browser did not open. Open {url} yourself.', 'Der Browser wurde nicht geöffnet. Öffne {url} selbst.', 'Браузер не открылся. Откройте {url} сами.'],

  /** Signed out by the server. */
  signedOut: ['This phone was signed out', 'Dieses Gerät wurde abgemeldet', 'Этот телефон отключён'],
  signedOutHint: ['{host} no longer knows its sign-in. Environments you added from there stop opening until you connect again.', '{host} kennt die Anmeldung nicht mehr. Umgebungen, die du von dort hinzugefügt hast, lassen sich erst wieder öffnen, wenn du dich erneut verbindest.', '{host} больше не признаёт его вход. Окружения, добавленные оттуда, не откроются, пока вы не подключитесь снова.'],
  asking: ['Asking the server', 'Server wird gefragt', 'Запрос к серверу'],

  /** Connected: who, and what for. */
  owner: ['Owner', 'Inhaber', 'Владелец'],
  admin: ['Admin', 'Admin', 'Администратор'],
  member: ['Member', 'Mitglied', 'Участник'],
  dashboard: ['Open dashboard', 'Dashboard öffnen', 'Открыть панель'],
  lore: ['Lore server', 'Lore-Server', 'Сервер Lore'],
  forMembers: ['Your account may use the server\'s Lore server and the Planner, in Mango on a computer. This server has environments for admins only. In a newer version their owners can give you access.', 'Mit deinem Konto kannst du den Lore-Server und den Planner dieses Servers nutzen, in Mango auf einem Computer. Umgebungen hat dieser Server nur für Admins. In einer neueren Version können ihre Besitzer dir Zugang geben.', 'Вашей учётной записи доступны сервер Lore и Planner этого сервера, в Mango на компьютере. Окружения на нём доступны только администраторам. В новой версии их владельцы смогут дать вам доступ.'],

  /** Its environments. */
  envs: ['On the server', 'Auf dem Server', 'На сервере'],
  envsHint: ['Adding one lets this phone\'s key in on that machine.', 'Beim Hinzufügen wird der Schlüssel dieses Geräts auf der Maschine zugelassen.', 'При добавлении ключ этого телефона получает доступ к машине.'],
  envsNew: ['Add new machines, and choose who may use yours, in the dashboard.', 'Neue Maschinen und wer deine verwenden darf, legst du im Dashboard fest.', 'Новые машины и доступ к вашим настраиваются в панели.'],
  by: ['From {name}', 'Von {name}', 'Владелец: {name}'],
  noEnvs: ['No environments on the server yet', 'Auf dem Server gibt es noch keine Umgebungen', 'На сервере пока нет окружений'],
  noEnvsHint: ['Add a machine in the dashboard, then pull down to refresh.', 'Füge im Dashboard eine Maschine hinzu und ziehe dann nach unten, um zu aktualisieren.', 'Добавьте машину в панели, затем потяните вниз, чтобы обновить.'],
  noEnvsGiven: ['An environment appears here once its owner gives you access.', 'Eine Umgebung erscheint hier, sobald ihr Besitzer dir Zugang gibt.', 'Окружение появится здесь, когда его владелец даст вам доступ.'],
  incus: ['Incus server', 'Incus-Server', 'Сервер Incus'],
  machine: ['Machine', 'Maschine', 'Машина'],
  here: ['On this phone', 'Auf diesem Gerät', 'На этом телефоне'],
  letIn: ['Let in again', 'Wieder zulassen', 'Вернуть доступ'],
  letInHint: ['Needs this phone\'s new key', 'Braucht den neuen Schlüssel dieses Geräts', 'Нужен новый ключ этого телефона'],
  movedHint: ['Has a new address', 'Hat eine neue Adresse', 'Адрес изменился'],
  addNamed: ['Add {name}', '{name} hinzufügen', 'Добавить: {name}'],
  letInNamed: ['Let this phone in to {name} again', 'Dieses Gerät auf {name} wieder zulassen', 'Вернуть телефону доступ: {name}'],
  updateNamed: ['Update {name}', '{name} aktualisieren', 'Обновить: {name}'],
  failed: ['{name} could not be added', '{name} konnte nicht hinzugefügt werden', 'Не удалось добавить: {name}'],
  gone: ['No longer on the server', 'Nicht mehr auf dem Server', 'Больше не на сервере'],
  goneHint: ['They were removed there, or you no longer have access. They stay on this phone until you remove them.', 'Sie wurden dort entfernt, oder du hast keinen Zugang mehr. Auf diesem Gerät bleiben sie, bis du sie entfernst.', 'Их удалили там, или у вас больше нет доступа. На телефоне они останутся, пока вы их не удалите.'],

  /** An environment that came from the server, on its own page. */
  from: ['From', 'Von', 'Откуда'],
  cut: ['This phone\'s key for it is gone', 'Der Schlüssel dieses Geräts dafür ist weg', 'Ключа телефона для него больше нет'],
  cutHint: ['It came from {host}. Connect there and let this phone in again.', 'Sie kam von {host}. Verbinde dich dort und lass dieses Gerät wieder zu.', 'Оно с сервера {host}. Подключитесь к нему и верните телефону доступ.'],
  removeHint: ['It stays on Mango Cloud, and you can add it again from there.', 'In der Mango Cloud bleibt sie bestehen und lässt sich von dort wieder hinzufügen.', 'На Mango Cloud оно останется, и его можно будет добавить снова.'],

  /** Leaving the server. */
  disconnect: ['Disconnect…', 'Trennen …', 'Отключить…'],
  disconnectTitle: ['Disconnect from {host}?', 'Verbindung zu {host} trennen?', 'Отключиться от {host}?'],
  disconnectHint: ['This phone is signed out there, and its token and key are deleted.', 'Dieses Gerät wird dort abgemeldet, Token und Schlüssel werden gelöscht.', 'Телефон выйдет на сервере, его токен и ключ будут удалены.'],
  staying: ['It stays in the list but stops working, because its key is gone: {names}. | They stay in the list but stop working, because their key is gone: {names}.', 'Bleibt in der Liste, funktioniert aber nicht mehr, weil der Schlüssel fehlt: {names}. | Bleiben in der Liste, funktionieren aber nicht mehr, weil der Schlüssel fehlt: {names}.', 'Останется в списке, но перестанет работать без ключа: {names}. | Останутся в списке, но перестанут работать без ключа: {names}. | Останутся в списке, но перестанут работать без ключа: {names}.'],
  disconnectNow: ['Disconnect', 'Trennen', 'Отключить'],
  anyway: ['Disconnect anyway', 'Trotzdem trennen', 'Всё равно отключить'],
  anywayHint: ['The server could not be told. If you go on, revoke this phone under Devices in its dashboard as well.', 'Der Server konnte nicht benachrichtigt werden. Wenn du fortfährst, widerrufe dieses Gerät auch im Dashboard unter Geräte.', 'Серверу не удалось сообщить. Если продолжить, отзовите телефон и в его панели, в разделе «Устройства».'],
  leftTitle: ['Disconnected', 'Getrennt', 'Отключено'],
  left: ['The server could not reach these to take this phone\'s key off, and keeps trying: {names}. The key itself is deleted here.', 'Der Server konnte diese nicht erreichen, um den Schlüssel dieses Geräts zu entfernen, und versucht es weiter: {names}. Der Schlüssel selbst ist hier gelöscht.', 'Сервер не смог убрать ключ телефона отсюда и продолжит попытки: {names}. Сам ключ на телефоне удалён.'],

  /** `lore login` in an environment. */
  loreSignIn: ['Sign in to Lore…', 'Bei Lore anmelden …', 'Войти в Lore…'],
  loreTitle: ['Sign in to Lore', 'Bei Lore anmelden', 'Вход в Lore'],
  loreHint: ['Runs Lore\'s own sign-in in {place}. It counts for everyone who uses this environment.', 'Startet Lores eigene Anmeldung in {place}. Sie gilt für alle, die diese Umgebung nutzen.', 'Запускает вход самого Lore. Окружение: {place}. Вход действует для всех, кто пользуется этим окружением.'],
  loreCode: ['The page asks for or shows this code:', 'Die Seite fragt nach diesem Code oder zeigt ihn:', 'Страница спросит или покажет этот код:'],
  openPage: ['Open {page}', '{page} öffnen', 'Открыть {page}'],
} satisfies Area
