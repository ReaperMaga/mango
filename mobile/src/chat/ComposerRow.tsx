import type { ReactNode } from 'react'
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native'
import { X } from 'lucide-react-native'
import { makeStyles, space } from '@/theme'
import { useT } from '@/i18n'
import { edge, height, IconButton, line, Text } from '@/ui'

/** The box stands at 8 from the screen's sides; this much inside it, its text stands at 16. */
export const COMPOSER_PAD = edge.start - edge.fill - line.box

/** The composer's box (the desktop's `m-comp`): inset, one line around it, no shadow. What a chat waits for, the text and the controls share it. */
export function ComposerBox({ focused, style, children }: { focused?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const s = useStyles()
  return <View style={[s.box, focused && s.focused, style]}>{children}</View>
}

export interface ComposerRowProps {
  /** A ripeness dot or a gray icon, in the 18pt column. */
  leading?: ReactNode
  children: ReactNode
  /** Its buttons, the next one last. They go under the text when there is no room beside it. */
  end?: ReactNode
  /** It says a word or two: its buttons stay beside it on the smallest phone too. */
  brief?: boolean
  /** Pressing what it says (not its buttons). */
  onPress?: () => void
  label?: string
  hint?: string
  /** Nothing follows in the box: no hairline under it. */
  last?: boolean
}

/** One line on top of the text (`m-comp__s`): the turn under way, a waiting message, a question, what is replied to. */
export function ComposerRow({ leading, children, end, brief, onPress, label, hint, last }: ComposerRowProps) {
  const s = useStyles()
  const what = (
    <>
      {leading ? <View style={s.leading}>{leading}</View> : null}
      <View style={s.text}>{children}</View>
    </>
  )
  return (
    <View style={[s.row, !last && s.rule]}>
      {onPress
        ? (
            <Pressable
              onPress={onPress}
              hitSlop={{ top: PAD, bottom: PAD }}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint={hint}
              style={({ pressed }) => [s.what, brief && s.brief, pressed && s.pressed]}
            >
              {what}
            </Pressable>
          )
        : <View style={[s.what, brief && s.brief]}>{what}</View>}
      {end ? <View style={s.end}>{end}</View> : null}
    </View>
  )
}

/** Something to say about the message being written: a file that did not go along, dictation that stopped. */
export function ComposerNotice({ text, error, action, onDismiss }: { text: string; error?: boolean; action?: ReactNode; onDismiss: () => void }) {
  const tr = useT()
  const s = useStyles()
  return (
    <View accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite">
      <ComposerRow end={<>{action}<IconButton icon={X} size="sm" edge="end" label={tr('m.kit.dismiss')} onPress={onDismiss} /></>}>
        <Text variant="bodySm" tone={error ? 'error' : 'muted'} style={s.notice} selectable>{text}</Text>
      </ComposerRow>
    </View>
  )
}

const PAD = space[1]
const useStyles = makeStyles(t => ({
  box: {
    backgroundColor: t.colors.bgInset,
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
  },
  focused: { borderColor: t.colors.lineStrong },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[2],
    minHeight: height.row,
    paddingHorizontal: COMPOSER_PAD,
    paddingVertical: PAD,
  },
  rule: { borderBottomWidth: line.box, borderBottomColor: t.colors.lineSoft },
  what: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 150,
    minWidth: 0,
    minHeight: height.small,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderRadius: t.radius.sm,
  },
  brief: { flexBasis: 90 },
  pressed: { backgroundColor: t.colors.bgHover },
  leading: { width: 18, alignItems: 'center' },
  text: { flex: 1, minWidth: 0 },
  end: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', justifyContent: 'flex-end', gap: space[2], marginLeft: 'auto', minHeight: height.small, maxWidth: '100%' },
  notice: { paddingVertical: space[1] },
}))
