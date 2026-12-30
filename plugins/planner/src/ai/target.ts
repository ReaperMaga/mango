import { isPersonId, isPersonName, isReadonly, valueOf, valueText, type Collection, type Item } from '../model.ts'
import { kindOfNode } from '../workspace.ts'
import type { PlannerStore } from '../store.ts'
import { strings } from './strings.ts'

export interface AskTarget {
  kind: 'new' | 'folder' | 'page' | 'database' | 'capture'
  collectionId?: string
  folderId?: string
  itemId?: string
  rowIds?: readonly string[]
  selection?: { start: number; end: number; text: string }
  prompt?: string
}

export interface Context {
  target: AskTarget
  project?: string | null
  collection?: Collection
  document?: Item
  rows: readonly Item[]
  people?: Assignees
  /** Only this portion is sent. Excludes local metadata and attachment bytes. */
  data: object
}

export type Assignees = Record<string, { id: string; name: string }[]>

/** Only the local property's own people, or uniquely named active members of this server. */
export function assignees(store: PlannerStore, c: Collection): Assignees {
  const local = store.placeOf(c.id) === 'local'
  const active = store.people(c.id)?.all.filter(p => p.active).map(({ id, name }) => ({ id, name })) ?? []
  return Object.fromEntries(c.properties.filter(p => p.type === 'person').map(p => {
    const people = local ? Object.entries(p.people).map(([id,name]) => ({ id,name })) : active
    const names = new Map<string,number>()
    for (const person of people) names.set(person.name,(names.get(person.name) ?? 0) + 1)
    return [p.id, people.filter(({ id,name }) => isPersonId(id) && isPersonName(name) && names.get(name) === 1)]
  }))
}

/** Remove embedded bytes and local links from every input, including chat and attachment copies. */
export function plainSource(text: string) {
  return text.replace(/\b(?:data|attachment|file|planner):[^\s]+/gi, '[attachment]')
}

/** Check the exact snapshot the person reviewed, including row order for index-addressed updates. */
export async function verifyContext(store: PlannerStore, source: Context) {
  const latest = await contextFor(store, source.target, !!source.people)
  if (JSON.stringify(latest.people) !== JSON.stringify(source.people) || latest.project !== source.project || latest.document?.id !== source.document?.id ||
      latest.document?.body !== source.document?.body || JSON.stringify(latest.data) !== JSON.stringify(source.data) ||
      latest.rows.some((row, i) => row.id !== source.rows[i]?.id)) throw Error(strings.errors.stale)
}

export async function contextFor(store: PlannerStore, input: AskTarget, includePeople = false): Promise<Context> {
  const target = { ...input, rowIds: input.rowIds?.slice(), selection: input.selection ? { ...input.selection } : undefined }
  const project = store.projectPath.value
  const { kind, collectionId, itemId, selection, rowIds } = target
  if (kind === 'new' || kind === 'capture') return { target, project, rows: [], data: {} }
  const id = collectionId ?? target.folderId
  if (!id) throw Error(strings.errors.stale)
  if (kind !== 'folder' && !await store.loadItems(id)) throw Error(strings.errors.notLoaded)
  const c = store.workspace.value.find(c => c.id === id)
  if (!c || project !== store.projectPath.value || kindOfNode(c) !== (itemId ? 'database' : kind)) throw Error(strings.errors.stale)
  const base = { target, project, collection: c, rows: [] }
  if (kind === 'folder') {
    const titles = store.workspace.value.filter(n => n.workspace?.parentId === id).map(n => n.name)
    return { ...base, data: { folder: c.name, titles } }
  }
  const items = store.items(id).items
  if (kind === 'page' || itemId) {
    const document = itemId ? store.item(id, itemId) ?? undefined : items[0]
    const body = document?.body ?? ''
    if ((itemId && !document) || (selection && (
      selection.start < 0 || selection.end < selection.start || selection.end > body.length ||
      body.slice(selection.start, selection.end) !== selection.text
    ))) throw Error(strings.errors.stale)
    const title = itemId ? document!.title : c.name
    if (selection?.text && /\b(?:data|attachment|file|planner):[^\s]*$/i.test(body.slice(0, selection.start))) throw Error(strings.errors.inAttachment)
    return { ...base, document, data: selection?.text ? { title, selection: plainSource(selection.text) } : { title, body: plainSource(body) } }
  }
  const ids = rowIds?.length ? new Set(rowIds) : null
  const rows = ids ? items.filter(i => ids.has(i.id)) : items
  if (ids && rows.length !== ids.size) throw Error(strings.errors.stale)
  if (rows.length > 200) throw Error(strings.errors.tooManyRows)
  const fields = c.properties.filter(p => !isReadonly(p) && p.type !== 'files' && p.type !== 'relation')
  const people = includePeople ? assignees(store,c) : undefined
  const data = {
    views: c.views.map(v => ({name:v.name,type:v.type})),
    database: c.name,
    columns: fields.map(p => ({ name: p.name, type: p.type, options: p.type === 'person' ? people?.[p.id]?.map(person => person.name) ?? [] : p.options.map(o => o.name) })),
    rows: rows.map((row, i) => ({
      index: i + 1, title: row.title,
      values: Object.fromEntries(fields.flatMap(p => {
        const value = valueOf(row, p)
        // As a reply gives it back, and the same in every language.
        if (typeof value === 'boolean') return [[p.name, String(value)]]
        if (p.type !== 'person') return [[p.name, valueText(value, p, store.people(id))]]
        const ids = row.values[p.id]
        const names = Array.isArray(ids) ? people?.[p.id]?.filter(person => ids.includes(person.id)).map(person => person.name) : []
        return names?.length ? [[p.name,names.join(', ')]] : []
      })),
    })),
  }
  return { ...base, rows, data, people }
}
