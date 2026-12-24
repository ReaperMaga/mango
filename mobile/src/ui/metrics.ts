import { createContext, useContext } from 'react'
import { StyleSheet, useWindowDimensions } from 'react-native'

/**
 * The phone's edges and heights: the desktop's grid (DESIGN.md, Layout), sized for a finger. Every row, bar, field
 * and tree in the kit is laid out from these, so icons share one x and so do the ends of rows.
 */
export const edge = {
  /** Pressed and selected fills start here, and end as far from the other side. */
  fill: 8,
  /** Icons, headings, text without an icon, boxes; and where every row ends. */
  start: 16,
  /** Text after an icon. */
  text: 44,
  /** Each level of a tree is this much further in. */
  level: 16,
} as const

export const height = {
  /** A row, a field, a tab's or a button's target. */
  row: 44,
  /** A row with a second line. */
  row2: 60,
  /** A heading in a list. */
  head: 36,
  /** A tab or a small button as it is drawn; its target is still 44. */
  small: 36,
} as const

/** Lucide line icons, one size and one stroke; `small` in a heading or a tight button. */
export const icon = { size: 18, small: 16, stroke: 1.75 } as const

/** A hairline between parts, a border around a box. */
export const line = { hair: StyleSheet.hairlineWidth, box: 1 } as const

/** Only drawn: neither touched nor read out, because something around it already is. */
export const DRAWN = { pointerEvents: 'none', 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const

/** Text grows with the phone's own size setting up to this. */
export const MAX_TEXT = 1.6
/** Short words inside a control of a set width (a segment, a button in a row) stop sooner. */
export const MAX_CONTROL_TEXT = 1.3

/** How much the phone's text size setting makes text grow here. */
export function useTextGrowth(max: number = MAX_TEXT): number {
  return Math.min(max, Math.max(1, useWindowDimensions().fontScale || 1))
}

/**
 * The space a scrolling body keeps at its sides and above its first part. A list breaks out of it, so its rows run
 * edge to edge while loose text, fields and buttons keep the space; and the first list draws no line over itself.
 */
export const Gutter = createContext<{ side: number; top: number }>({ side: 0, top: 0 })
export const useGutter = () => useContext(Gutter)

/** Inside a list, where rows run edge to edge: a field or a choice standing between them keeps the edge by itself. */
export const InList = createContext(false)
const inset = { marginHorizontal: edge.start } as const
export const useListInset = () => (useContext(InList) ? inset : undefined)
