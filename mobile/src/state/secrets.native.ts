import { deleteItemAsync, getItemAsync, setItemAsync, WHEN_UNLOCKED_THIS_DEVICE_ONLY } from 'expo-secure-store'
import type { Secrets } from './secrets'

/** Short secrets beside the SSH keys: in the iOS Keychain, on Android sealed by a Keystore key. Never in a backup, never on another device. */
const options = { keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY, keychainService: 'mango.server' }

export const secrets: Secrets = {
  get: name => getItemAsync(name, options),
  set: (name, value) => setItemAsync(name, value, options),
  remove: name => deleteItemAsync(name, options),
}
