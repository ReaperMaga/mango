<script lang="ts">
import type { Color } from '../model.ts'

export interface PickRow { id: string; label: string; icon?: string; color?: Color; checked?: boolean }
</script>

<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { colorVar } from './colors.ts'
import Icon from './Icon.vue'
import Popover from './Popover.vue'

/** A short list to pick one of, also inside a dialog (where Mango's own menu would share its Escape). */
const props = defineProps<{ rows: readonly PickRow[]; anchor: HTMLElement | { x: number; y: number }; label: string; heading?: string; width?: number }>()
const emit = defineEmits<{ close: []; pick: [id: string] }>()

const active = ref(Math.max(0, props.rows.findIndex(r => r.checked)))
const list = ref<HTMLElement | null>(null)
const reveal = () => void nextTick(() => list.value?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }))
onMounted(reveal)

function pick(id: string | undefined) {
  if (id === undefined) return
  emit('close')
  emit('pick', id)
}
function onKey(e: KeyboardEvent) {
  const n = props.rows.length
  if (!n) return
  if (e.key === 'ArrowDown') active.value = (active.value + 1) % n
  else if (e.key === 'ArrowUp') active.value = (active.value - 1 + n) % n
  else if (e.key === 'Home') active.value = 0
  else if (e.key === 'End') active.value = n - 1
  else if (e.key === 'Enter' || e.key === ' ') pick(props.rows[active.value]?.id)
  else if (e.key === 'Tab') emit('close')
  else return
  e.preventDefault()
  reveal()
}
</script>

<template>
  <Popover :anchor="anchor" :width="width ?? 220" :label="label" @close="emit('close')">
    <div ref="list" class="pl-pick" role="listbox" :aria-label="heading ?? label" tabindex="0" data-autofocus :aria-activedescendant="rows[active] ? `pl-pick-${rows[active]!.id}` : undefined" @keydown="onKey">
      <p v-if="heading" class="pl-pick__head">{{ heading }}</p>
      <div
        v-for="(r, i) in rows"
        :id="`pl-pick-${r.id}`"
        :key="r.id"
        class="pop-row"
        :class="{ 'is-active': i === active }"
        role="option"
        :aria-selected="!!r.checked"
        @pointermove="active = i"
        @click="pick(r.id)"
      >
        <span v-if="r.color" class="pop-ic"><span class="pl-pick__dot" :style="{ background: colorVar(r.color).dot }" aria-hidden="true" /></span>
        <span v-else-if="r.icon" class="pop-ic"><Icon :name="r.icon" /></span>
        <span class="pop-label">{{ r.label }}</span>
        <span v-if="r.checked" class="pop-check"><Icon name="check" /></span>
      </div>
    </div>
  </Popover>
</template>

<style scoped>
.pl-pick:focus-visible { outline: none; }
.pl-pick__head { margin: 0; padding: 4px 8px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); overflow-wrap: anywhere; }
.pl-pick__dot { width: 8px; height: 8px; border-radius: 50%; }
.pop-row { cursor: pointer; }
</style>
