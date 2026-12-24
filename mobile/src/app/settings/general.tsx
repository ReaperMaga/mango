import { useState } from 'react'
import { LOCALES, type Locale, type LocalePref } from '~/i18n/locales'
import { useT } from '@/i18n'
import { ListRow, ListSection, ToggleRow } from '@/ui'
import { usePrefs } from '@/state/prefs'
import { OptionSheet } from '@/screens/OptionSheet'
import { SettingsPage } from '@/screens/settings/SettingsPage'

/** Settings > General (the desktop's `SettingsGeneral`): the interface language, and the questions Mango asks first. */
export default function GeneralSettings() {
  const tr = useT()
  const { locale, confirmArchive, confirmDelete, set } = usePrefs()
  const [picking, setPicking] = useState(false)
  const languages: Array<{ value: LocalePref; label: string }> = [
    { value: 'system', label: tr('general.language.system') },
    ...(Object.keys(LOCALES) as Locale[]).map(value => ({ value, label: LOCALES[value] })),
  ]
  return (
    <SettingsPage id="general">
      <ListSection title={tr('general.language.title')} footer={tr('general.language.hint')}>
        <ListRow
          title={tr('general.language.label')}
          titleLines={2}
          detail={languages.find(l => l.value === locale)?.label}
          onPress={() => setPicking(true)}
        />
      </ListSection>
      <ListSection title={tr('general.confirm.title')}>
        <ToggleRow title={tr('general.confirm.archive')} value={confirmArchive} onChange={on => set('confirmArchive', on)} />
        <ToggleRow
          title={tr('general.confirm.delete')}
          subtitle={`${tr('general.confirm.deleteHint')} ${tr('m.tools.deleteEverywhere')}`}
          value={confirmDelete}
          onChange={on => set('confirmDelete', on)}
        />
      </ListSection>
      <OptionSheet<LocalePref>
        visible={picking}
        title={tr('general.language.label')}
        options={languages}
        value={locale}
        onChange={v => set('locale', v)}
        onClose={() => setPicking(false)}
      />
    </SettingsPage>
  )
}
