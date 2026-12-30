import { colorAt, newId, storedValue, type Item, type Property } from '../model.ts'
import { manyBetween, spread, type Ordered } from '../order.ts'
import type { JsonObject, PatchOp } from '../patch.ts'
import type { SourceOp } from '../data/source.ts'
import type { PlannerStore } from '../store.ts'
import { propertyData, templateData, viewData } from '../templates.ts'
import { databasesOn, draftId, withDatabases } from './document.ts'
import { cell, validateTable, type Draft, type Table } from './draft.ts'
import { strings } from './strings.ts'
import { assignees, type Context } from './target.ts'

export interface Destination {
  mode: 'create' | 'append' | 'replace' | 'insert'
  folderId?: string
  place?: string
  source?: string
}

function after(list: readonly Ordered[], count: number) {
  const keys = manyBetween(list.at(-1)?.order ?? null, null, count)
  if (!keys) throw Error(strings.errors.noPlace)
  return keys
}

function createItem(collectionId: string, title: string, body: string, order: string, values: JsonObject = {}): SourceOp {
  return { kind: 'item', id: newId(), collectionId, op: 'create',
    data: { title, body, icon: null, order, values, chats: {}, createdAt: Date.now() } }
}

function database(table: Table, id: string, items: readonly Item[], context?: Context) {
  const ops: SourceOp[] = []
  const current = context?.collection
  const existing = current?.properties ?? []
  validateTable(table, current?.properties, context?.people)
  const fields = new Map(existing.map(p => [p.name, p]))
  const properties: JsonObject = {}
  const columns = table.columns.filter(c => c.include)
  const orders = after(existing, columns.length)
  columns.forEach((column, i) => {
    const keys = spread(column.options.length)
    const p: Property = {
      id: newId(), order: orders[i]!, name: column.name.trim(), type: column.type, people: {},
      options: column.options.map((name, j) => ({ id: newId(), name, order: keys[j]!, color: colorAt(j) })),
    }
    fields.set(column.key, p)
    properties[p.id] = propertyData(p)
  })
  const included = table.views.filter(v => v.include)
  const viewOrders = after(current?.views ?? [],included.length)
  const views: JsonObject = {}
  for (const [i,v] of included.entries()) {
    views[newId()] = viewData({ name:v.name.trim(), type:v.type, groupBy:v.groupBy ? fields.get(v.groupBy)!.id : null,
      columns:[...fields.values()].map(p => ({ propertyId:p.id, visible:true })) }, viewOrders[i]!)
  }
  if (current && (columns.length || included.length)) {
    const patch = [
      ...Object.entries(properties).map(([key,value]) => ({ path: ['properties', key], value })),
      ...Object.entries(views).map(([key,value]) => ({ path: ['views', key], value })),
    ]
    ops.push({ kind: 'collection', collectionId: id, id, op: 'patch', patch })
  }
  const rows = table.rows.filter(r => r.include)
  const positions = after(items, rows.filter(r => !r.index).length)
  for (const row of rows) {
    const values: JsonObject = {}
    const patch: PatchOp[] = []
    for (const [k,v] of Object.entries(row.values)) {
      if (table.columns.some(c => !c.include && c.key === k)) continue
      const p = fields.get(k)!
      const value = storedValue(cell(p, v, context?.people), p)
      if (value !== undefined) values[p.id] = value
      patch.push({ path: ['values', p.id], value })
    }
    if (!row.index) ops.push(createItem(id, row.title.trim(), '', positions.shift()!, values))
    else {
      const original = context?.rows[row.index - 1]
      if (!original || original.collectionId !== id || !items.includes(original)) throw Error(strings.errors.stale)
      if (row.title) patch.push({ path: ['title'], value: row.title.trim() })
      ops.push({ kind: 'item', collectionId: id, id: original.id, op: 'patch', patch })
    }
  }
  return { properties, ops, views }
}

export function sourceBlock(text: string) {
  let length = 3
  for (const m of text.matchAll(/`{3,}/g)) length = Math.max(length, m[0].length + 1)
  const fence = '`'.repeat(length)
  return [fence + 'planner-transcript', text, fence].join('\n')
}

export function savedTranscripts(body: string) {
  const sources: string[] = []
  let fence = ''
  let text: string[] = []
  for (const line of body.split(/\r?\n/)) {
    if (!fence) {
      fence = /^(`{3,})planner-transcript\s*$/.exec(line)?.[1] ?? ''
    } else if (line.trimEnd() === fence) {
      sources.push(text.join('\n'))
      text = []
      fence = ''
    } else text.push(line)
  }
  return sources
}

function withBlocks(context: Context, mode: Destination['mode'], body: string) {
  const before = context.document?.body ?? ''
  const s = context.target.selection
  if (mode === 'replace' || mode === 'insert') {
    if (!s || (mode === 'replace' && !s.text) || before.slice(s.start,s.end) !== s.text) throw Error(strings.errors.stale)
    const at = mode === 'replace' ? s.start : s.end
    const left = before.slice(0, at)
    const right = before.slice(s.end)
    const standalone = mode === 'insert' || body.includes('\n') || /^(#{1,6} |[-*] |\d+\. |>|---$|\[.*\]\(planner:)/.test(body)
    if (!standalone) return left + body + right
    const prefix = !left || left.endsWith('\n\n') ? '' : left.endsWith('\n') ? '\n' : '\n\n'
    const suffix = !right || right.startsWith('\n\n') ? '' : right.startsWith('\n') ? '\n' : '\n\n'
    return left + prefix + body + suffix + right
  }
  return [before,body].filter(Boolean).join('\n\n')
}

/** Build only Planner writes, assigning every new ID locally. No agent-supplied paths or IDs. */
export function plan(store: PlannerStore, context: Context, draft: Draft, dest: Destination) {
  const { collection, document, target } = context
  const { mode, folderId } = dest
  const folder = mode === 'create' && folderId ? store.workspace.value.find(c => c.id === folderId && c.workspace && c.workspace.kind !== 'database') : undefined
  if (mode === 'create' && folderId && !folder) throw Error(strings.errors.stale)
  const ops: SourceOp[] = []
  if (draft.changes) {
    if (!collection || !store.workspace.value.includes(collection) || target.kind !== 'database') throw Error(strings.errors.stale)
    const id = collection.id
    if (context.people && JSON.stringify(assignees(store,collection)) !== JSON.stringify(context.people)) throw Error(strings.errors.stale)
    const result = database(draft.changes, id, store.items(id).items, context)
    ops.push(...result.ops)
    if (!ops.length) throw Error(strings.errors.noChange)
    return { ops, id, place: store.placeOf(id), viewId:Object.keys(result.views)[0] }
  }
  // On a page, taking a database out of the text is enough to leave it out.
  const placed = draft.body === undefined ? undefined : databasesOn(draft.body)
  const tables = draft.tables.flatMap((table, index) => table.include && (!placed || placed.has(index)) ? [{ table, index, id: newId() }] : [])
  const made = new Map(tables.map(({ table, index, id }) => [index, { id, name: table.name.trim() }]))
  const written = draft.body === undefined ? '' : withDatabases(draft.body, made)
  const page = mode === 'create' && (written || dest.source) ? newId() : null
  if (!page && !tables.length && mode === 'create') throw Error(strings.errors.noBlock)
  const positions = after(store.allCollections.value, tables.length + (page ? 1 : 0))
  const scope = (mode !== 'create' ? collection?.scope : folder?.scope) ?? (store.projectPath.value ? { kind: 'project', path: store.projectPath.value } : { kind: 'everywhere' })
  function add(id: string, name: string, kind: 'page' | 'database', properties: JsonObject = {}, views?: JsonObject) {
    if (!name.trim() || name.length > 256) throw Error(strings.errors.noTitle)
    const parentId = mode !== 'create' ? collection?.workspace?.parentId : folderId
    const workspace = { kind, ...(parentId ? { parentId } : {}) }
    const data = { ...templateData('empty'), name: name.trim(), icon: kind === 'page' ? 'file-text' : 'table-2',
      properties, ...(views && Object.keys(views).length ? { views } : {}), workspace, order: positions.shift()!, scope, createdAt: Date.now() }
    ops.push({ kind: 'collection', id, collectionId: id, op: 'create', data })
  }
  if (page) add(page,draft.title,'page')
  for (const { table, id } of tables) {
    const result = database(table,id,[])
    add(id,table.name,'database',result.properties,result.views)
    ops.push(...result.ops)
  }
  // Databases without a page of their own are listed where they are added or beside the source.
  const listed = placed ? written : withDatabases([...made.keys()].map(i => '[Database](planner:database/' + draftId(i) + ')').join('\n\n'), made)
  const body = [listed, dest.source ? sourceBlock(dest.source) : ''].filter(Boolean).join('\n\n')
  if (!body) throw Error(strings.errors.noBlock)
  if (page) ops.push(createItem(page, draft.title.trim(), body, spread(1)[0]!))
  if (mode !== 'create') {
    if (!collection || !store.workspace.value.some(c => c.id === collection.id) ||
        (target.kind !== 'page' && !target.itemId)) throw Error(strings.errors.stale)
    const id = collection.id
    const latest = target.itemId ? store.item(id,target.itemId) : store.items(id).items[0]
    if (latest?.id !== document?.id || latest?.body !== document?.body) throw Error(strings.errors.stale)
    const value = withBlocks(context,mode,body)
    if (document) ops.push({ kind: 'item', id: document.id, collectionId: id, op:'patch', patch:[{ path:['body'],value }] })
    else ops.push(createItem(id,'',value,spread(1)[0]!))
    return { ops, id, place: store.placeOf(id) }
  }
  return { ops, id: page ?? ops[0]!.id, place: folder ? store.placeOf(folder.id) : dest.place ?? 'local' }
}
