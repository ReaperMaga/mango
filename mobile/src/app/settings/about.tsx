import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { LayoutGrid } from 'lucide-react-native'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { Banner, icon, ListRow, ListSection, Text } from '@/ui'
import { backend } from '@/remote'
import { usePrefs } from '@/state/prefs'
import { notesFor } from '@/whatsNew'
import { WhatsNewList } from '@/screens/WhatsNew'
import { SettingsPage } from '@/screens/settings/SettingsPage'

/** Settings > About: what this build is. */
export default function AboutSettings() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const version = Constants.expoConfig?.version ?? '–'
  const notes = notesFor(version)
  // Reading the notes here is seeing them: Home's card does not come back for this version.
  useEffect(() => { if (notes && usePrefs.getState().seenVersion !== version) usePrefs.getState().set('seenVersion', version) }, [notes, version])
  return (
    <SettingsPage id="about">
      <ListSection>
        <ListRow title="Version" trailing={<Text variant="bodySm" tone="muted" tabular selectable>{version}</Text>} />
        <ListRow title="Connections" trailing={<Text variant="bodySm" tone="muted">{backend.real ? 'SSH' : 'Simulated'}</Text>} />
        {__DEV__
          ? <ListRow title="Component gallery" leading={<LayoutGrid size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />} onPress={() => router.push('/dev/gallery')} />
          : null}
      </ListSection>

      {notes
        ? (
            <ListSection title={tr('shell.foot.newIn', { version: notes.version })}>
              <WhatsNewList release={notes} />
            </ListSection>
          )
        : null}

      {backend.real
        ? null
        : <Banner title="Simulated" message="This preview has no SSH connection: the environments, their git repositories and every agent reply are simulated." />}
    </SettingsPage>
  )
}
