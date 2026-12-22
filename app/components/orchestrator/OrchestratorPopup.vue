<script setup lang="ts">
import { useOverlay } from '~/composables/useOverlay'

/** A small panel with fields, opened from a card of the team: on the shared floating layer, closed by Escape or a click elsewhere (not one in a list a field of it opened). */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ label: string; width?: number }>(), { width: 304 })
const { t } = useI18n()
const open = ref(false)
const anchor = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const at = ref({ left: 0, top: 0, height: 0 })
useOverlay(() => open.value)

function place() {
  const r = anchor.value?.getBoundingClientRect()
  if (!r) return
  const h = Math.min(panel.value?.scrollHeight ?? 0, innerHeight - 16)
  const below = r.bottom + 4
  at.value = {
    left: Math.max(8, Math.min(r.right - props.width, innerWidth - props.width - 8)),
    top: Math.max(8, Math.min(below, innerHeight - h - 8)), height: innerHeight - 16,
  }
}
async function toggle() {
  open.value = !open.value
  if (!open.value) return
  place()
  await nextTick()
  place()
  panel.value?.querySelector<HTMLElement>('input, button, textarea')?.focus({ preventScroll: true })
}
function close(back = true) {
  if (!open.value) return
  open.value = false
  if (back) anchor.value?.querySelector<HTMLElement>('button')?.focus()
}
function away(e: PointerEvent) {
  const el = e.target as HTMLElement
  if (open.value && !anchor.value?.contains(el) && !el.closest('.pop')) close(false)
}
function key(e: KeyboardEvent) {
  if (!open.value || e.key !== 'Escape' || document.querySelectorAll('.pop').length > 1) return
  e.stopPropagation()
  close()
}
onMounted(() => { addEventListener('pointerdown', away, true); addEventListener('keydown', key, true); addEventListener('resize', place) })
onBeforeUnmount(() => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); removeEventListener('resize', place) })
defineExpose({ toggle, close })
</script>

<template>
  <div ref="anchor" class="ppa" v-bind="$attrs"><slot :open="open" :toggle="toggle" /></div>
  <Teleport to="body">
    <div v-if="open" ref="panel" class="pop pp" role="dialog" :aria-label="label || t('common.actions.edit')" data-own-escape :style="{ left: at.left + 'px', top: at.top + 'px', width: width + 'px', maxHeight: at.height + 'px' }">
      <slot name="panel" :close="close" />
    </div>
  </Teleport>
</template>

<style scoped>
.ppa { display: grid; min-width: 0; }
.pp { position: fixed; z-index: 80; overflow-y: auto; }
</style>
