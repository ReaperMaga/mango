import { onMounted, ref, watch, type Ref } from 'vue'

/** A dialog that is there with `open` set from the start opens a moment later: only then does Mango's dialog take the focus. */
export function useShown(open: () => boolean): Readonly<Ref<boolean>> {
  const shown = ref(false)
  onMounted(() => watch(open, (now) => { shown.value = now }, { immediate: true }))
  return shown
}
