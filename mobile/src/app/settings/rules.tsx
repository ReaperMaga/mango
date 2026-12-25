import { View } from 'react-native'
import { Redirect, Stack, useLocalSearchParams } from 'expo-router'
import { useT } from '@/i18n'
import { Text } from '@/ui'
import { CommandRules } from '@/screens/settings/CommandRules'
import { projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'

/** One project's own approval rules (`?path=`), opened from the project. Those of every project are in Settings > Chats. */
export default function ProjectRules() {
  const tr = useT()
  const { path } = useLocalSearchParams<{ path?: string }>()
  if (!path?.startsWith('env://')) return <Redirect href="/settings/chats" />
  const title = tr('rules.title')
  const name = projectName(path)
  return (
    <ScreenScroll>
      <Stack.Screen
        options={{
          title,
          headerTitle: () => (
            <View style={{ alignItems: 'center', maxWidth: 240 }} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${name}`}>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Text>
            </View>
          ),
        }}
      />
      <CommandRules project={path} />
    </ScreenScroll>
  )
}
