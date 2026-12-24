import { useRouter } from 'expo-router'
import { Radar } from 'lucide-react-native'
import { plugins } from '@/plugins/catalog'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { usePrefs } from '@/state/prefs'
import { useTheme } from '@/theme'
import { icon, ListRow, ListSection, ToggleRow } from '@/ui'

export default function PluginSettings() {
  const t = useTheme()
  const router = useRouter()
  const enabled = usePrefs(st => st.plugins)
  return (
    <SettingsPage id="plugins">
      {plugins.map(plugin => {
        const on = enabled.includes(plugin.id)
        return (
          <ListSection key={plugin.id} footer={on ? 'Tap the radar icon on Home to open Mission Control.' : undefined}>
            <ToggleRow
              title={plugin.name}
              subtitle={plugin.description}
              leading={<Radar size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
              value={on}
              onChange={value => usePrefs.getState().set('plugins', value ? [...enabled, plugin.id] : enabled.filter(id => id !== plugin.id))}
            />
            {on ? <ListRow title={`Open ${plugin.name}`} onPress={() => router.push(`/plugins/${plugin.id}`)} /> : null}
          </ListSection>
        )
      })}
    </SettingsPage>
  )
}
