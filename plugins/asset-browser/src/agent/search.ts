/** `list_collections` and `search_assets`. */

import type { Entry } from '../model.ts'
import { count, collectionLine, entryLine, KINDS, plain } from './facts.ts'
import type { Library } from './library.ts'

export const LIMIT = 30
export const MOST = 100

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const messageOf = (e: unknown) => plain(e instanceof Error ? e.message : String(e))

export async function listCollections(library: Library, signal?: AbortSignal): Promise<string> {
  const { all, problems } = await library.collections(signal)
  const lines = await Promise.all(all.map(async (c) => {
    // A folder of this computer is counted by reading it.
    if (c.files === null && !c.missing) {
      try {
        const { files, bytes } = (await library.contents(c)).tally(null)
        return collectionLine(library.handleOf(c), { ...c, files, bytes })
      } catch { /* its line says that nobody counted */ }
    }
    return collectionLine(library.handleOf(c), c)
  }))
  return [...(lines.length ? lines : ['There are no collections.']), ...problems].join('\n')
}

export async function searchAssets(library: Library, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  const query = text(args.query)
  const kindWord = text(args.kind).toLowerCase()
  const kind = kindWord ? KINDS[kindWord] : undefined
  if (kindWord && !kind) throw new Error(`"${plain(kindWord, 60)}" is no kind. There are: ${Object.keys(KINDS).join(', ')}.`)
  const limit = Math.min(MOST, Math.max(1, Math.floor(Number(args.limit)) || LIMIT))
  const { all, problems } = await library.collections(signal)
  const wanted = text(args.collection)
  const where = wanted ? library.named(all, wanted) : all
  if (wanted && !where.length) {
    throw new Error([`There is no collection "${plain(wanted, 200)}". There are: ${all.map(c => `${library.handleOf(c)} "${plain(c.name, 80)}"`).join(', ') || 'none'}.`, ...problems].join(' '))
  }

  const folder = text(args.folder)
  const kinds = kind ? [kind] : []
  const notes = [...problems]
  let folderThere = !folder
  let found = 0
  const groups = await Promise.all(where.map(async (c) => {
    if (c.missing) return void notes.push(`"${plain(c.name)}": its folder is not there now.`)
    try {
      const contents = await library.contents(c)
      const at = library.folder(contents, folder)
      if (at === undefined) return
      folderThere = true
      if (contents.more) notes.push(`"${plain(c.name)}" has more files than Mango reads: some are not searched.`)
      // Without words and kind it is looked through folder by folder, as a person does.
      const hits: Entry[] = query || kind ? contents.search(query, { kinds, folder: at?.id ?? null }) : contents.children(at?.id ?? null)
      found += hits.length
      return { c, contents, hits }
    } catch (e) {
      notes.push(`"${plain(c.name)}" cannot be read now: ${messageOf(e)}`)
    }
  }))
  if (!folderThere) throw new Error([`There is no folder "${plain(folder, 200)}" there.`, ...notes].join(' '))

  const lines: string[] = []
  let room = limit
  const full = groups.filter(g => !!g?.hits.length) as { c: (typeof all)[number]; contents: Awaited<ReturnType<Library['contents']>>; hits: Entry[] }[]
  full.forEach(({ c, contents, hits }, i) => {
    // Every collection gets its share, so that a large one does not hide the others.
    const mine = hits.slice(0, Math.max(1, Math.ceil(room / (full.length - i))))
    if (room <= 0) return
    room -= mine.length
    lines.push(`In "${plain(c.name)}"${hits.length > mine.length ? ` (${mine.length} of ${hits.length.toLocaleString('en')})` : ''}:`)
    for (const e of mine) lines.push(entryLine(library.refOf(c, contents, e), e, e.kind === 'folder' ? contents.tally(e.id).files : undefined))
  })
  const shown = limit - Math.max(0, room)
  if (!found) lines.push(query || kind ? 'Nothing was found. Fewer or other words may find more: all of them have to be in the path or name.' : 'There is nothing in it.')
  else if (found > shown) lines.push(`${count(found - shown, 'more is', 'more are')} not shown: use more words, a kind, a folder${limit < MOST ? ', or a higher limit' : ''}.`)
  return [...lines, ...notes].join('\n')
}
