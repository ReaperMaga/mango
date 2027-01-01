import type { Slice } from '../types/slices.ts'

type Item = Pick<Slice, 'id' | 'after'>
interface Slot {
  id: string
  /** Normally a slice. A longer wire gets an empty slot in every rank it passes through. */
  pass: boolean
  lane: number
}

function ranksOf(slices: readonly Item[], across: number) {
  const byId = new Map(slices.map(s => [s.id, s]))
  const rank = new Map<string, number>()
  // A plan has no cycles (record.ts). Its order needn't be dependency order.
  function depth(s: Item): number {
    if (!rank.has(s.id)) {
      rank.set(s.id, 0)
      for (const id of s.after) {
        const parent = byId.get(id)
        if (parent) rank.set(s.id, Math.max(rank.get(s.id)!, depth(parent) + 1))
      }
    }
    return rank.get(s.id)!
  }
  const last = new Map<string, number>()
  for (const s of slices) {
    for (const id of s.after) last.set(id, Math.max(last.get(id) ?? 0, depth(s)))
  }

  const ranks: Slot[][] = []
  function add(at: number, id: string, pass = false) {
    const slots = ranks[at] ??= []
    slots.push({ id, pass, lane: 0 })
  }
  const alone: Item[] = []
  for (const s of slices) {
    if (!s.after.length && !last.has(s.id)) { alone.push(s); continue }
    const start = depth(s)
    add(start, s.id)
    for (let i = start + 1; i < (last.get(s.id) ?? 0); i++) add(i, s.id, true)
  }
  // Independent slices share the spare room. A plan with no wires wraps like a grid.
  for (const s of alone) {
    const shortest = Math.min(across, ...ranks.map(r => r.length))
    add(shortest === across ? ranks.length : ranks.findIndex(r => r.length === shortest), s.id)
  }

  // Put each slice across from its predecessors. Ties keep the order of the plan.
  for (const [i, slots] of ranks.entries()) {
    const previous = ranks[i - 1]
    if (previous) {
      const weights = new Map(previous.map((s, j) => [s.id, j]))
      for (const slot of slots) {
        const ids = slot.pass ? [slot.id] : byId.get(slot.id)!.after
        slot.lane = ids.length ? ids.reduce((n, id) => n + (weights.get(id) ?? 0), 0) / ids.length : previous.length
      }
      slots.sort((a, b) => a.lane - b.lane)
    }
    slots.forEach((s, j) => { s.lane = j - (slots.length - 1) / 2 })
  }
  return { ranks, rank, last }
}

/** At normal zoom the boxes stay readable. Bigger plans extend past the viewport in either direction. */
export function sliceMap(slices: readonly Item[], width: number, height: number) {
  const vertical = width < 736
  const across = Math.max(1, Math.floor(vertical ? width / 160 : (height - 24) / 96))
  const { ranks, rank, last } = ranksOf(slices, across)
  const count = Math.max(1, ranks.length)
  const lanes = Math.max(1, ...ranks.map(r => r.length))
  const columns = vertical ? lanes : count
  const rows = vertical ? count : lanes
  const available = vertical ? (width - 16 - (columns - 1) * 10) / columns : width * .77 / columns
  const boxW = Math.min(208, Math.max(columns > 4 ? 180 : 144, Math.floor(available)))
  const boxH = height < rows * 110 + 20 ? 58 : boxW < 172 || height < rows * 126 ? 68 : 80
  const padX = vertical ? 8 : Math.min(Math.floor(width * .045), 120)
  const padY = 12
  const xStep = Math.max(boxW + (vertical ? 10 : 30), Math.min(boxW + 144, (width - padX * 2 - boxW) / Math.max(1, columns - 1)))
  const w = Math.max(width, Math.round(padX * 2 + boxW + xStep * (columns - 1)))
  const minStep = boxH + (vertical ? 28 : 16)
  const minHeight = boxH + (rows - 1) * minStep + padY * 2
  const zoomBar = w > width || minHeight > height || (width > 540 && minHeight + 44 <= height)
  const bottom = zoomBar ? 56 : 12
  const ySpace = vertical ? height - padY - bottom - boxH : (height - 52 - boxH) * .828
  const yStep = Math.max(minStep, Math.min(176, ySpace / Math.max(1, rows - 1)))
  const used = boxH + yStep * (rows - 1)
  const h = Math.max(height, Math.ceil(padY + used + bottom))
  const midY = Math.min((h - (vertical ? 0 : 12)) / 2, h - bottom - used / 2)

  const positions = ranks.map((slots, i) => new Map(slots.map(({ id, lane }) => {
    const offset = i - (count - 1) / 2
    const x = Math.round(w / 2 + (vertical ? lane : offset) * xStep)
    const y = Math.round(midY + (vertical ? offset : lane) * yStep)
    return [id, { x, y }]
  })))
  const nodes = ranks.flatMap((slots, i) => slots.filter(s => !s.pass).map(({ id }) => ({
    id, ...positions[i]!.get(id)!, entry: (rank.get(id) ?? 0) > 0, exit: last.has(id),
  })))

  // Bend only between ranks. Inside a rank a wire goes straight through its reserved space.
  const half = (vertical ? boxH : boxW) / 2
  const bend = Math.round(((vertical ? yStep : xStep) - half * 2) * .54)
  const point = (p: { x: number; y: number }, along: number) => vertical ? `${p.x},${p.y + along}` : `${p.x + along},${p.y}`
  const paths = []
  for (const s of slices) {
    const end = rank.get(s.id) ?? 0
    for (const from of s.after) {
      const start = rank.get(from)
      if (start === undefined || start >= end) continue
      let p = positions[start]!.get(from)!
      let d = 'M' + point(p, half)
      for (let i = start + 1; i <= end; i++) {
        const q = positions[i]!.get(i === end ? s.id : from)!
        d += ` C${point(p, half + bend)} ${point(q, -half - bend)} ${point(q, -half)}`
        if (i < end) d += ' L' + point(q, half)
        p = q
      }
      paths.push({ from, to: s.id, d })
    }
  }
  return { w, h, boxW, boxH, vertical, zoomBar, nodes, paths }
}

/** Arrow keys follow the drawing, including when it turns upright. */
export function sliceBeside(map: ReturnType<typeof sliceMap>, id: string, key: string): string | undefined {
  const at = map.nodes.find(n => n.id === id)
  if (!at) return
  const side = key === 'ArrowLeft' || key === 'ArrowRight'
  const dir = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
  const axis = side ? 'x' : 'y'
  const cross = side ? 'y' : 'x'
  const options = map.nodes.filter(n => (n[axis] - at[axis]) * dir > 0 && (side !== map.vertical || n[cross] === at[cross]))
  return options.sort((a, b) => (a[axis] - b[axis]) * dir || Math.abs(a[cross] - at[cross]) - Math.abs(b[cross] - at[cross]))[0]?.id
}
