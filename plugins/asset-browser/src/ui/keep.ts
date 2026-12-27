import { ref, watch, type Ref } from 'vue'
import type { AssetHost } from '../host.ts'

/** A setting that is remembered. `ok` guards against what another version stored. */
export function keep<T>(host: AssetHost, key: string, first: T, ok: (value: unknown) => boolean = v => typeof v === typeof first): Ref<T> {
  const stored = host.storage.get<T>(key)
  const value = ref(stored !== undefined && ok(stored) ? stored : first) as Ref<T>
  watch(value, v => host.storage.set(key, v))
  return value
}
