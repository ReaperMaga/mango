/**
 * Where everything in the grid or the list is, by arithmetic alone: nothing is measured, so five thousand entries cost as much as
 * fifty. Folders come first and have rows of their own. No Vue here, the tests read it in plain Node.
 */

export type Mode = 'grid' | 'list'
export type TileSize = 's' | 'm' | 'l'
export interface Rect { x: number; y: number; w: number; h: number }

export const LIST_ROW = 28
const EDGE = 8
const GAP = 4
const FOLDER_H = 40
/** For a finger. */
const TOUCH_ROW = 44
const TOUCH_FOLDER = 48
const FOLDER_W = 200
/** Folders get wider for a long name, up to here; one that is longer still is cut. */
const FOLDER_MOST = 320
const PICTURE: Record<TileSize, number> = { s: 104, m: 144, l: 216 }
/** Around the picture, and what is under it: a name and a quiet line, as high as the person's size of text makes them. */
const TILE_PAD = 8
const tileText = (scale: number) => 6 + Math.ceil(20 * scale) + Math.ceil(16 * scale)

/** Entries of one height, in rows. */
interface Section { first: number; count: number; cols: number; rows: number; w: number; h: number; gap: number; top: number }

export interface Layout {
  readonly count: number
  readonly height: number
  /** The side of a tile's picture; 0 in the list. */
  readonly picture: number
  /** At most this many folders, and files, are in the page at once: what a tile's slot is counted by. */
  slots(view: number): { folders: number; files: number }
  rect(index: number): Rect
  /** The first entry in view between two heights, and the one after the last. */
  range(top: number, bottom: number): [number, number]
  /** Everything that touches a rectangle. */
  hits(rect: Rect): number[]
  /** Where an arrow key goes from an entry. */
  step(from: number, key: string, view: number): number
}

function section(first: number, count: number, width: number, least: number, height: (w: number) => number, gap: number, top: number): Section {
  const room = Math.max(0, width - EDGE)
  const cols = Math.max(1, Math.floor((room + gap) / (least + gap)))
  const w = Math.floor((room - gap * (cols - 1)) / cols)
  return { first, count, cols, rows: Math.ceil(count / cols), w, h: height(w), gap, top }
}

const bottomOf = (s: Section) => (s.count ? s.top + s.rows * (s.h + s.gap) - s.gap : s.top)

export function layoutOf(of: { folders: number; files: number; width: number; mode: Mode; size: TileSize; touch?: boolean; scale?: number; /** What the longest name of a folder needs. */ folderWidth?: number }): Layout {
  const { width, mode, size } = of
  const row = of.touch ? TOUCH_ROW : LIST_ROW
  const folder = of.touch ? TOUCH_FOLDER : FOLDER_H
  const list = mode === 'list'
  const everything = of.folders + of.files
  const folders = list
    ? section(0, of.folders, width, Infinity, () => row, 0, 0)
    : section(0, of.folders, width, Math.min(FOLDER_MOST, Math.max(FOLDER_W, Math.ceil(of.folderWidth ?? 0))), () => folder, GAP, EDGE)
  const below = bottomOf(folders) + (list || !of.folders ? 0 : EDGE)
  const files = list
    ? section(of.folders, of.files, width, Infinity, () => row, 0, below)
    : section(of.folders, of.files, width, PICTURE[size] + TILE_PAD * 2, w => w + tileText(of.scale ?? 1), GAP, below)
  const sections = [folders, files].filter(s => s.count)
  const sectionOf = (index: number) => (index < of.folders ? folders : files)

  const colX = (s: Section, col: number) => EDGE + col * (s.w + s.gap)
  function rect(index: number): Rect {
    const s = sectionOf(index)
    const at = index - s.first
    return { x: colX(s, at % s.cols), y: s.top + Math.floor(at / s.cols) * (s.h + s.gap), w: s.w, h: s.h }
  }
  /** Rows of a section between two heights; the second is one too many. */
  function rowsIn(s: Section, top: number, bottom: number): [number, number] {
    const pitch = s.h + s.gap
    return [Math.max(0, Math.floor((top - s.top + s.gap) / pitch)), Math.min(s.rows, Math.ceil((bottom - s.top) / pitch))]
  }

  function range(top: number, bottom: number): [number, number] {
    let first = everything
    let end = 0
    for (const s of sections) {
      const [a, b] = rowsIn(s, top, bottom)
      if (a >= b) continue
      first = Math.min(first, s.first + a * s.cols)
      end = Math.max(end, s.first + Math.min(s.count, b * s.cols))
    }
    return first < end ? [first, end] : [0, 0]
  }

  function hits(r: Rect): number[] {
    const out: number[] = []
    for (const s of sections) {
      const [a, b] = rowsIn(s, r.y, r.y + r.h)
      for (let row = a; row < b; row++) {
        for (let col = 0; col < s.cols; col++) {
          const at = row * s.cols + col
          const x = colX(s, col)
          if (at < s.count && x < r.x + r.w && x + s.w > r.x) out.push(s.first + at)
        }
      }
    }
    return out
  }

  /** `by` rows up or down, to what stands nearest above or below there. */
  function vertical(from: number, by: number): number {
    const s = sectionOf(from)
    const x = rect(from).x + s.w / 2
    const row = Math.floor((from - s.first) / s.cols) + (s === files && folders.count ? folders.rows : 0)
    const rows = sections.reduce((n, t) => n + t.rows, 0)
    const to = Math.max(0, Math.min(rows - 1, row + by))
    if (to === row) return from
    const inFolders = folders.count > 0 && to < folders.rows
    const t = inFolders ? folders : files
    const col = Math.max(0, Math.min(t.cols - 1, Math.floor((x - EDGE) / (t.w + t.gap))))
    const at = (inFolders || !folders.count ? to : to - folders.rows) * t.cols + col
    return t.first + Math.min(t.count - 1, at)
  }

  return {
    count: everything,
    height: Math.max(bottomOf(folders), bottomOf(files)) + EDGE,
    picture: list ? 0 : files.w - TILE_PAD * 2,
    slots(view) {
      const most = (s: Section) => (Math.ceil(view / (s.h + s.gap)) + 2) * s.cols
      return { folders: most(folders), files: most(files) }
    },
    rect,
    range,
    hits,
    step(from, key, view) {
      if (!everything) return -1
      if (key === 'Home') return 0
      if (key === 'End') return everything - 1
      if (from < 0) return 0
      const page = Math.max(1, Math.floor(view / (sectionOf(from).h + sectionOf(from).gap)) - 1)
      switch (key) {
        case 'ArrowLeft': return list ? from : Math.max(0, from - 1)
        case 'ArrowRight': return list ? from : Math.min(everything - 1, from + 1)
        case 'ArrowUp': return vertical(from, -1)
        case 'ArrowDown': return vertical(from, 1)
        case 'PageUp': return vertical(from, -page)
        case 'PageDown': return vertical(from, page)
        default: return from
      }
    },
  }
}
