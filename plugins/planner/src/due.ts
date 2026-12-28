import { localDate, propertyOf, valueOf, type Collection, type DateValue, type Item } from './model.ts'

/**
 * How many items are due today or overdue, by the collection's first date. Only where a board tells what is done
 * (its last column, or a ticked box): elsewhere a date that has passed would count for good.
 */
export function dueCount(collection: Collection, items: readonly Item[], now: number): number {
  const date = collection.properties.find(p => p.type === 'date')
  const board = collection.views.find(v => v.type === 'board' && v.groupBy)
  const group = board?.groupBy ? propertyOf(collection, board.groupBy) : null
  const last = group?.type === 'checkbox' ? true : (group?.type === 'select' || group?.type === 'status') && group.options.length > 1 ? group.options.at(-1)!.id : null
  if (!date || !group || last === null) return 0
  const today = localDate(now)
  return items.filter((item) => {
    const v = valueOf(item, date) as DateValue | null
    if (!v || (v.end ?? v.start).slice(0, 10) > today) return false
    return valueOf(item, group) !== last
  }).length
}
