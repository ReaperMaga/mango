import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { plain, type Said } from '~/slices/words'
import type { Dot, SliceRow } from '~/slices/view'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, edge, height, icon, ListRow, RipenessDot, Text, type TextTone, type TextVariant } from '@/ui'
import { foldText } from './fold'
import type { SliceView } from './useSliceView'

/** A sentence with the command in it set as code. */
export function SaidText({ said, variant = 'bodySm', tone = 'fg', lines }: { said: Said; variant?: TextVariant; tone?: TextTone; lines?: number }) {
  return (
    <Text variant={variant} tone={tone} numberOfLines={lines}>
      {said.map((p, i) => (typeof p === 'string' ? p : <Text key={i} variant="code" tone={tone}>{p.code}</Text>))}
    </Text>
  )
}

/** The ink of a line beside its dot. */
export const TONES: Record<Dot, 'subtle' | 'running' | 'waiting' | 'error'> = { idle: 'subtle', running: 'running', waiting: 'waiting', done: 'subtle', error: 'error' }

/** A slice and what it is doing. Its dot has the color, the words are quiet. A long press has what can be done with it. */
export function SliceRowView({ v, row, onMore }: { v: SliceView; row: SliceRow; onMore?: () => void }) {
  const says = plain(v.words.row(row, v.now))
  return (
    <ListRow
      title={row.title}
      titleLines={2}
      titleTone={row.group === 'left' ? 'subtle' : 'fg'}
      subtitle={says}
      subtitleLines={2}
      leading={<RipenessDot status={row.dot} />}
      accessory="none"
      accessibilityLabel={`${row.title}, ${says}`}
      accessibilityHint={v.words.t('m.slices.opens')}
      a11yActions={onMore ? [{ id: 'more', label: v.words.t('slices.moreFor', { title: row.title }) }] : undefined}
      onA11yAction={onMore}
      onPress={() => v.open(row.id)}
      onLongPress={onMore}
    />
  )
}

/** Somebody's words, folded when they are long: what matters stands under them. `path`: where pictures in Markdown are read. */
export function Folded({ path, text, markdown = false, boxed, lines = 8 }: { path: string; text: string; markdown?: boolean; /** As `ChatMarkdown` has it. */ boxed?: boolean; /** About as many are left. */ lines?: number }) {
  const t = useT()
  const [all, setAll] = useState(false)
  const short = useMemo(() => foldText(text, lines, markdown), [text, lines, markdown])
  const shown = all || short === null ? text : short
  return (
    <View>
      {markdown ? <ChatMarkdown text={shown} base={path} boxed={boxed} /> : <Text variant="chat" selectable>{shown}</Text>}
      {short === null ? null : <Button size="sm" variant="ghost" edge="start" label={t(all ? 'slices.less' : 'slices.allOfIt')} onPress={() => setAll(!all)} />}
    </View>
  )
}

/** A quiet line under a title that leads somewhere: where the work is, what the plan stands on. */
export function QuietLine({ text, hint, onPress }: { text: string; hint: string; onPress: () => void }) {
  const s = useStyles()
  const t = useTheme()
  const slop = (height.row - t.type.caption.lineHeight) / 2
  return (
    <Pressable onPress={onPress} hitSlop={{ top: slop, bottom: slop }} accessibilityRole="button" accessibilityLabel={text} accessibilityHint={hint} style={({ pressed }) => [s.quiet, pressed && s.pressed]}>
      <Text variant="caption" tone="subtle" tabular style={s.shrink}>{text}</Text>
      <View style={[s.chevron, { height: t.type.caption.lineHeight }]}><ChevronRight size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /></View>
    </Pressable>
  )
}

/** Text of a group, at the edge of its rows. */
export function Inset({ children }: { children: React.ReactNode }) {
  const s = useStyles()
  return <View style={s.inset}>{children}</View>
}

const useStyles = makeStyles(t => ({
  quiet: { flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'flex-start', gap: space[1], maxWidth: '100%' },
  pressed: { opacity: 0.7 },
  shrink: { flexShrink: 1 },
  chevron: { justifyContent: 'center', flexShrink: 0 },
  inset: { paddingHorizontal: edge.start, paddingBottom: space[2], gap: space[1] },
}))
