/**
 * A drafted document: what a model wrote, as the blocks a page is made of. It is read into the notes' own document and
 * written anew, so it opens as rich text whatever habits the model has, and nothing in it is markup or a reference.
 */
import { openable } from '../item/notes/links.ts'
import { fitsRichText, parse, writeBlocks, type NodeJson } from '../item/notes/markdown.ts'
import { strings } from './strings.ts'

/** A database of the draft has no id yet: where it goes, the page names its place in the list. */
export const draftId = (index: number) => 'draft-' + index
export const draftIndex = (id: string) => Number(/^draft-(\d+)$/.exec(id)?.[1] ?? -1)
const indexOf = (n: NodeJson) => n.type === 'plannerDatabase' ? draftIndex(String(n.attrs?.id)) : -1
const databaseNode = (id: string, label: string): NodeJson => ({ type: 'plannerDatabase', attrs: { id, viewId: null, label } })

/** A callout's title where the model gave none. */
const calloutTitle = (kind: string) => {
  const key = kind.toLowerCase()
  return Object.hasOwn(strings.callouts, key) ? strings.callouts[key as keyof typeof strings.callouts] : kind[0]!.toUpperCase() + key.slice(1)
}
const isList = (n?: NodeJson) => n?.type === 'bulletList' || n?.type === 'orderedList'
const isTask = (n?: NodeJson) => typeof n?.attrs?.checked === 'boolean'
const textOf = (n: NodeJson): string => n.text ?? (n.content ?? []).map(textOf).join('')
const isEmpty = (n: NodeJson) => (n.type === 'paragraph' || n.type === 'heading') && !textOf(n).trim()

/** Callouts and toggles hold plain text: marks in it would show as asterisks. */
const plainLines = (text: string) => text.split('\n').map((line) => {
  const [lead] = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)?/.exec(line)!
  return lead + parse(line.slice(lead.length)).doc.content!.map(textOf).join(' ')
}).join('\n').trim()

function fenced(kind: string, title: string, text: string): NodeJson {
  const plain = plainLines(text)
  const name = plainLines(title).replace(/[`\r\n]/g, ' ').trim()
  return { type: 'codeBlock', attrs: { language: 'planner-' + kind + (name ? ' ' + name : '') }, content: plain ? [{ type: 'text', text: plain }] : [] }
}

function inline(n: NodeJson, heading: boolean): NodeJson {
  if (n.type === 'image') throw Error(strings.errors.markdown)
  if (n.type !== 'text') return n
  const marks = (n.marks ?? []).filter((m) => {
    if (heading && m.type === 'bold') return false
    if (m.type !== 'link') return true
    const href = String(m.attrs?.href)
    if (/^\s*planner:/i.test(href)) throw Error(strings.errors.markdown)
    return openable(href) !== null
  })
  const text = marks.some(m => m.type === 'code') ? n.text!
    : n.text!.replace(/\s*<br\s*\/?>\s*/gi, ' ').replace(/<\/?(?:b|i|u|s|em|strong|kbd|sub|sup|mark|small|span|ins|del)(?:\s[^>]*)?>/gi, '')
  return { ...n, text, marks }
}

function block(n: NodeJson, source = ''): NodeJson {
  const content = n.content ?? []
  switch (n.type) {
    case 'paragraph':
    case 'heading': {
      const own = { ...n, content: content.map(c => inline(c, n.type === 'heading')).filter(c => c.type !== 'text' || c.text) }
      // An element of its own. Within a sentence a tag is only text.
      if (content[0]?.type === 'text' && !content[0].marks?.length && /^\s*<[a-z!/]/i.test(textOf(own))) throw Error(strings.errors.markdown)
      return own
    }
    case 'codeBlock': {
      // A transcript is only ever the person's own.
      const [, kind, title = ''] = /^(?:planner-)?(callout|toggle|transcript)\b[ \t:]*(.*)$/i.exec(String(n.attrs?.language ?? '')) ?? []
      if (!kind) return n
      return fenced(kind.toLowerCase() === 'callout' ? 'callout' : 'toggle', title, textOf(n))
    }
    case 'blockquote': {
      // GitHub's way to write a callout.
      const [first = '', ...rest] = source.split('\n').map(l => l.replace(/^ {0,3}> ?/, ''))
      const [, kind, title] = /^\[!(\w+)\][ \t]*(.*)$/.exec(first) ?? []
      if (kind) return fenced('callout', title || calloutTitle(kind), rest.join('\n'))
      return { ...n, content: content.map(c => block(c)) }
    }
    case 'bulletList':
    case 'orderedList': {
      const items = content.map(item => ({ ...item, content: (item.content ?? []).map(c => block(c)) }))
      return { ...n, attrs: { ...n.attrs, loose: false }, content: items }
    }
    case 'plannerDatabase': throw Error(strings.errors.markdown)
    default: return n.content ? { ...n, content: content.map(c => block(c)) } : n
  }
}

/** Models like to give every item as a block of its own: it is one list. */
function continues(prev: NodeJson | undefined, next: NodeJson): prev is NodeJson {
  if (!prev || !isList(prev) || prev.type !== next.type || isTask(prev.content!.at(-1)) !== isTask(next.content![0])) return false
  if (next.type === 'bulletList') return true
  const start = Number(next.attrs?.start ?? 1)
  return start === Number(prev.attrs?.start ?? 1) + prev.content!.length || (start === 1 && next.content!.length === 1)
}

/** `blocks`: Markdown, or where one of the draft's databases goes. `databases`: their names. */
export function documentOf(blocks: readonly (string | { database: string })[], databases: readonly string[]): string {
  const out: NodeJson[] = []
  const waiting = new Set(databases.keys())
  const place = (index: number) => {
    if (waiting.delete(index)) out.push(databaseNode(draftId(index), databases[index]!))
  }
  for (const b of blocks) {
    if (typeof b !== 'string') {
      place(databases.indexOf(b.database))
      continue
    }
    const { doc, sources } = parse(b)
    doc.content!.forEach((raw, i) => {
      const n = block(raw, sources[i]?.text)
      if (isEmpty(n)) return
      const prev = out.at(-1)
      if (continues(prev, n)) out[out.length - 1] = { ...prev, content: [...prev.content!, ...n.content!] }
      else out.push(n)
    })
  }
  for (const index of [...waiting]) place(index)
  // The title stands above the page already.
  const isTitle = (n?: NodeJson) => n?.type === 'heading' && n.attrs?.level === 1
  if (out.length > 1 && isTitle(out[0]) && !out.slice(1).some(isTitle)) out.shift()
  while (out[0]?.type === 'horizontalRule') out.shift()
  while (out.at(-1)?.type === 'horizontalRule') out.pop()
  const body = writeBlocks(out)
  if (!body || !fitsRichText(body)) throw Error(strings.errors.notAPage)
  return body
}

/** The draft's databases that are (still) on the page. */
export const databasesOn = (body: string) => new Set(parse(body).doc.content!.map(indexOf).filter(i => i >= 0))

/** The page as it is kept: its databases by the ids they were given, without those that were not made. */
export function withDatabases(body: string, made: ReadonlyMap<number, { id: string; name: string }>): string {
  const { doc, sources } = parse(body)
  const blocks = doc.content!.flatMap((node, i) => {
    const index = indexOf(node)
    if (index < 0) return [{ node, source: sources[i] ?? null }]
    const database = made.get(index)
    return database ? [{ node: databaseNode(database.id, database.name), source: null }] : []
  })
  return writeBlocks(blocks.map(b => b.node), i => blocks[i]?.source ?? null)
}
