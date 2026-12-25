import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { t } from '@/i18n'
import { usePrefs } from '@/state/prefs'
import type { NotifyPermission, SystemNotifier } from './types'

// A notification only reaches the handler while Mango is in front: `notify()` already decided that
// is wanted (the Try it button), so show it, with the sound it asked for.
Notifications.setNotificationHandler({
  handleNotification: async n => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: !!n.request.content.sound,
    shouldSetBadge: false,
  }),
})

const asPermission = (p: Notifications.NotificationPermissionsStatus): NotifyPermission =>
  p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    ? 'granted'
    : p.canAskAgain ? 'undetermined' : 'denied'

/**
 * Android shows a notification through a channel, whose sound is fixed once made (and the person's
 * to change in the system's settings), so Settings' "Play a sound" picks one of two. Android 13 and
 * later only asks for the permission once a channel exists, so they are made before anything else.
 * High importance: a banner, as iOS shows it. Setting a channel again under its id changes only its
 * name and description, which is how they follow the language.
 */
const CHANNEL = { sound: 'chats', quiet: 'chats-quiet' } as const
let channels: { said: string; made: Promise<unknown> } | null = null
function ensureChannels(): Promise<unknown> {
  if (Platform.OS !== 'android') return Promise.resolve()
  const words = {
    sound: { name: t('m.device.channel'), description: t('m.device.channelHint') },
    quiet: { name: t('m.device.channelQuiet'), description: t('m.device.channelQuietHint', { sound: t('notifications.sound') }) },
  }
  const said = JSON.stringify(words)
  if (channels?.said === said) return channels.made
  const mine = {
    said,
    // After the ones still being made in another language, which would otherwise have the last word.
    made: (channels?.made.catch(() => {}) ?? Promise.resolve()).then(() => Promise.all([
      Notifications.setNotificationChannelAsync(CHANNEL.sound, {
        ...words.sound,
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
      }),
      Notifications.setNotificationChannelAsync(CHANNEL.quiet, {
        ...words.quiet,
        importance: Notifications.AndroidImportance.HIGH,
        sound: null,
        enableVibrate: false,
      }),
    ])).catch((e: unknown) => {
      if (channels === mine) channels = null
      throw e
    }),
  }
  channels = mine
  return mine.made
}

// The system's settings list the channels: another language picked in Mango shows there at once.
usePrefs.subscribe((now, before) => {
  if (now.locale !== before.locale) ensureChannels().catch(() => { /* made again before the next notification */ })
})

export const systemNotifier: SystemNotifier = {
  kind: 'system',
  async permission() {
    await ensureChannels().catch(() => {})
    return asPermission(await Notifications.getPermissionsAsync())
  },
  async request() {
    await ensureChannels().catch(() => {})
    const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } })
    return p.granted ? 'granted' : 'denied'
  },
  async show(n) {
    await ensureChannels()
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, sound: n.sound, data: n.threadId ? { threadId: n.threadId } : {} },
      trigger: Platform.OS === 'android' ? { channelId: n.sound ? CHANNEL.sound : CHANNEL.quiet } : null,
    })
  },
}
