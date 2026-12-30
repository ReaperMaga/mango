import { views as de } from '../i18n/de/views.ts'
import { spoken } from '../i18n/language.ts'
import { views as ru } from '../i18n/ru/views.ts'
import type { ViewType } from '../model.ts'

export const icons: Record<ViewType, string> = {
  board: 'square-kanban', table: 'table-2', calendar: 'calendar-days', gallery: 'images', list: 'list', timeline: 'chart-gantt',
}

export const en = {
  board: 'Board', table: 'Table', calendar: 'Calendar', gallery: 'Gallery', list: 'List', timeline: 'Timeline',
  showAs: 'Show as…', addDate: 'Add date property', today: 'Today',
  openFull: 'Open full database', independent: 'Create independent view', missing: 'Database unavailable',
  noDate: 'Unscheduled', prev: 'Previous month', next: 'Next month',
  noDateField: 'Choose a date property to schedule items.',
  noItems: 'No items this month', more: (count: number) => '+' + count + ' more', less: 'Show less',
  newItem: (word: string) => 'New ' + word,
  newItemOn: (word: string, day: string) => `New ${word}, ${day}`,
}

export type Strings = typeof en
export const views = spoken<Strings>({ en, de, ru })
