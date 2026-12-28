<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatTag } from '../i18n/language.ts'
import type { Kind } from '../model.ts'
import { kindOf } from '../store/kinds.ts'
import type { Contents } from '../store/index.ts'
import { strings } from '../strings.ts'
import Icon from '../ui/Icon.vue'
import { KIND_ICON, KINDS } from './words.ts'

/** Which kinds of files show, with how many there are of each. Stays open: one often wants two of them. */
const props = defineProps<{ contents: Contents; kinds: readonly Kind[] }>()
const emit = defineEmits<{ change: [kinds: Kind[]] }>()
const root = ref<HTMLElement | null>(null)

const counts = computed(() => {
  const n: Record<Kind, number> = { model: 0, image: 0, audio: 0, video: 0, text: 0, package: 0, other: 0 }
  for (const e of props.contents.all()) if (e.kind === 'file') n[kindOf(e.name)]++
  return n
})
const toggle = (k: Kind) => emit('change', props.kinds.includes(k) ? props.kinds.filter(x => x !== k) : [...props.kinds, k])
function onKey(e: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!by) return
  e.preventDefault()
  const all = [...root.value!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
  all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus()
}
</script>

<template>
  <div ref="root" role="group" :aria-label="strings.filter" @keydown="onKey">
    <button v-for="k in KINDS" :key="k" type="button" class="pop-row ab-kinds__row" role="checkbox" :aria-checked="kinds.includes(k)" @click="toggle(k)">
      <span class="pop-ic"><Icon :name="KIND_ICON[k]" /></span>
      <span class="pop-label">{{ strings.kinds[k] }}</span>
      <span class="pop-aside tabular">{{ counts[k].toLocaleString(formatTag()) }}</span>
      <span class="pop-check"><Icon v-if="kinds.includes(k)" name="check" /></span>
    </button>
    <div class="pop-foot">
      <button type="button" class="pop-row ab-kinds__row" :disabled="!kinds.length" @click="emit('change', [])"><span class="pop-label">{{ strings.allKinds }}</span></button>
    </div>
  </div>
</template>

<style scoped>
.ab-kinds__row:not(:disabled):hover { background: var(--bg-active); }
.ab-kinds__row:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
</style>
