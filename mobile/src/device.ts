import type { Key } from '@/i18n'

/**
 * How Mango names the device it runs on. Pure: callers pass `Platform.OS`, and get names that are the same in every
 * language or the keys of whole sentences (`m.device`), never words to build one from: "this iPhone" and "this phone"
 * are bent differently in German and Russian. The web preview speaks as the iPhone where it describes the phone.
 */
export interface DeviceWords {
  /** Which kind of phone, as `voice/transcript.ts` looks its words up. */
  device: 'iPhone' | 'phone'
  /** The system by its name. */
  system: 'iOS' | 'Android'
}

const IOS: DeviceWords = { device: 'iPhone', system: 'iOS' }
const ANDROID: DeviceWords = { device: 'phone', system: 'Android' }

export const deviceWords = (os: string): DeviceWords => (os === 'android' ? ANDROID : IOS)

/** Where a refused notification permission is given again. */
export const notifyOffKey = (os: string): Key => (os === 'android' ? 'm.device.notifyOffAndroid' : 'm.device.notifyOffIos')

/** Where speech becomes text, in a few words and in a sentence about where recordings go. */
export interface Recognition { place: Key; note: Key }

/** `kind` and `onDevice` are the voice engine's. */
export function recognition(kind: 'device' | 'browser' | 'simulated' | 'none', os: string, onDevice: boolean): Recognition {
  switch (kind) {
    case 'device':
      if (os === 'android') {
        return onDevice
          ? { place: 'm.device.onPhone', note: 'm.device.onPhoneNote' }
          : { place: 'm.device.onService', note: 'm.device.onServiceNote' }
      }
      return onDevice
        ? { place: 'm.device.onIphone', note: 'm.device.onIphoneNote' }
        : { place: 'm.device.onApple', note: 'm.device.onAppleNote' }
    case 'browser': return { place: 'm.device.onBrowser', note: 'm.device.onBrowserNote' }
    case 'simulated': return { place: 'shell.usage.simulated', note: 'm.device.simulatedVoice' }
    case 'none': return { place: 'm.device.noRecognizer', note: 'm.device.noRecognizerNote' }
  }
}
