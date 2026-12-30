import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { onBeforeUnmount, shallowRef, type ShallowRef } from 'vue'
import type { Planner } from '../../context.ts'
import type { PluginMenuRow } from '../../host.ts'
import { BLOCKS, setBlock } from './blocks.ts'
import { strings } from '../strings.ts'

/** One keyboard-accessible grip for the top-level block being pointed at or edited. */
export function useBlockHandle(editor: ShallowRef<Editor | null>, planner: Planner, linked: () => ((text: string) => void) | undefined) {
  const handle = shallowRef<{ pos: number; top: number }>()
  const line = shallowRef<number>()
  let cancel: (() => void) | null = null
  onBeforeUnmount(() => cancel?.())

  function locate(target: EventTarget | null) {
    const e = editor.value
    if (!e?.isEditable || cancel) return
    const host = e.view.dom
    let element = target instanceof Element ? target : null
    while (element && element.parentElement !== host) element = element.parentElement
    if (!(element instanceof HTMLElement)) return
    const index = Array.prototype.indexOf.call(host.children, element)
    const block = e.state.doc.maybeChild(index)
    if (!block) return
    const pos = e.state.doc.content.content.slice(0, index).reduce((sum, n) => sum + n.nodeSize, 0)
    handle.value = { pos, top: element.getBoundingClientRect().top - host.parentElement!.getBoundingClientRect().top }
  }
  function focusBlock() {
    const e = editor.value
    if (e?.isEditable && e.view.hasFocus() && !cancel && e.state.selection.$from.depth) locate(e.view.nodeDOM(e.state.selection.$from.before(1)))
  }
  function move(pos: number, to: number) {
    const e = editor.value
    if (!e?.isEditable) return
    const block = e.state.doc.nodeAt(pos)
    if (!block || (pos <= to && to <= pos + block.nodeSize)) return
    const tr = e.state.tr.delete(pos, pos + block.nodeSize)
    const start = tr.mapping.map(to)
    tr.insert(start, block)
    e.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1))).scrollIntoView())
    e.view.focus()
    handle.value = undefined
  }

  function menu(anchor: HTMLElement) {
    const e = editor.value
    if (!e?.isEditable || !handle.value) return
    const pos = handle.value.pos
    const doc = e.state.doc
    const block = doc.nodeAt(pos)
    if (!block) return
    const end = pos + block.nodeSize
    const before = doc.resolve(pos).nodeBefore
    const after = doc.resolve(end).nodeAfter
    function transform(id: 'copy' | 'delete' | 'add') {
      if (!e || e.isDestroyed || e.state.doc !== doc || !e.isEditable || !block) return
      const tr = e.state.tr
      if (id === 'delete') tr.delete(pos, end)
      else tr.insert(end, id === 'add' ? e.schema.nodes.paragraph!.create() : block)
      const focus = Math.min(tr.doc.content.size, (id === 'delete' ? pos : end) + 1)
      e.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(focus))).scrollIntoView())
      e.view.focus()
      handle.value = undefined
    }
    const rows: PluginMenuRow[] = [
      { label: strings.block.addBelow, icon: 'plus', onSelect: () => transform('add') },
      { label: strings.block.duplicate, icon: 'copy-plus', onSelect: () => transform('copy') },
      { label: strings.block.moveUp, icon: 'arrow-up', disabled: !before, onSelect: () => { if (before && e.state.doc === doc) move(pos, pos - before.nodeSize) } },
      { label: strings.block.moveDown, icon: 'arrow-down', disabled: !after, onSelect: () => { if (after && e.state.doc === doc) move(pos, end + after.nodeSize) } },
    ]
    if (block.isTextblock) {
      rows.push({ label: strings.block.turnInto, icon: 'arrow-left-right', onSelect: () => {
        void planner.mango.ui.contextMenu(anchor, BLOCKS.filter(k => ['text','h1','h2','h3','bullets','numbers','todos','quote','code','toggle','callout'].includes(k.id)).map(kind => ({
          label: strings.blocks[kind.id], icon: kind.icon, onSelect: () => {
            if (e.isDestroyed || e.state.doc !== doc) return
            e.commands.setTextSelection(pos + 1)
            setBlock(e, kind.id)
          },
        })))
      } })
    }
    if (block.type.name === 'codeBlock') rows.push({
      label: strings.block.rename, icon: 'pencil', onSelect: async () => {
        const lang = String(block.attrs.language ?? '')
        const kind = /^planner-(?:toggle|transcript|callout)\b/.exec(lang)?.[0]
        const name = await planner.mango.ui.prompt({ title: kind ? strings.block.title : strings.block.language, value: lang.slice(kind?.length ?? 0).trim() })
        if (name !== null && !e.isDestroyed && e.state.doc === doc) {
          e.view.dispatch(e.state.tr.setNodeAttribute(pos, 'language', [kind, name.replace(/[\r\n]/g,' ')].filter(Boolean).join(' ') || null))
        }
      },
    })
    const task = linked()
    if (task && block.textContent.trim()) rows.push({ label: strings.block.createTask, icon: 'list-plus', onSelect: () => task(block.textContent) })
    rows.push({ label: strings.block.delete, icon: 'trash-2', danger: true, divider: true, onSelect: () => transform('delete') })
    void planner.mango.ui.contextMenu(anchor, rows)
  }

  function start(event: PointerEvent) {
    const e = editor.value
    const at = handle.value?.pos
    if (!e?.isEditable || event.button !== 0 || at === undefined) return
    cancel?.()
    const original = e.state.doc
    let to: number | undefined
    const track = (ev: PointerEvent) => {
      if (!e || e.isDestroyed || Math.abs(ev.clientY - event.clientY) < 4) return
      const dom = e.view.dom
      const y = dom.parentElement!.getBoundingClientRect().top
      to = original.content.size
      line.value = dom.lastElementChild!.getBoundingClientRect().bottom - y
      original.forEach((_, offset) => {
        if (to !== original.content.size) return
        const rect = (e.view.nodeDOM(offset) as HTMLElement | null)?.getBoundingClientRect()
        if (rect && ev.clientY < (rect.top + rect.bottom) / 2) {
          line.value = rect.top - y
          to = offset
        }
      })
    }
    const finish = () => {
      cancel?.()
      if (to === undefined || !e || e.isDestroyed || e.state.doc !== original) return
      const suppress = (ev: Event) => { ev.preventDefault(); ev.stopPropagation() }
      window.addEventListener('click', suppress, true)
      setTimeout(() => window.removeEventListener('click', suppress, true))
      move(at, to)
    }
    const escape = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cancel?.() }
    const stop = () => cancel?.()
    window.addEventListener('pointermove', track)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', escape, true)
    cancel = () => {
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      window.removeEventListener('keydown', escape, true)
      line.value = undefined
      cancel = null
    }
  }
  return { handle, line, locate, focusBlock, menu, start }
}
