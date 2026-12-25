import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { useT } from '@/i18n'
import { Banner, ListRow, ListSection, Text } from '@/ui'
import { backend } from '@/remote'
import { usePrefs } from '@/state/prefs'
import { notesFor } from '@/whatsNew'
import { WhatsNewList } from '@/screens/WhatsNew'
import { SettingsPage } from '@/screens/settings/SettingsPage'

/** Settings > About: which build this is, how it connects, and what is new in it. */
export default function AboutSettings() {
  const tr = useT()
  const router = useRouter()
  const version = Constants.expoConfig?.version ?? '–'
  const notes = notesFor(version)
  // Reading the notes here is seeing them: Home's card does not come back for this version.
  useEffect(() => { if (notes && usePrefs.getState().seenVersion !== version) usePrefs.getState().set('seenVersion', version) }, [notes, version])
  return (
    <SettingsPage id="about">
      <ListSection>
        <ListRow title={tr('settings.about.version')} trailing={<Text variant="caption" tone="subtle" tabular selectable>{version}</Text>} />
        <ListRow title={tr('m.device.connection')} detail={backend.real ? 'SSH' : tr('shell.usage.simulated')} />
        {__DEV__ ? <ListRow title={tr('m.device.gallery')} onPress={() => router.push('/dev/gallery')} /> : null}
      </ListSection>

      {notes
        ? (
            <ListSection title={tr('shell.foot.newIn', { version: notes.version })}>
              <WhatsNewList release={notes} />
            </ListSection>
          )
        : null}

      {backend.real ? null : <Banner title={tr('shell.usage.simulated')} message={tr('m.device.simulatedApp')} />}
    </SettingsPage>
  )
}
