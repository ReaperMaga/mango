/** The table view, in Russian. */

import type { Strings } from '../../views/table/strings.ts'
import { counted, pluralRu } from '../language.ts'
import { items, noun } from './nouns.ts'

const num = (n: number) => n.toLocaleString('ru')
const titled = (title: string) => `«${title || 'Без названия'}»`

export const table: Strings = {
  grid: name => `Таблица ${titled(name)}`,
  title: 'Название',
  untitled: 'Без названия',
  open: 'Открыть',
  openItem: title => `Открыть ${titled(title)}`,
  newItem: word => noun(word).fresh,
  newItemIn: (word, group) => `${noun(word).fresh} в «${group}»`,
  addProperty: 'Добавить свойство',
  selectRow: title => `Выбрать ${titled(title)}`,
  selectAll: 'Выбрать все',
  reorder: 'Перетащите, чтобы изменить порядок',
  checked: 'Отмечено',
  unchecked: 'Не отмечено',
  noGroup: property => (property ? `${property}: не указано` : 'Не указано'),
  edit: column => `Изменить «${column}»`,
  sortAscending: 'По возрастанию',
  sortDescending: 'По убыванию',
  removeSort: 'Убрать сортировку',
  filter: 'Фильтр по столбцу',
  moveLeft: 'Влево',
  moveRight: 'Вправо',
  resetWidth: 'Сбросить ширину',

  selected: (n, word) => `Выбрано: ${items(n, word)}`,
  setProperty: 'Задать свойство',
  duplicate: 'Дублировать',
  delete: 'Удалить',
  clear: 'Снять выделение',
  selectionActions: many => `Выбранные ${noun(many).plural}`,

  count: items,
  // After «из» a noun is in the genitive: из 1 задачи, из 2 задач. The form for a few is the genitive of one.
  countOf: (n, total, word) => `${num(n)} из ${num(total)} ${pluralRu(total, noun(word).few, noun(word).many, noun(word).many)}`,
  sum: n => `Сумма: ${n}`,
  checkedOf: (n, total) => `${num(n)} из ${num(total)}`,
  empty: many => `Пока нет ${noun(many).many}`,
  notPasted: n => `${counted.ru(n, 'значение не подошло', 'значения не подошли', 'значений не подошло')} к типу столбца`,
}
