import { createContext, useState, type ReactNode } from 'react'
import { Pressable, View, type AccessibilityActionEvent, type StyleProp, type ViewStyle } from 'react-native'
import { Check, ChevronDown, ChevronRight } from 'lucide-react-native'
import type { TreeLine } from '~/utils/treeLines'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Text, type TextTone } from './Text'
import { lineX, TreeLines } from './TreeLines'
import { haptic } from './haptics'
import { DRAWN, edge, height, icon, InList, line, useGutter, useTextGrowth } from './metrics'

/**
 * Lists as the desktop draws them (`m-head`, `m-row`): a heading and flat rows edge to edge, no box around them, a
 * hairline between one group and the next. Icons and headings start at 16, text after an icon at 44, and what ends a
 * row ends 16 from the other side. A pressed or selected row is filled from 8 to 8.
 */

/** The ground a list lies on: what a row that slides (`SwipeRow`) has to cover while it moves. */
export const ListGround = createContext<'app' | 'canvas' | 'raised'>('canvas')

export interface ListSectionProps {
  title?: string
  /** A quiet line under the rows: what they do, or why one is missing. */
  footer?: string
  /** At the end of the heading: a count, a small action. */
  aside?: ReactNode
  children: ReactNode
  style?: StyleProp<ViewStyle>
  /** Makes the heading a button that folds the rows away (needs a title). `folded` says which it is now. */
  folded?: boolean
  onToggleFold?: () => void
  /** A mark before the title (a status dot). The title then starts where the rows' text does. */
  lead?: ReactNode
  /** The one group that asks something of the person: its heading is in the waiting ink. */
  tint?: boolean
  /** Give a busy list a full-width header that separates its sections. */
  prominent?: boolean
  /** The hairline over the group. By default every group but the first of its screen or sheet has one. */
  line?: boolean
}

export function ListSection({ title, footer, aside, children, style, folded = false, onToggleFold, lead, tint = false, prominent = false, line: ruled }: ListSectionProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const gutter = useGutter()
  const [top, setTop] = useState(0)
  const rule = ruled ?? top > gutter.top + 1
  const foldable = !!(title && onToggleFold)
  const header = [s.head, prominent && s.prominent]
  const head = (
    <>
      {lead ? <View style={s.leading}>{lead}</View> : null}
      <View style={s.headTitle}>
        {title ? <Text variant={prominent ? 'label' : 'captionStrong'} tone={tint ? 'waiting' : prominent ? 'fg' : 'muted'} style={s.headText} accessibilityRole={foldable ? undefined : 'header'}>{title}</Text> : null}
        {foldable
          ? folded
            ? <ChevronRight size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
            : <ChevronDown size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
          : null}
      </View>
      {aside}
    </>
  )
  return (
    <View
      onLayout={e => setTop(e.nativeEvent.layout.y)}
      style={[{ marginHorizontal: -gutter.side }, rule && !prominent && s.rule, style]}
    >
      {title || aside
        ? foldable
          ? (
              <Pressable
                onPress={() => { haptic('select'); onToggleFold!() }}
                accessibilityRole="button"
                accessibilityLabel={title}
                accessibilityHint={tr(folded ? 'm.kit.showsRows' : 'm.kit.hidesRows')}
                accessibilityState={{ expanded: !folded }}
                hitSlop={prominent ? undefined : { top: (height.row - height.head) / 2, bottom: (height.row - height.head) / 2 }}
                style={header}
              >
                {({ pressed }) => <>{pressed ? <View style={[s.fill, s.pressed]} /> : null}{head}</>}
              </Pressable>
            )
          : <View style={header}>{head}</View>
        : null}
      {folded ? null : <InList.Provider value>{children}</InList.Provider>}
      {footer && !folded ? <Text variant="caption" tone="subtle" style={s.footer}>{footer}</Text> : null}
    </View>
  )
}

export interface ListRowProps {
  title: string
  /** Its ink: primary by default, `muted` in a long list where only some rows matter now. */
  titleTone?: 'fg' | 'muted' | 'subtle' | 'waiting'
  /** A name that leads: strong. A chat with a result nobody has looked at. */
  strong?: boolean
  /** Lines the title may take before it is cut off (1 by default). */
  titleLines?: number
  /** A small word right behind the title, in the accent's ink: "new". */
  titleMark?: string
  /** Beside the title, quieter, at most 45% of the line: where a project runs, which project a chat is in. */
  titleEnd?: string
  /** A separate line for the project or other context that must stay visible above the activity. */
  contextLine?: string
  /** A second line, only for what matters now: what is running, missing or waited for. */
  subtitle?: string
  subtitleTone?: 'subtle' | 'faint' | 'waiting' | 'error' | 'running' | 'queued' | 'done'
  /** The second line is machine text (a branch, a host): mono. */
  subtitleMono?: boolean
  /** Lines the second line may take before it is cut off (1 by default; a sentence of explanation wants 3). */
  subtitleLines?: number
  /** Paths, hosts and branches set the title in mono (The Machine Text Rule). */
  mono?: boolean
  /** The 18pt column at the start: an icon, a folder, a ripeness dot, an agent mark. */
  leading?: ReactNode
  /** Short text at the end (a count, a value, an age). */
  detail?: string
  detailTone?: TextTone
  /** Something of its own at the end: a button (`edge="end"`), a status, a switch's mark. */
  trailing?: ReactNode
  /** `chevron` for rows that open a screen (the default when pressable), `check` for a picked option. */
  accessory?: 'chevron' | 'check' | 'none'
  /** The one on screen or chosen in a list beside its content: filled. */
  selected?: boolean
  /** How deep it is in a tree: 16 further in for each level. With `lines` (the desktop's `treeLines()`) its lines are drawn. */
  level?: number
  lines?: readonly TreeLine[]
  destructive?: boolean
  disabled?: boolean
  onPress?: () => void
  onLongPress?: () => void
  /** What the row is to a screen reader; a button by default. With `checked` for a switch, a box or a radio. */
  role?: 'button' | 'switch' | 'checkbox' | 'radio'
  checked?: boolean
  /** A folder that is open or shut. */
  expanded?: boolean
  /** Something hangs under it: the tree's line starts below its icon. By default while it is `expanded`. */
  opens?: boolean
  accessibilityHint?: string
  /** Read out instead of the title, the second line and the detail. */
  accessibilityLabel?: string
  /** What a swipe or a long press does, for a screen reader's actions. */
  a11yActions?: readonly { id: string; label: string }[]
  onA11yAction?: (id: string) => void
}

export function ListRow({
  title, titleTone = 'fg', strong, titleLines = 1, titleMark, titleEnd, contextLine, subtitle, subtitleTone = 'subtle', subtitleMono, subtitleLines = 1, mono,
  leading, detail, detailTone = 'subtle', trailing, accessory, selected, level = 0, lines, destructive, disabled,
  onPress, onLongPress, role = 'button', checked, expanded, opens = expanded, accessibilityHint,
  accessibilityLabel, a11yActions, onA11yAction,
}: ListRowProps) {
  const t = useTheme()
  const s = useStyles()
  const grow = useTextGrowth()
  const acc = accessory ?? (onPress ? 'chevron' : 'none')
  // The first line of text decides where the icon, the end of the row and a tree's branch stand, at every text size.
  const lh = t.type.bodySm.lineHeight
  const pad = Math.max(6, subtitle || contextLine ? (height.row2 - lh - t.type.caption.lineHeight) / 2 : (height.row - lh) / 2)
  const first = lh * grow
  const middle = pad + first / 2
  const tree = (
    <>
      {lines?.length ? <TreeLines lines={lines} y={middle} /> : null}
      {opens ? <View pointerEvents="none" style={[s.stem, { left: lineX(level + 1), top: middle + icon.size / 2 + 2 }]} /> : null}
    </>
  )
  // The second line of a row that is off says why, so it stays readable (the desktop's menus do the same).
  const off = disabled && s.disabled
  const name = (
    <Text
      variant={mono ? 'code' : strong ? 'label' : 'bodySm'}
      tone={destructive ? 'error' : selected ? 'fg' : titleTone}
      numberOfLines={titleLines}
      ellipsizeMode={mono ? 'middle' : 'tail'}
      style={[{ lineHeight: lh }, !!titleEnd && s.name, off]}
    >
      {title}
      {titleMark ? <Text variant="caption" tone="accent">{`  ${titleMark}`}</Text> : null}
    </Text>
  )
  const content = (
    <>
      {leading ? <View style={[s.leading, { height: first }, off]}>{leading}</View> : null}
      <View style={s.text}>
        {titleEnd
          ? (
              <View style={s.names}>
                {name}
                <Text variant="caption" tone="subtle" numberOfLines={1} style={[s.titleEnd, { lineHeight: lh }, off]}>{titleEnd}</Text>
              </View>
            )
          : name}
        {contextLine ? <Text variant="caption" tone="muted">{contextLine}</Text> : null}
        {subtitle ? <Text variant={subtitleMono ? 'mono' : 'caption'} tone={(selected || disabled) && subtitleTone === 'subtle' ? 'muted' : subtitleTone} numberOfLines={subtitleLines}>{subtitle}</Text> : null}
      </View>
    </>
  )
  // A button at the end stands beside the row's own press, not inside it: a screen reader finds both.
  const beside = !!trailing && role === 'button' && !!(onPress || onLongPress)
  const extra = trailing ? <View style={[s.trailing, { marginVertical: -pad }, off]} pointerEvents="box-none"><InList.Provider value={false}>{trailing}</InList.Provider></View> : null
  const end = detail || acc !== 'none'
    ? (
        // Words stand on the title's line; a mark alone, or beside something of the row's own, in the row's middle.
        <View style={[s.end, { height: first }, (!detail || !!trailing) && s.middle, off]} {...(beside ? DRAWN : null)}>
          {detail ? <Text variant="caption" tone={selected && detailTone === 'subtle' ? 'muted' : detailTone} numberOfLines={1} tabular style={s.detail}>{detail}</Text> : null}
          {acc === 'chevron' ? <ChevronRight size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} style={s.mark} /> : null}
          {acc === 'check' ? <Check size={icon.size} strokeWidth={icon.stroke} color={t.colors.accentInk} style={s.mark} /> : null}
        </View>
      )
    : null
  const box = [s.row, { minHeight: subtitle || contextLine ? height.row2 : height.row, paddingVertical: pad, paddingLeft: edge.start + level * edge.level }]
  if (!onPress && !onLongPress) {
    return <View style={box}>{selected ? <View style={[s.fill, s.selected]} /> : null}{tree}{content}{extra}{end}</View>
  }
  const said = accessibilityLabel ?? [title, titleMark, titleEnd, contextLine, subtitle, detail].filter(Boolean).join(', ')
  const press = {
    onPress,
    onLongPress,
    disabled,
    accessibilityRole: role,
    accessibilityLabel: said,
    accessibilityHint,
    accessibilityActions: a11yActions?.map(a => ({ name: a.id, label: a.label })),
    onAccessibilityAction: onA11yAction ? (e: AccessibilityActionEvent) => onA11yAction(e.nativeEvent.actionName) : undefined,
    accessibilityState: { disabled: !!disabled, selected: selected || acc === 'check' || undefined, checked, expanded },
    'aria-checked': checked,
  } as const
  const fill = (pressed: boolean) => (pressed || selected ? <View style={[s.fill, selected ? s.selected : s.pressed]} /> : null)
  if (beside) {
    return (
      <View style={box}>
        <Pressable {...press} style={s.under}>{({ pressed }) => fill(pressed)}</Pressable>
        {tree}
        <View style={s.over} {...DRAWN}>{content}</View>
        {extra}
        {end}
      </View>
    )
  }
  return (
    <Pressable {...press} style={box}>
      {({ pressed }) => <>{fill(pressed)}{tree}{content}{extra}{end}</>}
    </Pressable>
  )
}

const useStyles = makeStyles(t => ({
  rule: { borderTopWidth: line.hair, borderTopColor: t.colors.line, paddingTop: space[2] },
  prominent: { minHeight: height.row, backgroundColor: t.colors.bgInset, borderColor: t.colors.lineSoft, borderTopWidth: line.hair, borderBottomWidth: line.hair },
  head: { flexDirection: 'row', alignItems: 'center', gap: edge.text - edge.start - icon.size, minHeight: height.head, paddingHorizontal: edge.start },
  headTitle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[1] },
  headText: { flexShrink: 1 },
  footer: { paddingHorizontal: edge.start, paddingTop: space[1], paddingBottom: space[2] },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: edge.text - edge.start - icon.size, paddingRight: edge.start },
  fill: { position: 'absolute', top: 0, bottom: 0, left: edge.fill, right: edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous' },
  pressed: { backgroundColor: t.colors.bgHover },
  selected: { backgroundColor: t.colors.bgActive },
  disabled: { opacity: 0.5 },
  stem: { position: 'absolute', bottom: 0, width: 1, backgroundColor: t.colors.lineStrong },
  under: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  over: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: edge.text - edge.start - icon.size },
  leading: { width: icon.size, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  names: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  name: { flexShrink: 1 },
  titleEnd: { flexShrink: 0, maxWidth: '45%' },
  end: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexShrink: 0, maxWidth: '55%' },
  middle: { alignSelf: 'center' },
  trailing: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 0, maxWidth: '65%' },
  detail: { flexShrink: 1 },
  /** Beside a long value the mark keeps its size (a browser would squeeze it). */
  mark: { flexShrink: 0 },
}))
