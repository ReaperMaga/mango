import { View } from 'react-native'
import { Sparkles, Wrench } from 'lucide-react-native'
import { useLocale, useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, ButtonRow, edge, icon, line, Text } from '@/ui'
import { groupItems, noteText, type PhoneRelease, type WhatsNewItem } from '@/whatsNew'

/** How many items the card on Home lists before "See all". */
export const CARD_ITEMS = 3

/** A change: a gray mark for new or fixed, then its sentence. */
function Item({ item }: { item: WhatsNewItem }) {
  const t = useTheme()
  const s = useStyles()
  const locale = useLocale()
  const Icon = item.kind === 'new' ? Sparkles : Wrench
  return (
    <View style={s.item}>
      <View style={s.icon}><Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /></View>
      <Text variant="bodySm" style={s.text}>{noteText(item, locale)}</Text>
    </View>
  )
}

/** Every item of a release, what is new first and then what is fixed, as rows for a `ListSection`. */
export function WhatsNewList({ release }: { release: PhoneRelease }) {
  const s = useStyles()
  const g = groupItems(release.items)
  return <View style={s.list}>{[...g.new, ...g.fix].map(item => <Item key={noteText(item, 'en')} item={item} />)}</View>
}

/**
 * Home's card after an update: the first few changes of the release, a way to the rest (Settings >
 * About) and a way to put it away. The inset box of a strip: nothing is wrong, nothing has to be done.
 */
export function WhatsNewCard({ release, onMore, onDismiss }: { release: PhoneRelease; onMore: () => void; onDismiss: () => void }) {
  const s = useStyles()
  const tr = useT()
  const g = groupItems(release.items)
  const items = [...g.new, ...g.fix]
  const title = tr('shell.foot.newIn', { version: release.version })
  return (
    <View style={s.card} accessibilityRole="summary" accessibilityLabel={title}>
      <Text variant="label" accessibilityRole="header">{title}</Text>
      {items.slice(0, CARD_ITEMS).map(item => <Item key={noteText(item, 'en')} item={item} />)}
      <ButtonRow style={s.actions}>
        <Button label={items.length > CARD_ITEMS ? tr('m.tools.seeAll', { n: items.length }) : tr('m.tools.seeDetails')} size="sm" onPress={onMore} />
        <Button label={tr('m.kit.dismiss')} size="sm" variant="ghost" onPress={onDismiss} />
      </ButtonRow>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  list: { paddingHorizontal: edge.start },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: edge.text - edge.start - icon.size, paddingVertical: space[2] },
  icon: { height: t.type.bodySm.lineHeight, justifyContent: 'center' },
  text: { flex: 1 },
  card: {
    paddingVertical: space[3],
    paddingHorizontal: edge.start - line.box,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  actions: { marginTop: space[2] },
}))
