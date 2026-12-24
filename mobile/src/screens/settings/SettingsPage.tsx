import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { useT } from '@/i18n'
import { makeStyles } from '@/theme'
import { Bar, Tabs } from '@/ui'
import { ScreenScroll } from '@/screens/Screen'
import { SETTINGS_SECTIONS, settingsHref, type SettingsId } from './sections'

/**
 * One settings category: the tab strip to jump to another category, and the category's own scrolling
 * page below it. The strip replaces the screen instead of stacking a new one, so the back button
 * (and the back swipe) always return to the Settings list in one step.
 */
export function SettingsPage({ id, children, refreshing, onRefresh }: {
  id: SettingsId
  children: ReactNode
  refreshing?: boolean
  onRefresh?: () => void
}) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const tabs = SETTINGS_SECTIONS.map(sec => ({ value: sec.id, label: tr(sec.label) }))
  return (
    <View style={s.page}>
      <Stack.Screen options={{ title: tabs.find(tab => tab.value === id)?.label }} />
      <Bar>
        <Tabs label={tr('settings.sections')} tabs={tabs} value={id} onChange={to => router.replace(settingsHref(to))} />
      </Bar>
      <ScreenScroll refreshing={refreshing} onRefresh={onRefresh}>{children}</ScreenScroll>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  // The strip lies on the sheet, painted as the page under it is.
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
}))
