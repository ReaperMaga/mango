import type { Area } from './area'

/** What went wrong with a connection, on any screen. */
export const errors = {
  offline: ['No internet connection', 'Keine Internetverbindung', 'Нет подключения к интернету'],
  offlineHint: ['Agents keep working in their environments. Mango reconnects and catches up when this phone is back online.', 'Die Agenten arbeiten in ihren Umgebungen weiter. Sobald dieses Gerät wieder online ist, verbindet sich Mango neu und holt alles nach.', 'Агенты продолжают работать в своих окружениях. Когда телефон снова будет в сети, Mango подключится и загрузит всё новое.'],
  reconnecting: ['Reconnecting to {names}…', 'Verbindet wieder mit {names}…', 'Повторное подключение к {names}…'],
  reconnectingMany: ['Reconnecting to {n} environment… | Reconnecting to {n} environments…', 'Verbindet wieder mit {n} Umgebung … | Verbindet wieder mit {n} Umgebungen …', 'Повторное подключение к {n} окружению… | Повторное подключение к {n} окружениям… | Повторное подключение к {n} окружениям…'],
  sshEnded: ['The SSH connection ended. Check the server and port.', 'Die SSH-Verbindung wurde beendet. Prüfe Server und Port.', 'Соединение SSH закрыто. Проверьте сервер и порт.'],
  devServer: ['Unable to connect to the development server.', 'Der Entwicklungsserver ist nicht erreichbar.', 'Не удалось подключиться к серверу разработки.'],
} satisfies Area
