import { useCallback, useState } from 'react'
import { Linking, Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { deviceWords, notifyOffKey } from '@/device'
import { useT } from '@/i18n'
import { sendTestNotification, systemNotifier, type NotifyPermission } from '@/notify'
import { messageOf } from '@/screens/names'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { usePrefs } from '@/state/prefs'
import { Banner, Button, haptic, ListSection, ToggleRow } from '@/ui'

/**
 * Settings > Notifications (the desktop's `SettingsNotifications`): hear about a chat while you are in another app. iOS
 * asks for the permission once (Android 13 and later at most twice); the answer is final until it is changed in the
 * system's settings.
 */
export default function NotificationsSettings() {
  const tr = useT()
  const notify = usePrefs(s => s.notify)
  const set = usePrefs(s => s.setNotify)
  const [permission, setPermission] = useState<NotifyPermission>('undetermined')
  const [testing, setTesting] = useState(false)
  const [tested, setTested] = useState<{ error: string | null } | null>(null)
  const system = systemNotifier.kind === 'system'

  // The answer can change in the system's settings while Mango is away: look again when this screen is shown.
  useFocusEffect(useCallback(() => { void systemNotifier.permission().then(setPermission) }, []))

  const toggle = async (on: boolean) => {
    if (on && system) {
      const answer = permission === 'denied' ? 'denied' : await systemNotifier.request()
      setPermission(answer)
      // Refused: stay off, and the banner says where to change it.
      if (answer !== 'granted') return
    }
    set('enabled', on)
  }

  const test = async () => {
    setTesting(true)
    setTested(null)
    try {
      await sendTestNotification(notify.sound)
      haptic('success')
      setTested({ error: null })
    } catch (e) {
      setTested({ error: messageOf(e) || tr('notifications.testFailed') })
    } finally {
      setTesting(false)
    }
  }

  const blocked = system && permission === 'denied'
  const off = !notify.enabled || blocked

  return (
    <SettingsPage id="notifications">
      {blocked
        ? (
            <Banner
              tone="error"
              title={tr('m.device.notifyOff')}
              message={tr(notifyOffKey(Platform.OS))}
              action={<Button label={tr('m.device.openSettings')} size="sm" onPress={() => { void Linking.openSettings() }} />}
            />
          )
        : null}

      <ListSection footer={tr('m.device.awake', { system: deviceWords(Platform.OS).system })}>
        <ToggleRow title={tr('settings.nav.notifications')} subtitle={tr('m.device.notifyHint')} value={!off} onChange={(v) => { void toggle(v) }} />
      </ListSection>

      <ListSection title={tr('notifications.when')}>
        <ToggleRow title={tr('notifications.needsYou')} subtitle={tr('notifications.needsYouHint')} disabled={off} value={notify.needsYou} onChange={v => set('needsYou', v)} />
        <ToggleRow title={tr('notifications.done')} disabled={off} value={notify.done} onChange={v => set('done', v)} />
        <ToggleRow title={tr('notifications.failed')} subtitle={tr('notifications.failedHint')} disabled={off} value={notify.failed} onChange={v => set('failed', v)} />
      </ListSection>

      <ListSection
        title={tr('notifications.how')}
        aside={<Button label={tr('notifications.testSend')} size="sm" variant="ghost" edge="end" loading={testing} disabled={off || !system} onPress={() => { void test() }} />}
        footer={tested && !tested.error ? tr('notifications.testSent') : undefined}
      >
        <ToggleRow title={tr('notifications.preview')} subtitle={tr('m.device.previewHint')} disabled={off} value={notify.preview} onChange={v => set('preview', v)} />
        <ToggleRow title={tr('notifications.sound')} disabled={off} value={notify.sound} onChange={v => set('sound', v)} />
      </ListSection>
      {tested?.error ? <Banner tone="error" title={tr('notifications.testFailed')} message={tested.error} /> : null}

      {system ? null : <Banner title={tr('shell.usage.simulated')} message={tr('m.device.simulatedNotify')} />}
    </SettingsPage>
  )
}
