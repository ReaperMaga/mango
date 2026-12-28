import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** How wide an element is, for what folds away in a narrow tab. */
export function useWidth(el: Ref<HTMLElement | null>): Ref<number> {
  const width = ref(1000)
  let sizes: ResizeObserver | null = null
  onMounted(() => {
    if (!el.value) return
    width.value = el.value.clientWidth
    sizes = new ResizeObserver(() => { width.value = el.value?.clientWidth ?? width.value })
    sizes.observe(el.value)
  })
  onBeforeUnmount(() => sizes?.disconnect())
  return width
}
