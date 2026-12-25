import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { makeStyles, space } from '@/theme'
import { Text } from './Text'
import { InList, useListInset } from './metrics'

export interface FieldProps {
  /** Above the control. */
  label?: string
  /** A quiet word after the label: "Optional". */
  note?: string
  /** Under the control. Replaced by `error` when there is one. */
  hint?: string
  error?: string | null
  /** At the label's end: a small ghost button. */
  action?: ReactNode
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

/** What belongs around a control (the desktop's `UiField`): its label above, its help or its error below. */
export function Field({ label, note, hint, error, action, children, style }: FieldProps) {
  const s = useStyles()
  const listInset = useListInset()
  return (
    <View style={[s.field, listInset, style]}>
      {label || action
        ? (
            <View style={s.head}>
              {label ? <Text variant="bodySm" style={s.label}>{label}</Text> : null}
              {note ? <Text variant="bodySm" tone="subtle">{note}</Text> : null}
              {action ? <View style={s.action}>{action}</View> : null}
            </View>
          )
        : null}
      <InList.Provider value={false}>{children}</InList.Provider>
      {error
        ? <Text variant="caption" tone="error" accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
        : hint ? <Text variant="caption" tone="subtle">{hint}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  field: { gap: space[1] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  label: { flexShrink: 1 },
  action: { marginLeft: 'auto' },
}))
