import { View } from 'react-native'
import { OptionRows, Sheet, type SelectOption } from '@/ui'

export type Option<T extends string> = SelectOption<T>

/** Pick one of a few options in a sheet: a check at the end marks the current one, a tap picks and closes. */
export function OptionSheet<T extends string>({ visible, title, options, value, onChange, onClose, footer }: {
  visible: boolean
  title: string
  options: ReadonlyArray<Option<T>>
  value: T
  onChange: (value: T) => void
  onClose: () => void
  footer?: string
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        <OptionRows options={options} value={value} footer={footer} onChange={(v) => { onChange(v); onClose() }} />
      </View>
    </Sheet>
  )
}
