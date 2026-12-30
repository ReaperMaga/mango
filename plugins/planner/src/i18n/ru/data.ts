/** data, in Russian. */

import type { Strings } from '../../data/strings.ts'
import { counted } from '../language.ts'

export const data: Strings = {
  thisComputer: 'Этот компьютер',
  tooManyDocs: (n, most) => `Это ${counted.ru(n, 'документ', 'документа', 'документов')} за один раз. Можно не больше ${most.toLocaleString('ru')}, поэтому ничего не изменено.`,
  idTaken: id => `Документ с идентификатором ${id} уже есть.`,

  connecting: 'Подключение к серверу Planner…',
  notConnected: 'Сервер Planner, на котором это хранится, не подключён.',
  lost: 'Соединение с сервером Planner прервано.',
  unreachable: 'Сервер Planner недоступен.',
  noAnswer: 'Сервер Planner не ответил вовремя.',
  webPage: 'Сервер Planner недоступен: вместо него ответила веб-страница.',
  otherAnswered: status => `Сервер Planner недоступен: вместо него ответило что-то другое (${status}).`,
  answered: status => `Сервер Planner ответил кодом ${status}.`,
  tooLarge: 'Это больше, чем сервер Planner принимает за один раз.',
  unreadable: 'Эта версия Planner не может прочитать ответ сервера Planner.',
  notAServer: 'По этому адресу отвечает не сервер Planner.',
  otherVersion: (theirs, ours) => `Сервер Planner использует протокол версии ${theirs}, а этот Planner версии ${ours}. Обновите то, что старее.`,
  tokenEnded: 'Сервер Planner больше не принимает токен доступа.',
  tokenReads: 'С этим токеном сервер Planner разрешает только чтение.',
  readOnlyIn: space => `В пространстве «${space}» вам доступно только чтение.`,

  badAddress: 'Это не веб-адрес. Он выглядит так: https://planner.example.com.',
  noToken: 'Вставьте токен доступа, который вы получили от сервера.',
  tokenRefused: 'Сервер не принял этот токен доступа.',
  newToken: 'Вставьте новый токен доступа в разделе Настройки > Сервер Planner.',
  cloudFirst: 'Сначала подключите этот компьютер в разделе Настройки > Mango Cloud.',
  otherCloud: 'Теперь на этом компьютере выполнен вход в другой Mango Cloud. Подключите к нему Planner в разделе Настройки > Mango Cloud.',
  serverFirst: 'Сначала подключитесь к серверу Planner.',
  noName: 'Введите имя, которое увидят все в пространстве.',
  nameWithAt: 'Имя не может начинаться с @.',
}
