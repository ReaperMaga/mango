import type { PropertyType } from '../model.ts'

export const PROPERTY_ICONS: Record<PropertyType, string> = {
  text: 'text-initial',
  number: 'hash',
  status: 'circle-dot', files: 'paperclip', formula: 'function-square', relation: 'arrow-up-right', rollup: 'sigma',
  select: 'list',
  multiSelect: 'tags',
  person: 'circle-user',
  date: 'calendar',
  checkbox: 'square-check',
  url: 'link',
  createdTime: 'calendar-plus',
  updatedTime: 'clock',
  unsupported: 'puzzle',
}
