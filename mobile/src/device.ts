/**
 * How Mango names the device it runs on, for words the person reads ("this iPhone", "Android
 * Settings"). Pure: callers pass `Platform.OS`. iOS keeps the wording the app always had; the web
 * preview speaks as the iPhone where it describes the phone.
 */
export interface DeviceWords {
  /** After "this" or "the": iPhone, phone. */
  device: string
  /** The system by name: iOS, Android. */
  system: string
  /** Where its settings app is, as a person would look for it. */
  settings: string
}

const IOS: DeviceWords = { device: 'iPhone', system: 'iOS', settings: 'iOS Settings' }
const ANDROID: DeviceWords = { device: 'phone', system: 'Android', settings: 'Android Settings' }

export function deviceWords(os: string): DeviceWords {
  return os === 'android' ? ANDROID : IOS
}
