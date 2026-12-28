import type { EditorState } from '@tiptap/pm/state'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { NotesText } from './markdown.ts'

/** Find the Markdown span by diffing a copy with a temporary marker. Never guess which
 * occurrence the user meant when a paragraph or a word appears more than once. */
export function sourceSelection(state: EditorState, writer: NotesText<PmNode>, body: string) {
  const { from, to, empty } = state.selection
  let marker = 'PLANNERSELECTION'
  while (body.includes(marker)) marker += 'X'
  const copy = state.tr.insertText(marker, from, to).doc
  const changed = writer.write(copy.content.content)
  const offset = changed.indexOf(marker)
  if (offset < 0) return
  const before = changed.slice(0, offset)
  const after = changed.slice(offset + marker.length)
  if (body.startsWith(before) && body.endsWith(after) && before.length + after.length <= body.length) {
    const end = body.length - after.length
    if (!empty || before.length === end) return { start: before.length, end, text: body.slice(before.length, end) }
  }
  if (empty) {
    // At an empty line the Markdown writer omits the entire paragraph.
    const left = before.trimEnd()
    const right = after.trimStart()
    if (!body.startsWith(left) || !body.endsWith(right)) return
    const end = body.length - right.length
    if (left.length <= end && !body.slice(left.length, end).trim()) return { start: end, end, text: '' }
    return
  }
  const text = state.doc.textBetween(from, to, '\n\n')
  const start = body.indexOf(text)
  if (!text || start < 0 || body.indexOf(text, start + 1) !== -1) return
  return { start, end: start + text.length, text }
}
