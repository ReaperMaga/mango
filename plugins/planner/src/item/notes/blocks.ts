/** The kinds of block the slash menu offers. */
import type { Editor } from '@tiptap/core'
import { en, strings } from '../strings.ts'
import { setBoxes, toDoActive } from './extensions.ts'

export type BlockId = 'text' | 'h1' | 'h2' | 'h3' | 'bullets' | 'numbers' | 'todos' | 'quote' | 'code' | 'divider' | 'table' | 'toggle' | 'callout' | 'database' | 'reference' | 'transcript' | 'attachment' | 'ai' | 'dictate' | 'project'
/** `hint`: what can be typed instead. */
export interface BlockKind { id: BlockId; icon: string; hint: string; label?: string; href?: string }

export const BLOCKS: readonly BlockKind[] = [
  { id: 'text', icon: 'type', hint: '' },
  { id: 'ai', icon: 'sparkles', hint: '' },
  { id: 'h1', icon: 'heading-1', hint: '#' },
  { id: 'h2', icon: 'heading-2', hint: '##' },
  { id: 'h3', icon: 'heading-3', hint: '###' },
  { id: 'bullets', icon: 'list', hint: '-' },
  { id: 'numbers', icon: 'list-ordered', hint: '1.' },
  { id: 'todos', icon: 'list-checks', hint: '[ ]' },
  { id: 'quote', icon: 'text-quote', hint: '>' },
  { id: 'toggle', icon: 'chevron-right', hint: '' },
  { id: 'callout', icon: 'lightbulb', hint: '' },
  { id: 'code', icon: 'code', hint: '```' },
  { id: 'divider', icon: 'minus', hint: '---' },
  { id: 'table', icon: 'table', hint: '' },
  { id: 'database', icon: 'table-2', hint: '' },
  { id: 'reference', icon: 'link', hint: '@' },
  { id: 'attachment', icon: 'paperclip', hint: '' },
  { id: 'project', icon: 'file-code-2', hint: '' },
  { id: 'transcript', icon: 'audio-lines', hint: '' },
  { id: 'dictate', icon: 'mic', hint: '' },
]

export function findBlocks(query: string): BlockKind[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...BLOCKS]
  const name = (b: BlockKind) => strings.blocks[b.id].toLowerCase()
  // What it is called in English is known in every language.
  const words = (b: BlockKind) => [en.blockWords[b.id], en.blocks[b.id], strings.blockWords[b.id]].join(' ').toLowerCase().split(' ')
  // By its name first: "ta" is the table, then the to-do list that is also found as "task".
  const ways: Array<(b: BlockKind) => boolean> = [
    b => [name(b), ...name(b).split(' ')].some(w => w.startsWith(q)),
    b => words(b).some(w => w.startsWith(q)),
    b => name(b).includes(q),
  ]
  return [...new Set(ways.flatMap(way => BLOCKS.filter(way)))]
}

/** Turns the block at the caret into another kind, or adds one there. */
export function setBlock(editor: Editor, id: BlockId): boolean {
  const chain = editor.chain().focus()
  const list = listAt(editor)
  switch (id) {
    case 'text': return chain.clearNodes().run()
    case 'h1':
    case 'h2':
    case 'h3': return chain.clearNodes().setHeading({ level: Number(id[1]) as 1 | 2 | 3 }).run()
    case 'bullets':
    case 'numbers': {
      if (toDoActive(editor)) setBoxes(editor, null)
      const name = id === 'bullets' ? 'bulletList' : 'orderedList'
      return list === name || editor.chain().focus().toggleList(name, 'listItem').run()
    }
    case 'todos': return (list !== null || chain.toggleBulletList().run()) && setBoxes(editor, false)
    case 'quote': return (list ? chain.clearNodes() : chain).setBlockquote().run()
    case 'code': return chain.clearNodes().setCodeBlock().run()
    case 'toggle':
    case 'callout':
    case 'transcript': return chain.clearNodes().setCodeBlock({ language: 'planner-' + id }).run()
    case 'database':
    case 'reference':
    case 'attachment':
    case 'project':
    case 'dictate':
    case 'ai': return false
    case 'divider': return chain.clearNodes().setHorizontalRule().run()
    case 'table': return chain.clearNodes().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  }
}

/** The kind of list the caret is in. */
function listAt(editor: Editor): string | null {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d > 0; d--) if (/List$/.test($from.node(d).type.name)) return $from.node(d).type.name
  return null
}
