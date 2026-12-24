import { useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react-native'
import { useT } from '@/i18n'
import {
  CORNERS, labelOf, MONO_FONTS, MOTIONS, optionsOf, SCHEMES, TEXT_SIZES, UI_FONTS, useAppearance,
  type Appearance, type Corners, type MonoFont, type MotionPref, type TextSize, type UiFont,
} from '@/theme'
import { Field, ListRow, ListSection, Segmented } from '@/ui'
import { OptionSheet } from '@/screens/OptionSheet'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { SchemePicker } from '@/screens/settings/SchemePicker'
import { LookPreview } from '@/screens/settings/LookPreview'

/**
 * Settings > Appearance: how Mango looks on this phone, with the desktop's own options (theme, color
 * scheme, interface and code fonts, text size, corners, animations). Every change applies at once.
 */
export default function AppearanceSettings() {
  const tr = useT()
  const { appearance, setAppearance, look, setLook } = useAppearance()
  const [picking, setPicking] = useState<'ui' | 'mono' | null>(null)
  const close = () => setPicking(null)
  return (
    <SettingsPage id="appearance">
      <LookPreview />

      <Field label={tr('appearance.theme.label')} hint={tr('m.settings.modeHint')}>
        <Segmented<Appearance>
          label={tr('appearance.theme.label')}
          value={appearance}
          onChange={setAppearance}
          options={[
            { value: 'system', label: tr('appearance.theme.system'), icon: Monitor },
            { value: 'dark', label: tr('appearance.theme.dark'), icon: Moon },
            { value: 'light', label: tr('appearance.theme.light'), icon: Sun },
          ]}
        />
      </Field>

      <Field label={tr('appearance.scheme.label')} note={labelOf(SCHEMES, look.scheme, tr)} hint={tr('appearance.scheme.hint')}>
        <SchemePicker value={look.scheme} onChange={scheme => void setLook({ scheme })} />
      </Field>

      <ListSection footer={tr('m.settings.fontsHint')}>
        <ListRow title={tr('appearance.fontUi.label')} detail={labelOf(UI_FONTS, look.fontUi, tr)} onPress={() => setPicking('ui')} />
        <ListRow title={tr('appearance.fontMono.label')} detail={labelOf(MONO_FONTS, look.fontMono, tr)} onPress={() => setPicking('mono')} />
      </ListSection>

      <Field label={tr('appearance.textSize.label')} hint={tr('m.settings.textSizeHint')}>
        <Segmented<TextSize> label={tr('appearance.textSize.label')} value={look.textSize} onChange={textSize => void setLook({ textSize })} options={optionsOf(TEXT_SIZES, tr)} />
      </Field>

      <Field label={tr('appearance.corners.label')}>
        <Segmented<Corners> label={tr('appearance.corners.label')} value={look.corners} onChange={corners => void setLook({ corners })} options={optionsOf(CORNERS, tr)} />
      </Field>

      <Field label={tr('appearance.motion.label')} hint={tr('m.settings.motionHint')}>
        <Segmented<MotionPref> label={tr('appearance.motion.label')} value={look.motion} onChange={motion => void setLook({ motion })} options={optionsOf(MOTIONS, tr)} />
      </Field>

      <OptionSheet<UiFont> visible={picking === 'ui'} title={tr('appearance.fontUi.label')} options={optionsOf(UI_FONTS, tr)} value={look.fontUi} onChange={fontUi => void setLook({ fontUi })} onClose={close} />
      <OptionSheet<MonoFont> visible={picking === 'mono'} title={tr('appearance.fontMono.label')} options={optionsOf(MONO_FONTS, tr)} value={look.fontMono} onChange={fontMono => void setLook({ fontMono })} onClose={close} />
    </SettingsPage>
  )
}
