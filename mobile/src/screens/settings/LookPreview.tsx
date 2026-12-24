import { Platform, View } from 'react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, DRAWN, RipenessDot, Text } from '@/ui'

/** The browser's Tab key would still stop at the sample buttons: `inert` takes the drawing out of its way. */
const inert = Platform.OS === 'web' ? (view: unknown) => { (view as HTMLElement | null)?.setAttribute('inert', '') } : undefined

/**
 * A small window in the look you have chosen: the ground and a chat on its sheet, built from the real
 * components, so a change to the scheme, the fonts, the text size or the corners shows at once, right above its
 * switch. Painted like the swatches below it (`SchemePicker`), a gradient's wash stronger than the app has it;
 * its text keeps to the first ink, which is readable on that wash too. A picture to touch and to a screen reader: its
 * buttons do nothing.
 */
export function LookPreview() {
  const s = useStyles()
  const tr = useT()
  return (
    <View style={s.window} accessible accessibilityRole="image" accessibilityLabel={tr('m.settings.lookPreview')}>
      <View ref={inert} style={s.sheet} {...DRAWN}>
        <View style={s.head}>
          <RipenessDot status="working" size={14} />
          <Text variant="label" numberOfLines={1} style={s.title}>{tr('m.settings.previewTitle')}</Text>
        </View>
        <Text variant="chat">
          {tr('m.settings.previewText')} <Text variant="code">roundCents()</Text>.
        </Text>
        <View style={s.buttons}>
          <Button label={tr('chat.changes.review')} variant="primary" size="sm" />
          <Button label={tr('m.settings.previewLater')} variant="secondary" size="sm" />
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
