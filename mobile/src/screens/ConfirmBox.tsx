import { View } from 'react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, line, Text } from '@/ui'

/**
 * An in-sheet question before something is changed ("Delete this chat?"): a sentence of what happens, a way back and
 * the action, last. Not a dialog: the sheet it sits in stays where it is.
 */
export function ConfirmBox({ title, message, keepLabel, actionLabel, danger = true, busy = false, onKeep, onConfirm }: {
  title: string
  message: string
  /** "Keep it" unless the way back needs another word. */
  keepLabel?: string
  actionLabel: string
  /** Deleting is danger; archiving only asks. */
  danger?: boolean
  /** It is being done: the action shows it and neither button can be pressed. */
  busy?: boolean
  onKeep: () => void
  onConfirm: () => void
}) {
  const s = useStyles()
  const tr = useT()
  return (
    <View style={s.box} accessibilityLiveRegion="polite">
      <Text variant="label">{title}</Text>
      <Text variant="bodySm" tone="muted">{message}</Text>
      <View style={s.buttons}>
        <Button label={keepLabel ?? tr('m.kit.keep')} variant="ghost" disabled={busy} onPress={onKeep} />
        <Button label={actionLabel} variant={danger ? 'danger' : 'primary'} loading={busy} onPress={onConfirm} />
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  box: {
    gap: space[1],
    paddingTop: space[3],
    paddingBottom: 11,
    paddingLeft: edge.start - line.box,
    paddingRight: 11,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[2], marginTop: space[2] },
}))
