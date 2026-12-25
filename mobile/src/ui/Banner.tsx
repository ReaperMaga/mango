import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { X } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Text } from './Text'
import { IconButton } from './IconButton'
import { edge, line, useListInset } from './metrics'

export interface BannerProps {
  /** Which ink its first line has: something failed, something needs the person, or neither. */
  tone?: 'error' | 'info' | 'waiting'
  /** Short first line. Optional: a message alone is fine. */
  title?: string
  /** Names the problem and the way out. Selectable: people copy errors. */
  message: string
  /** One action under the text (a small Button). */
  action?: ReactNode
  onDismiss?: () => void
  style?: StyleProp<ViewStyle>
}

/** An inline message in the flow: the inset box of a strip. Its tone is the ink of its words, never a wash, an icon or a side stripe. */
export function Banner({ tone = 'info', title, message, action, onDismiss, style }: BannerProps) {
  const tr = useT()
  const s = useStyles()
  const listInset = useListInset()
  const ink = tone === 'info' ? 'fg' : tone
  return (
    <View
      style={[s.box, listInset, style]}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'error' ? 'assertive' : 'polite'}
    >
      <View style={s.text}>
        {title ? <Text variant="label" tone={ink}>{title}</Text> : null}
        <Text variant="bodySm" tone={title || tone === 'info' ? 'muted' : ink} selectable>{message}</Text>
        {action ? <View style={s.action}>{action}</View> : null}
      </View>
      {onDismiss ? <IconButton icon={X} label={tr('m.kit.dismiss')} size="sm" onPress={onDismiss} style={s.dismiss} /> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    paddingVertical: 11,
    paddingHorizontal: edge.start - line.box,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  text: { flex: 1, minWidth: 0 },
  action: { marginTop: space[2] },
  dismiss: { marginVertical: -5, marginRight: -7 },
}))
