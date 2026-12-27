import { computed, onBeforeUnmount, shallowRef, watch, type ComputedRef } from 'vue'
import type { Entry, Info } from '../model.ts'
import type { Thumb } from '../store/index.ts'
import { useSession } from './session.ts'

/** The picture of the file a tile shows now. Asks for the next one before it lets go of the last, so the same one never blinks. */
export function useThumb(key: () => string, entry: () => Entry): { url: ComputedRef<string | null>; info: ComputedRef<Info | null> } {
  const { store } = useSession()
  const thumb = shallowRef<Thumb | null>(null)
  watch([key, () => entry().id, () => entry().version, () => entry().look], () => {
    const before = thumb.value
    thumb.value = store.thumbs.ask(key(), entry())
    before?.release()
  }, { immediate: true })
  onBeforeUnmount(() => thumb.value?.release())
  return { url: computed(() => thumb.value?.url.value ?? null), info: computed(() => entry().info ?? thumb.value?.info.value ?? null) }
}
