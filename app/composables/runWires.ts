import type { Ref } from 'vue'

/**
 * The lines of the run's graph, drawn between what is on the page: every box carries `data-n`, and a line is given by the
 * two names. Nearly all are straight, because a step sits under what it needs. Shared by a run and by setting one up.
 */
export interface Wire { from: string; to: string; kind: 'done' | 'run' | 'plan'; on?: boolean }
export interface DrawnWire { d: string; kind: Wire['kind']; on: boolean }

interface Box { key: string; l: number; r: number; t: number; b: number; block: boolean }
const RANK = { plan: 0, done: 1, run: 2 }

/** Between boxes of a layer, and from the edge to the main line (the middle of a mark at 24). */
export const LAYER_GAP = 12
const MAIN = 32

/** Whether `n` boxes side by side would be narrower than `min` at this width: the layer becomes a list. */
export const isListed = (n: number, width: number, min = 200) => n > 1 && width > 0 && (width - LAYER_GAP * (n - 1)) / n < min

export function useRunWires(root: Ref<HTMLElement | null>, read: () => readonly Wire[]) {
  const width = ref(0)
  const drawn = shallowRef<DrawnWire[]>([])

  function measure() {
    const g = root.value
    if (!g?.offsetWidth) return
    // A header that sticks to the top is measured where it belongs.
    g.classList.add('is-measured')
    const o = g.getBoundingClientRect()
    const z = o.width / g.offsetWidth || 1
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect()
      return { l: (r.left - o.left) / z, r: (r.right - o.left) / z, t: (r.top - o.top) / z, b: (r.bottom - o.top) / z }
    }
    const named = new Map([...g.querySelectorAll<HTMLElement>('[data-n]')].map(e => [e.dataset.n!, e]))
    const lists = [...g.querySelectorAll<HTMLElement>('.lay.is-list')]
    const blocks = lists.map(rect)
    const box = (name: string): Box | null => {
      const e = named.get(name)
      if (!e) return null
      const list = e.closest<HTMLElement>('.lay.is-list')
      if (list) return { ...rect(list), key: 'list' + lists.indexOf(list), block: true }
      return { ...rect(e), key: name, block: !('card' in e.dataset) && (!e.classList.contains('st') || e.classList.contains('st--w')) }
    }
    // Several steps in one block share a line: it says the most that is true of any of them.
    const lines = new Map<string, { a: Box; b: Box; kind: Wire['kind']; on: boolean }>()
    for (const w of read()) {
      const a = box(w.from)
      const b = box(w.to)
      if (!a || !b || a.key === b.key) continue
      const key = a.key + '>' + b.key
      const was = lines.get(key)
      lines.set(key, was
        ? { ...was, kind: RANK[w.kind] > RANK[was.kind] ? w.kind : was.kind, on: was.on || !!w.on }
        : { a, b, kind: w.kind, on: !!w.on })
    }
    const wide = [...g.querySelectorAll<HTMLElement>('.st--w')].map(rect)
    const out: DrawnWire[] = []
    const n = (x: number) => Math.round(x * 100) / 100
    for (const { a, b, kind, on } of lines.values()) {
      // The rows between them are joined already.
      if (b.t <= a.b || [...blocks, ...wide].some(m => m.t > a.b && m.b < b.t)) continue
      const x = a.block && b.block ? MAIN : a.r - a.l <= b.r - b.l ? (a.l + a.r) / 2 : (b.l + b.r) / 2
      if (x > a.l && x < a.r && x > b.l && x < b.r) {
        out.push({ d: `M${n(x)} ${n(a.b)}V${n(b.t)}`, kind, on })
        continue
      }
      const x1 = (a.l + a.r) / 2
      const x2 = (b.l + b.r) / 2
      const y = b.t - 10
      const k = x2 > x1 ? 8 : -8
      out.push({ d: `M${n(x1)} ${n(a.b)}V${n(y - 8)}Q${n(x1)} ${n(y)} ${n(x1 + k)} ${n(y)}H${n(x2 - k)}Q${n(x2)} ${n(y)} ${n(x2)} ${n(y + 8)}V${n(b.t)}`, kind, on })
    }
    // The main line: from mark to mark, or from the block above.
    let last: number | null = null
    for (const e of g.querySelectorAll<HTMLElement>('[data-main]')) {
      const r = rect(e)
      const how = e.dataset.main!
      if (how === 'body' || how === 'goal') { last = r.b; continue }
      const mark = rect(e.firstElementChild ?? e)
      const open = e.classList.contains('is-open')
      if (last !== null) out.push({ d: `M${MAIN} ${n(last)}V${n(open ? r.t : mark.t - 3)}`, kind: how as Wire['kind'], on: false })
      last = open ? r.b : mark.b + 3
    }
    g.classList.remove('is-measured')
    drawn.value = out
  }

  let queued = 0
  function schedule() {
    cancelAnimationFrame(queued)
    queued = requestAnimationFrame(measure)
  }
  let watcher: ResizeObserver | undefined
  onMounted(() => {
    watcher = new ResizeObserver(() => {
      width.value = root.value?.clientWidth ?? 0
      schedule()
    })
    watch(root, (e, was) => {
      if (was) watcher!.unobserve(was)
      if (!e) return
      width.value = e.clientWidth
      watcher!.observe(e)
    }, { immediate: true })
  })
  onBeforeUnmount(() => { watcher?.disconnect(); cancelAnimationFrame(queued) })
  watch([read, width], schedule, { flush: 'post' })
  onUpdated(schedule)

  return { width, drawn, schedule }
}
