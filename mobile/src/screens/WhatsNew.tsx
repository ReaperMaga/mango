import { View } from 'react-native'
import { Sparkles, Wrench } from 'lucide-react-native'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, Text } from '@/ui'
import { groupItems, type PhoneRelease, type WhatsNewItem } from '@/whatsNew'

/** How many items the card on Home lists before "and N more". */
export const CARD_ITEMS = 3

function Item({ item, compact = false }: { item: WhatsNewItem; compact?: boolean }) {
  const t = useTheme()
  const s = useStyles()
  const Icon = item.kind === 'new' ? Sparkles : Wrench
  return (
    <View style={[s.item, compact && s.itemCompact]}>
      <Icon size={16} strokeWidth={1.85} color={t.colors.accentInk} style={s.icon} />
      <Text variant="bodySm" style={s.text}>{item.text}</Text>
    </View>
  )
}

/** Every item of a release, what is new first and then what is fixed, as rows for a `ListSection` to put on its panel. */
export function WhatsNewList({ release }: { release: PhoneRelease }) {
  const s = useStyles()
  const g = groupItems(release.items)
  return (
    <>
      {[...g.new, ...g.fix].map((item, i) => (
        <View key={item.text} style={[s.row, i > 0 && s.line]}><Item item={item} /></View>
      ))}
    </>
  )
}

/**
 * Home's card after an update: the first few changes of the release, a way to the rest (Settings >
 * About) and a way to put it away. It is the accent's wash, not a banner: nothing is wrong.
 */
export function WhatsNewCard({ release, onMore, onDismiss }: { release: PhoneRelease; onMore: () => void; onDismiss: () => void }) {
  const s = useStyles()
  const g = groupItems(release.items)
  const items = [...g.new, ...g.fix]
  const shown = items.slice(0, CARD_ITEMS)
  const rest = items.length - shown.length
  return (
    <View style={s.card} accessibilityRole="summary" accessibilityLabel={`New in ${release.version}`}>
      <Text variant="label" accessibilityRole="header">{`New in ${release.version}`}</Text>
      <View style={s.items}>{shown.map(item => <Item key={item.text} item={item} compact />)}</View>
      <View style={s.actions}>
        <Button label={rest > 0 ? `See all ${items.length}` : 'See details'} size="sm" onPress={onMore} />
        <Button label="Dismiss" size="sm" variant="ghost" onPress={onDismiss} />
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  row: { paddingHorizontal: space[4] },
  line: { borderTopWidth: 1, borderTopColor: t.colors.lineSoft },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[3] },
  itemCompact: { paddingVertical: space[1] + 1 },
  icon: { marginTop: 2 },
  text: { flex: 1 },
  card: { backgroundColor: t.colors.accentWash, borderRadius: t.radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: t.colors.lineSoft, padding: space[4], gap: space[2] },
  items: { marginVertical: space[1] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[1] },
}))
