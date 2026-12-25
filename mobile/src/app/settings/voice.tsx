import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { deviceWords, recognition } from '@/device'
import { useT } from '@/i18n'
import { OptionSheet } from '@/screens/OptionSheet'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { ListRow, ListSection, ToggleRow } from '@/ui'
import { languageLabel, useVoicePrefs, voiceEngine, VOICE_LANGUAGES } from '@/voice'

/** Settings > Voice (the desktop's `SettingsVoice`): the language dictated in, sending by itself, and where speech becomes text. */
export default function VoiceSettings() {
  const tr = useT()
  const language = useVoicePrefs(st => st.language)
  const sendAfter = useVoicePrefs(st => st.sendAfter)
  const [picking, setPicking] = useState(false)
  useEffect(() => { void useVoicePrefs.getState().load() }, [])
  const { place, note } = recognition(voiceEngine.kind, Platform.OS, voiceEngine.onDevice())
  /** '' follows the device. */
  const languages = [
    {
      value: '',
      label: languageLabel(null),
      hint: Platform.OS === 'web' ? tr('m.device.browserLanguage') : tr('m.device.systemLanguage', { system: deviceWords(Platform.OS).system }),
    },
    ...VOICE_LANGUAGES.map(l => ({ value: l.code, label: languageLabel(l.code) })),
  ]
  return (
    <SettingsPage id="voice">
      <ListSection title={tr('agents.voice.dictation')} footer={tr(note)}>
        <ListRow title={tr('agents.voice.language')} detail={languageLabel(language)} onPress={() => setPicking(true)} />
        <ToggleRow
          title={tr('agents.voice.sendAfter')}
          subtitle={tr('m.device.sendAfterHint')}
          value={sendAfter}
          onChange={on => useVoicePrefs.getState().setSendAfter(on)}
        />
        <ListRow title={tr('m.device.recognized')} detail={tr(place)} />
      </ListSection>
      <OptionSheet
        visible={picking}
        title={tr('agents.voice.language')}
        options={languages}
        value={language ?? ''}
        onChange={code => useVoicePrefs.getState().setLanguage(code || null)}
        onClose={() => setPicking(false)}
        footer={tr('m.device.oneLanguage')}
      />
    </SettingsPage>
  )
}
