import { useEffect, useRef } from 'react'
import { AccessibilityInfo, Platform, Pressable, ScrollView, View } from 'react-native'
import { Check } from 'lucide-react-native'
import type { Question } from '~/slices/questions'
import { plain } from '~/slices/words'
import { COMPOSER_PAD } from '@/chat/ComposerRow'
import { RunPicture } from '@/run/RunPicture'
import { makeStyles, space, useTheme } from '@/theme'
import { haptic, height, icon, line, Text } from '@/ui'
import { SaidText } from './parts'
import type { SliceView } from './useSliceView'

/** Pictures beside each other: with more they go on in the next line. */
const COLUMNS = 3

/**
 * What is asked, over the field: the question, what it is about, its pictures or its answers to choose from. It scrolls
 * inside the box when there is little room, so that the field and the buttons are always there.
 */
export function SliceQuestion({ v, question: q, elsewhere, meant }: {
  v: SliceView
  question: Question
  /** Its button only works on a computer. */
  elsewhere: boolean
  /** Lets a press through only when the question has been there for a moment. */
  meant: (press: () => void) => () => void
}) {
  const s = useStyles()
  const { t } = v.words
  const { title, said, detail } = v.words.question(q, v.now)
  const many = v.questions.length > 1
  const scroll = useRef<{ scrollTo: (to: { y: number; animated: boolean }) => void }>(null)
  const read = useRef(q.key)
  const aloud = [title, plain(said)].filter(Boolean).join(' ')
  useEffect(() => {
    if (read.current === q.key) return
    read.current = q.key
    scroll.current?.scrollTo({ y: 0, animated: false })
    // Android reads the live region by itself.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(aloud)
  }, [q.key, aloud])
  const pictures = Array.from({ length: Math.ceil(q.pictures.length / COLUMNS) }, (_, i) => q.pictures.slice(i * COLUMNS, (i + 1) * COLUMNS))
  return (
    <ScrollView ref={scroll as never} style={s.box} contentContainerStyle={s.in} keyboardShouldPersistTaps="handled">
      <View style={s.head}>
        <View style={s.title} accessibilityLiveRegion="polite"><Text variant="label" accessibilityRole="header">{title}</Text></View>
        {many
          ? (
              <Pressable onPress={v.next} hitSlop={space[3]} accessibilityRole="button" accessibilityLabel={t('slices.q.count', { at: v.at + 1, n: v.questions.length })} accessibilityHint={t('slices.q.next')} style={({ pressed }) => pressed && s.pressed}>
                <Text variant="caption" tone="subtle" tabular style={s.count}>{t('slices.q.count', { at: v.at + 1, n: v.questions.length })}</Text>
              </Pressable>
            )
          : null}
      </View>
      {said.length ? <SaidText said={said} tone="muted" step={v.step} onLink={v.go} /> : null}
      {detail ? <Text variant="caption" tone="subtle" selectable>{detail}</Text> : null}
      {elsewhere && v.elsewhere ? <Text variant="bodySm" tone="muted">{t('m.slices.provider', { agent: v.words.agent(v.elsewhere) })}</Text> : null}
      {pictures.map(row => (
        <View key={row[0]!.id} style={s.pictures}>
          {row.map(f => <View key={f.id} style={s.picture}><RunPicture path={v.path} shot={{ id: f.id, phase: '', group: '', title: f.name, file: f }} wide /></View>)}
        </View>
      ))}
      {q.what.code === 'pick' ? <Options v={v} ask={q.what} meant={meant} /> : null}
    </ScrollView>
  )
}

/** The answers the planner thought of. The one its plan stands on is marked. */
function Options({ v, ask, meant }: { v: SliceView; ask: Extract<Question['what'], { code: 'pick' }>; meant: (press: () => void) => () => void }) {
  const s = useStyles()
  const theme = useTheme()
  const { t } = v.words
  const { question, options, picked } = ask
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={question.text}>
      {options.map(o => (
        <Pressable
          key={o}
          onPress={meant(() => { haptic('select'); v.pick(question.id, o) })}
          accessibilityRole="radio"
          accessibilityLabel={o === question.assumed ? `${o}, ${t('slices.q.assumed')}` : o}
          accessibilityState={{ checked: o === picked }}
          aria-checked={o === picked}
          style={({ pressed }) => [s.option, pressed && s.fill]}
        >
          <Text variant="bodySm" style={s.title}>
            {o}
            {o === question.assumed ? <Text variant="caption" tone="subtle">{`  ${t('slices.q.assumed')}`}</Text> : null}
          </Text>
          {o === picked ? <Check size={icon.size} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} /> : null}
        </Pressable>
      ))}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  box: { flexGrow: 0, flexShrink: 1, borderBottomWidth: line.box, borderBottomColor: t.colors.lineSoft },
  in: { gap: space[1], paddingHorizontal: COMPOSER_PAD, paddingVertical: space[3] },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  title: { flex: 1, minWidth: 0 },
  /** On the title's line, though smaller. */
  count: { lineHeight: t.type.label.lineHeight },
  pressed: { opacity: 0.7 },
  pictures: { flexDirection: 'row', gap: space[2], paddingTop: space[2] },
  picture: { flex: 1, minWidth: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: height.row, marginHorizontal: -space[1], paddingHorizontal: space[1], paddingVertical: space[2], borderRadius: t.radius.sm, borderCurve: 'continuous' },
  fill: { backgroundColor: t.colors.bgHover },
}))
