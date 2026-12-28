/** The pointer over the files: a press selects, a pull from a file moves it, one from the ground draws a band. */

import { onBeforeUnmount, shallowRef, type Ref } from 'vue'
import type { AssetHost } from '../host.ts'
import type { Entry } from '../model.ts'
import { isMod } from '../ui/keys.ts'
import type { Drags } from './drag.ts'
import type { Layout, Rect } from './layout.ts'
import type { Selection } from './selection.ts'

export interface GesturesOptions {
  host: AssetHost
  scroller: Readonly<Ref<HTMLElement | null>>
  layout: Readonly<Ref<Layout>>
  entries: Readonly<Ref<readonly Entry[]>>
  selection: Selection
  drags: Drags
  /** Files can be moved here. */
  moves(): boolean
  takes(ids: ReadonlySet<string>, folder: string): boolean
  move(ids: string[], folder: string): void
  /** The middle button. */
  own(entry: Entry): void
  /** Where people use it with a finger (the dashboard on a phone); without it a finger only selects. */
  touch?: {
    /** A tap on it opens it. Otherwise it selects. */
    opens(entry: Entry): boolean
    open(entry: Entry): void
    /** Several are being selected: a tap adds one or takes it out. */
    selecting(): boolean
    /** A long press: that begins with this one. */
    begin(entry: Entry): void
  }
}

const PULL = 5
/** So close to an edge it scrolls by itself. */
const NEAR = 36
/** A finger that stays this long, and no further than so from where it began, means more than a tap. */
const HOLD_MS = 450
const STILL = 10

export function useGestures(o: GesturesOptions) {
  const band = shallowRef<Rect | null>(null)
  /** A button is down: what depends on the selection waits, or it would move things under the pointer. */
  const pressed = shallowRef(false)
  let stop: (() => void) | null = null

  const indexOf = (e: Event) => {
    const at = (e.target as Element | null)?.closest<HTMLElement>('[data-i]')?.dataset.i
    return at === undefined ? -1 : Number(at)
  }

  function down(e: PointerEvent) {
    const el = o.scroller.value
    const target = e.target as Element
    // A name being typed, a button; the scrollbar.
    if (!el || target.closest('input, button') || (target === el && e.offsetX >= el.clientWidth)) return
    const index = indexOf(e)
    const entry = o.entries.value[index]
    if (e.button === 1 && entry?.kind === 'file') {
      // Or the wheel would begin to scroll by itself.
      e.preventDefault()
      window.addEventListener('pointerup', (up) => { if (up.button === 1 && indexOf(up) === index) o.own(entry) }, { once: true, capture: true })
    }
    if (e.button !== 0) return
    stop?.()
    const { selection } = o
    const add = isMod(o.host, e)
    // A finger scrolls: it only selects, once it is up.
    const finger = e.pointerType === 'touch'
    const touch = finger ? o.touch : undefined
    const before = selection.ids.value
    /** What a press on something selected would do to the others waits: they may be pulled along. */
    let later: (() => void) | null = null
    if (entry) {
      const pick = () => {
        if (touch?.selecting()) selection.toggle(entry.id)
        else if (touch?.opens(entry)) touch.open(entry)
        else if (e.shiftKey) selection.range(entry.id, add)
        else if (add) selection.toggle(entry.id)
        else selection.only(entry.id)
      }
      if (finger || (before.has(entry.id) && !e.shiftKey)) {
        later = pick
        if (!finger) selection.focus(entry.id)
      } else pick()
    } else if (!add && !e.shiftKey && !touch?.selecting()) later = () => selection.clear()
    const held = touch && entry && !touch.selecting() ? setTimeout(() => { later = null; touch.begin(entry) }, HOLD_MS) : undefined

    pressed.value = true
    const box = el.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, left: e.clientX - box.left, top: e.clientY - box.top + el.scrollTop }
    let at = { x: e.clientX, y: e.clientY }
    let pull: 'none' | 'band' | 'drag' = 'none'
    let drag: ReturnType<Drags['begin']> | null = null
    let hold: { dispose(): void } | null = null
    let moving: string[] = []
    let frame = 0
    const events = new AbortController()

    function draw() {
      if (!el) return
      if (pull === 'drag') return drag?.move(at.x, at.y)
      const x = Math.max(0, Math.min(at.x - box.left, el.clientWidth))
      const y = Math.max(0, Math.min(at.y - box.top, el.clientHeight)) + el.scrollTop
      const rect = { x: Math.min(x, start.left), y: Math.min(y, start.top), w: Math.abs(x - start.left), h: Math.abs(y - start.top) }
      band.value = rect
      const hit = o.layout.value.hits(rect).flatMap(i => o.entries.value[i]?.id ?? [])
      const next = new Set(add || e.shiftKey ? before : [])
      // With Ctrl it turns around what it touches.
      for (const id of hit) if (add && before.has(id)) next.delete(id)
        else next.add(id)
      const now = selection.ids.value
      if (next.size !== now.size || [...next].some(id => !now.has(id))) selection.set(next, hit.at(-1) ?? selection.active.value)
    }
    /** Near an edge it goes on by itself, faster the nearer. */
    function scroll() {
      if (!el) return
      const above = box.top + NEAR - at.y
      const below = at.y - (box.bottom - NEAR)
      const by = above > 0 ? -above : below > 0 ? below : 0
      if (by && (pull === 'band' || (at.x > box.left && at.x < box.right))) {
        const was = el.scrollTop
        el.scrollTop = was + Math.sign(by) * Math.min(24, Math.abs(by) / 2)
        if (el.scrollTop !== was) draw()
      }
      frame = requestAnimationFrame(scroll)
    }
    function begin() {
      if (finger) return
      if (entry) {
        if (!o.moves()) return
        if (!selection.ids.value.has(entry.id)) selection.only(entry.id)
        const ids = selection.ids.value
        moving = selection.entries.value.map(x => x.id)
        drag = o.drags.begin(moving.length, folder => o.takes(ids, folder))
        pull = 'drag'
      } else {
        hold = o.host.holdOverlay()
        pull = 'band'
      }
      later = null
      frame = requestAnimationFrame(scroll)
    }
    const end = stop = (drop = false) => {
      stop = null
      clearTimeout(held)
      events.abort()
      cancelAnimationFrame(frame)
      band.value = null
      hold?.dispose()
      const folder = drag?.end() ?? null
      pressed.value = false
      if (drop && folder !== null) o.move(moving, folder)
    }
    const on = { signal: events.signal, capture: true }
    window.addEventListener('pointermove', (m) => {
      at = { x: m.clientX, y: m.clientY }
      if (touch && Math.hypot(at.x - start.x, at.y - start.y) > STILL) {
        clearTimeout(held)
        later = null
      }
      if (pull === 'none' && Math.hypot(at.x - start.x, at.y - start.y) >= PULL) begin()
      if (pull !== 'none') draw()
    }, on)
    window.addEventListener('pointerup', (up) => {
      if (up.button !== 0) return
      later?.()
      end(true)
    }, on)
    window.addEventListener('pointercancel', () => end(), on)
    window.addEventListener('blur', () => end(), on)
    window.addEventListener('keydown', (k) => {
      if (k.key !== 'Escape' || pull === 'none') return
      k.preventDefault()
      k.stopImmediatePropagation()
      if (pull === 'band') selection.set(before)
      end()
    }, on)
  }

  onBeforeUnmount(() => stop?.())
  return { band, pressed, down, indexOf }
}
