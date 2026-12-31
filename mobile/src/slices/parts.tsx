import { useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { plain, type Said } from '~/slices/words'
import type { Do, Dot, SliceRow, Under } from '~/slices/view'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, ListRow, RipenessDot, Text, type TextTone, type TextVariant } from '@/ui'
import { foldText } from './fold'
import type { SliceView } from './useSliceView'

/** A sentence with the command in it set as code. Words that lead somewhere are underlined, unless it is to this page (`step`). */
export function SaidText({ said, variant = 'bodySm', tone = 'fg', step, onLink }: { said: Said; variant?: TextVariant; tone?: TextTone; step?: string | null; onLink?: (what: Do) => void }) {
  const s = useStyles()
  return (
    <Text variant={variant} tone={tone}>
      {said.map((p, i) => {
        if (typeof p === 'string') return p
        if ('code' in p) return <Text key={i} variant="code" tone={tone}>{p.code}</Text>
        if (!onLink || (p.does.do === 'open' && p.does.step === step)) return p.link
        return <Text key={i} variant={variant} tone={tone} accessibilityRole="link" onPress={() => onLink(p.does)} style={s.link}>{p.link}</Text>
      })}
    </Text>
  )
}

/** The ink of a line beside its dot. */
export const TONES: Record<Dot, 'subtle' | 'running' | 'waiting' | 'error'> = { idle: 'subtle', running: 'running', waiting: 'waiting', done: 'subtle', error: 'error' }

/** A slice as a list has it. Its dot says how it is; `under` is what else there is to say now. */
export function SliceRowView({ v, row, under, loud = true, isNew = false }: { v: SliceView; row: SliceRow; under: Under | null; loud?: boolean; /** It came with the last change of the plan. */ isNew?: boolean }) {
  const { t } = v.words
  return (
    <ListRow
      title={row.title}
      titleLines={0}
      titleTone={loud ? 'fg' : 'muted'}
      titleMark={isNew ? t('slices.isNew') : undefined}
      subtitle={under ? plain(v.words.under(under, v.now)) : undefined}
      subtitleLines={under?.code === 'brings' ? 0 : 2}
      subtitleTone={under?.code === 'waits' ? 'waiting' : 'subtle'}
      leading={<RipenessDot status={row.dot} />}
      accessory="none"
      // What the dot shows is said in words.
      accessibilityLabel={[row.title, isNew ? t('slices.isNew') : '', plain(under ? v.words.under(under, v.now) : v.words.row(row, v.now))].filter(Boolean).join(', ')}
      accessibilityHint={t('m.slices.opens')}
      onPress={() => v.open(row.id)}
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

/** Text of a group, at the edge of its rows. `level`: as theirs. */
export function Inset({ level = 0, children }: { level?: number; children: ReactNode }) {
  const s = useStyles()
  return <View style={[s.inset, { paddingLeft: edge.start + level * edge.level }]}>{children}</View>
}

const useStyles = makeStyles(t => ({
  link: { textDecorationLine: 'underline', textDecorationColor: t.colors.lineStrong },
  inset: { paddingHorizontal: edge.start, paddingBottom: space[2], gap: space[1] },
}))
