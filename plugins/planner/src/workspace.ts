import type { Collection } from './model.ts'
import { isObject, isSafeKey } from './patch.ts'
import { strings } from './strings.ts'

/** Added to existing collections so local and server stores can both open older data unchanged.
 * A page owns one ordinary item for its Markdown and chat links. Folders don't load items. */
export interface WorkspaceInfo {
  readonly kind: 'page' | 'database' | 'folder'
  readonly parentId?: string
  readonly cover?: string
  readonly trashed?: boolean
}

export function workspaceInfo(value: unknown): WorkspaceInfo | undefined {
  if (!isObject(value)) return
  const { kind, parentId, cover, trashed } = value
  if (kind !== 'page' && kind !== 'database' && kind !== 'folder') return
  return {
    kind,
    ...(typeof parentId === 'string' && isSafeKey(parentId) ? { parentId } : {}),
    ...(typeof cover === 'string' && (['sunset', 'dusk'].includes(cover) || isImage(cover)) ? { cover } : {}),
    ...(trashed === true ? { trashed: true } : {}),
  }
}

export const isImage = (src: string) => src.length <= 800_000 && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(src)
export const kindOfNode = (node: Collection) => node.workspace?.kind ?? 'database'
export const canContain = (node: Collection) => kindOfNode(node) !== 'database'
export const nodeName = (node: Collection) => node.name.trim() || strings.untitled

/** Keep unreachable parents (another scope, corrupt snapshots, concurrent moves) from hiding work. */
export function treeOf(nodes: readonly Collection[]) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const parent = new Map<string, string>()
  for (const node of nodes) {
    const id = node.workspace?.parentId
    const to = id && byId.get(id)
    if (to && canContain(to) && to.id !== node.id) parent.set(node.id, to.id)
  }
  const done = new Set<string>()
  const hidden = new Set<string>()
  for (const node of nodes) {
    const trail = new Set<string>()
    let next: string | undefined = node.id
    while (next && !done.has(next)) {
      if (trail.has(next)) {
        parent.delete(next)
        break
      }
      trail.add(next)
      next = parent.get(next)
    }
    for (const id of [...trail].reverse()) {
      if (byId.get(id)?.workspace?.trashed || hidden.has(parent.get(id) ?? '')) hidden.add(id)
      done.add(id)
    }
  }
  const children = new Map<string, Collection[]>()
  for (const node of nodes) {
    const key = parent.get(node.id) ?? ''
    if (!children.has(key)) children.set(key, [])
    children.get(key)!.push(node)
  }
  function path(id: string) {
    const chain: Collection[] = []
    let here = byId.get(id)
    while (here) {
      chain.push(here)
      here = byId.get(parent.get(here.id) ?? '')
    }
    return chain.reverse()
  }
  function rows(folded: ReadonlySet<string>) {
    const result: { node: Collection; depth: number; last: boolean; branches: number[] }[] = []
    function add(id: string, depth: number, branches: number[]) {
      const entries = children.get(id) ?? []
      return entries.map((node, i) => ({ node, depth, branches, last: i === entries.length - 1 })).reverse()
    }
    const queue = add('', 0, [])
    while (queue.length) {
      const row = queue.pop()!
      result.push(row)
      if (!folded.has(row.node.id)) {
        const { branches, last, depth } = row
        for (const kid of add(row.node.id, depth + 1, last || !depth ? branches : [...branches, depth])) queue.push(kid)
      }
    }
    return result
  }
  return { parent, children, byId, hidden, path, rows }
}

export interface Reference {
  kind: 'database' | 'page'
  id: string
  detail?: string
}

export function reference(href: string): Reference | null {
  const match = /^planner:(database|page)\/([a-z0-9_-]{1,128})(?:\/([a-z0-9_-]{1,128}))?$/i.exec(href)
  if (!match || !isSafeKey(match[2]!) || (match[3] && !isSafeKey(match[3]))) return null
  return { kind: match[1]!.toLowerCase() as Reference['kind'], id: match[2]!, detail: match[3] }
}

export const hrefFor = (node: Collection, embed = false, detail?: string) =>
  `planner:${embed ? 'database' : 'page'}/${node.id}${detail ? '/' + detail : ''}`

export function pageLink(node: Collection, detail?: string) {
  return `[${nodeName(node).replace(/[\\[\]]/g, '\\$&')}](${hrefFor(node, false, detail)})`
}
