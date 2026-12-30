import type { Component } from 'vue'
import type { AgentId } from '~/types/chat'

/**
 * A menu as data (components/model/ModelMenu.vue draws it), how high its list is, and where it and the one beside it stand.
 *
 * Plain TypeScript (tests run in Node).
 */
export interface MenuRow {
  id: string
  name: string
  /** A second line. */
  hint?: string
  /** Quiet words at the end. */
  aside?: string
  title?: string
  agent?: AgentId
  icon?: Component
  /** true or false for a choice; left out for a row that is none. */
  checked?: boolean
  /** What is in use now is in here. */
  current?: boolean
  disabled?: boolean
  /** A menu opens beside it; else `run` does what it says. */
  opens?: boolean
  run?: () => void
}
export interface MenuGroup { head?: string; rows: MenuRow[] }

export interface Box { left: number; top: number; right: number; bottom: number }
interface Size { width: number; height: number }

/** Between a menu and what it belongs to. */
const GAP = 4
/** Between a menu and the window's edge. */
const EDGE = 8
/** A menu's own padding (`.pop`). */
const PAD = 8
/** A menu is given this much even where there is less. */
const LEAST = 120
/** So is the one beside it: room for a search field and a few rows. */
const LEAST_BESIDE = 240

/** `cut`: how far down a list may end in this line. */
export interface MenuLine { height: number; cut: number }

/** As high as its lines, up to `most`. A list that goes on ends in the middle of a name, which says so. */
export function listHeight(lines: MenuLine[], most: number): number {
  let top = 0
  let end = lines[0]?.cut ?? 0
  for (const { height, cut } of lines) {
    if (top + cut <= most) end = top + cut
    top += height
  }
  return top <= most ? top : end
}

const spaceAbove = (control: Box) => control.top - GAP - EDGE
const spaceBelow = (control: Box, win: Size) => win.height - control.bottom - GAP - EDGE

/** Down where it fits, else up where it fits, else where there is more room: as UiMenu, whose menus stand next to this one. */
export const opensUp = (control: Box, height: number, win: Size) =>
  spaceBelow(control, win) < height && spaceAbove(control) > spaceBelow(control, win)

export const roomAt = (control: Box, up: boolean, win: Size) => Math.max(LEAST, up ? spaceAbove(control) : spaceBelow(control, win))

/** Under (or over) its control, their left edges level, inside the window. */
export function atControl(control: Box, size: Size, up: boolean, win: Size): Box {
  const left = Math.max(EDGE, Math.min(control.left, win.width - size.width - EDGE))
  const top = up ? control.top - GAP - size.height : control.bottom + GAP
  return { left, top, right: left + size.width, bottom: top + size.height }
}

/** Where a menu this wide starts beside an open one: at its right, else its left. Null without room on either side. */
export function besideMenu(menu: Box, width: number, win: Size): number | null {
  if (menu.right + GAP + width <= win.width - EDGE) return menu.right + GAP
  return menu.left - GAP - width >= EDGE ? menu.left - GAP - width : null
}

/**
 * The menu that belongs to `row` of an open one: beside it, their edges level (the bottom ones when they open upwards), further
 * into the window only where there is next to no room. One too short to reach its row stands level with the row instead. Without room (`over`) it lies over the menu, a little in, clear of
 * its row. `fit` gives its height in the room there is.
 */
export function atRow(menu: Box, row: { top: number; bottom: number }, up: boolean, width: number, win: Size, fit: (room: number) => number): Box & { over: boolean } {
  const wide = Math.min(width, win.width - EDGE * 2)
  const put = (left: number, top: number, height: number, over: boolean) => ({ left, top, right: left + wide, bottom: top + height, over })
  const beside = besideMenu(menu, wide, win)
  if (beside !== null) {
    const height = fit(Math.max(LEAST_BESIDE, up ? menu.bottom - EDGE : win.height - EDGE - menu.top))
    const level = up ? Math.max(EDGE, menu.bottom - height) : Math.min(menu.top, win.height - EDGE - height)
    const reaches = level <= row.top - PAD && level + height >= row.bottom + PAD
    return put(beside, reaches ? level : Math.max(EDGE, Math.min(row.top - PAD, win.height - EDGE - height)), height, false)
  }
  const above = row.top - GAP - EDGE
  const below = win.height - row.bottom - GAP - EDGE
  const height = fit(Math.max(above, below))
  return put(Math.min(menu.left + 24, win.width - EDGE - wide), above >= below ? row.top - GAP - height : row.bottom + GAP, height, true)
}
