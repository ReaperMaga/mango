/** The board, in Russian. */

import type { Strings } from '../../views/board/strings.ts'
import { counted, pluralRu } from '../language.ts'
import { items, noun } from './nouns.ts'

const num = (n: number) => n.toLocaleString('ru')

export const board: Strings = {
  board: collection => `Доска «${collection}»`,
  column: (group, n, word) => `${group}, ${items(n, word)}`,
  newItem: word => noun(word).fresh,
  newItemIn: (word, group) => `${noun(word).fresh} в «${group}»`,
  dropHere: words => `Перетащите сюда ${noun(words).plural} или нажмите +, чтобы добавить`,
  hasText: 'Есть текст',
  tasks: (done, all) => `Выполнено задач: ${num(done)} из ${num(all)}`,
  itemTitle: 'Название',
  addHint: 'Enter добавляет, Escape завершает',
  addedHidden: title => `Добавлено: «${title}»`,
  addedHiddenBody: 'Поиск или фильтр этого представления скрывает новую запись.',
  open: 'Открыть',
  columnMenu: group => `Действия со столбцом «${group}»`,
  rename: 'Переименовать',
  colour: 'Цвет…',
  colourOf: group => `Цвет столбца «${group}»`,
  setDefault: words => `По умолчанию для новых ${noun(words).many}`,
  collapse: 'Свернуть',
  expand: group => `Развернуть «${group}»`,
  hide: 'Скрыть столбец',
  moveLeft: 'Влево',
  moveRight: 'Вправо',
  deleteGroup: 'Удалить',
  addGroup: () => 'Добавить вариант',
  editGroups: () => 'Изменить варианты…',
  groupName: 'Название',
  hidden: 'Скрытые',
  showGroup: group => `Показать «${group}»`,
  linkedChats: n => (`${pluralRu(n, 'Привязан', 'Привязано', 'Привязано')} ${counted.ru(n, 'чат', 'чата', 'чатов')}`),
  selected: (n, word) => `Выбрано: ${items(n, word)}`,
  several: items,
  moved: (what, group) => `Перемещено в «${group}»: ${what}`,
  movedTo: (what, group, at, of) => `Перемещено в «${group}»: ${what}, место ${num(at)} из ${num(of)}`,
  added: (title, group) => `Добавлено в «${group}»: ${title}`,
  cannotOrder: 'Представление отсортировано, поэтому порядок нельзя изменить вручную',
  columnMoved: (group, at, of) => `Столбец «${group}» перемещён, теперь ${num(at)} из ${num(of)}`,
  dragging: what => `Перемещение: ${what}. Escape отменяет.`,
  cancelled: 'Перемещение отменено',
  groupTitle: 'Выберите, что будет столбцами',
  groupBody: 'На доске есть столбец для каждого значения свойства.',
  createStatus: 'Создать свойство «Статус»',
}
