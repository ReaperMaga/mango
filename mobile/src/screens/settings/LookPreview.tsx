import { View } from 'react-native'
import { makeStyles, space } from '@/theme'
import { Button, RipenessDot, Text } from '@/ui'

/**
 * A small window in the look you have chosen: the ground and a chat on its sheet, built from the real
 * components, so a change to the scheme, the fonts, the text size or the corners shows at once, right above its
 * switch. Painted like the swatches below it (`SchemePicker`), a gradient's wash stronger than the app has it;
 * its text keeps to the first ink, which is readable on that wash too.
 */
export function LookPreview() {
  const s = useStyles()
  return (
    <View style={s.window} accessible accessibilityLabel="Preview of the chosen look">
      <View style={s.sheet}>
        <View style={s.head}>
          <RipenessDot status="working" size={14} />
          <Text variant="label" numberOfLines={1} style={s.title}>Cart total is off by a cent</Text>
        </View>
        <Text variant="chat">
          Rounded the total to cents before the shipping is added, in <Text variant="code">roundCents()</Text>.
        </Text>
        <View style={s.buttons}>
          <Button label="Review" variant="primary" size="sm" />
          <Button label="Not now" variant="secondary" size="sm" />
        </View>
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  window: {
    paddingTop: space[3],
    paddingLeft: space[6],
    overflow: 'hidden',
    backgroundColor: t.colors.bgApp,
    backgroundImage: t.paint.swatchApp,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: t.colors.line,
  },
  sheet: {
    gap: space[3],
    padding: space[4],
    backgroundColor: t.colors.bgCanvas,
    backgroundImage: t.paint.swatchSheet,
    borderTopLeftRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: t.colors.line,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flex: 1 },
  buttons: { flexDirection: 'row', gap: space[2] },
}))
