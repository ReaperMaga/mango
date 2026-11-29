import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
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
 * High importance: a banner, as iOS shows it.
 */
const CHANNEL = { sound: 'chats', quiet: 'chats-quiet' } as const
let channels: Promise<unknown> | null = null
function ensureChannels(): Promise<unknown> {
  if (Platform.OS !== 'android') return Promise.resolve()
  channels ??= Promise.all([
    Notifications.setNotificationChannelAsync(CHANNEL.sound, {
      name: 'Chats',
      description: 'A chat needs you, finishes or fails.',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    }),
    Notifications.setNotificationChannelAsync(CHANNEL.quiet, {
      name: 'Chats without sound',
      description: 'The same, when Play a sound is off in Mango.',
      importance: Notifications.AndroidImportance.HIGH,
      sound: null,
      enableVibrate: false,
    }),
  ]).catch((e: unknown) => {
    channels = null
    throw e
  })
  return channels
}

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
