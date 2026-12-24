import { useRouter } from 'expo-router'
import { useT } from '@/i18n'
import { plugins } from '@/plugins/catalog'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { usePrefs } from '@/state/prefs'
import { ListRow, ListSection, ToggleRow } from '@/ui'

/** Settings > Plugins: the ones that come with the app, each off until it is switched on, and a way to open it then. */
export default function PluginSettings() {
  const tr = useT()
  const router = useRouter()
  const enabled = usePrefs(st => st.plugins)
  return (
    <SettingsPage id="plugins">
      {plugins.map((plugin) => {
        const on = enabled.includes(plugin.id)
        return (
          <ListSection key={plugin.id} footer={on ? tr(plugin.whenOn) : undefined}>
            <ToggleRow
              title={plugin.name}
              subtitle={tr(plugin.about)}
              value={on}
              onChange={value => usePrefs.getState().set('plugins', value ? [...enabled, plugin.id] : enabled.filter(id => id !== plugin.id))}
            />
            {on ? <ListRow title={tr('settings.openItem', { name: plugin.name })} onPress={() => router.push(`/plugins/${plugin.id}`)} /> : null}
          </ListSection>
        )
      })}
    </SettingsPage>
  )
}
