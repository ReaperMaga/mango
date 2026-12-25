import { View } from 'react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, line, Text, useGutter } from '@/ui'

/**
 * The question before something is changed ("Delete this chat?"), as the desktop's `ConfirmDialog`: what happens, then a
 * footer with a way back and the action, last. It takes the place of a sheet's rows while it is asked: no box of its own.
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
  const gutter = useGutter()
  return (
    <View style={{ marginHorizontal: -gutter.side }} accessibilityLiveRegion="polite">
      <View style={s.body}>
        <Text variant="label" accessibilityRole="header">{title}</Text>
        <Text variant="bodySm" tone="muted">{message}</Text>
      </View>
      <View style={s.foot}>
        <Button label={keepLabel ?? tr('m.kit.keep')} variant="ghost" disabled={busy} onPress={onKeep} />
        <Button label={actionLabel} variant={danger ? 'danger-solid' : 'primary'} loading={busy} onPress={onConfirm} />
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  body: { gap: space[1], paddingHorizontal: edge.start, paddingTop: space[1], paddingBottom: space[5] },
  foot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: space[2],
    paddingTop: space[3],
    paddingHorizontal: edge.start,
    borderTopWidth: line.hair,
    borderTopColor: t.colors.lineSoft,
  },
}))
