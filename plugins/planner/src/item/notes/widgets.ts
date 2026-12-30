import { Extension, Node } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { shallowRef, watchEffect } from 'vue'
import { strings } from '../strings.ts'

interface Mount {
  key: number
  id: string
  viewId?: string
  target: HTMLElement
  changeView(viewId: string): void
}

/** TipTap owns positioning and deletion. Vue renders the same Planner views here as in the main pane. */
export function databaseNodes() {
  const mounts = shallowRef<Mount[]>([])
  let next = 0
  const database = Node.create({
    name: 'plannerDatabase', group: 'block', atom: true, isolating: true,
    addAttributes: () => ({ id: { default: '' }, label: { default: '' }, viewId: { default: null } }),
    renderHTML: ({ node }) => ['div', { 'data-view': node.attrs.viewId }, node.attrs.label],
    addNodeView() {
      return ({ node, getPos, editor }) => {
        const target = document.createElement('div')
        target.contentEditable = 'false'
        target.className = 'pl-live-db'
        const mount: Mount = {
          id: node.attrs.id, key: ++next, viewId: node.attrs.viewId ?? undefined, target,
          changeView(viewId) {
            const pos = getPos()
            if (editor.isEditable && typeof pos === 'number' && editor.state.doc.nodeAt(pos)?.type === node.type)
              editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'viewId', viewId))
          },
        }
        mounts.value = [...mounts.value, mount]
        return {
          dom: target, stopEvent: () => true, ignoreMutation: () => true,
          destroy() { mounts.value = mounts.value.filter(v => v !== mount) },
        }
      }
    },
  })
  return { database, mounts }
}

/** Rich text and source mode share plain Markdown fences. Let ProseMirror edit the text inside. */
export function fencedBlock(node: PmNode) {
  const language = String(node.attrs.language ?? '')
  const [, kind, title] = /^planner-(toggle|transcript|callout)(?:\s+(.+))?$/.exec(language) ?? []
  let stop = () => {}
  const dom = document.createElement(kind === 'callout' ? 'aside' : kind ? 'details' : 'pre')
  const contentDOM = document.createElement(kind ? 'div' : 'code')
  if (kind) {
    dom.className = 'pl-fence is-' + kind
    const caption = document.createElement(kind === 'callout' ? 'strong' : 'summary')
    caption.contentEditable = 'false'
    stop = watchEffect(() => { caption.textContent = title || strings.fence[kind as keyof typeof strings.fence] })
    if (kind === 'toggle') dom.setAttribute('open', '')
    dom.append(caption)
  } else {
    dom.spellcheck = false
    if (language) dom.dataset.language = language
  }
  dom.append(contentDOM)
  return {
    dom, contentDOM,
    destroy: () => stop(),
    update(next: PmNode) { return next.type === node.type && next.attrs.language === node.attrs.language },
    stopEvent(event: Event) { return event.target instanceof Element && !!event.target.closest('summary') },
    ignoreMutation(m: { type: string; target: globalThis.Node }) { return m.type !== 'selection' && !contentDOM.contains(m.target) },
  }
}

// Lexical highlighting, leaving code as selectable text. No external grammars or HTML injection.
function codeMarks(doc: PmNode) {
  const marks: Decoration[] = []
  doc.descendants((node, at) => {
    if (node.type.name !== 'codeBlock') return !node.isTextblock
    if (String(node.attrs.language).startsWith('planner-')) return false
    const tokens = /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:async|await|new|import|from|const|let|var|function|fn|def|return|class|type|interface|export|default|if|else|then|case|match|try|catch|throw|for|in|while|of|break|continue|public|private|pub|struct|void|use|true|false|null|None|self|this|select|where|order|by|as|and|or)\b|\b\d+(?:\.\d+)?\b/gi
    for (const match of node.textContent.slice(0, 32000).matchAll(tokens)) {
      const first = match[0][0]!
      const kind = /[#/]/.test(first) ? 'comment' : /['"]/.test(first) ? 'string' : /\d/.test(first) ? 'number' : 'keyword'
      const start = at + 1 + match.index
      marks.push(Decoration.inline(start, start + match[0].length, { class: 'pl-code-' + kind }))
    }
    return false
  })
  return DecorationSet.create(doc, marks)
}

export const highlight = Extension.create({
  name: 'plannerCode',
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    state: {
      init: (_, state) => codeMarks(state.doc),
      apply: (tr, decorations) => tr.docChanged ? codeMarks(tr.doc) : decorations,
    },
    props: { decorations(state) { return this.getState(state) } },
  })],
})
