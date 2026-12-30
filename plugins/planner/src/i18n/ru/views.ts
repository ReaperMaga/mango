/** views, in Russian. */

import type { Strings } from '../../views/strings.ts'
import { noun } from './nouns.ts'

export const views: Strings = {
  board: 'Доска', table: 'Таблица', calendar: 'Календарь', gallery: 'Галерея', list: 'Список', timeline: 'Хронология',
  showAs: 'Показать как…', addDate: 'Добавить свойство с датой', today: 'Сегодня',
  openFull: 'Открыть всю базу данных', independent: 'Создать отдельное представление', missing: 'База данных недоступна',
  noDate: 'Без даты', prev: 'Предыдущий месяц', next: 'Следующий месяц',
  noDateField: 'Выберите свойство с датой, чтобы планировать записи.',
  noItems: 'В этом месяце записей нет', more: count => `Ещё ${count}`, less: 'Свернуть',
  newItem: word => noun(word).fresh,
  newItemOn: (word, day) => `${noun(word).fresh}, ${day}`,
}
