<script setup lang="ts">
import type { OnTaken } from '../store/index.ts'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'

/** Names that are taken where files are added to: one question for all of them. */
defineProps<{ names: string[] | null; of: number }>()
const emit = defineEmits<{ answer: [answer: OnTaken | null] }>()
const { Dialog, Button } = useHost().components
const SHOWN = 6
</script>

<template>
  <component :is="Dialog" :open="names !== null" :title="strings.takenTitle(names?.length ?? 1)" :width="480" @close="emit('answer', null)">
    <template v-if="names">
      <ul class="ab-taken">
        <li v-for="n in names.slice(0, SHOWN)" :key="n" class="m-cut" :title="n">{{ n }}</li>
        <li v-if="names.length > SHOWN" class="m-quiet">{{ strings.takenMore(names.length - SHOWN) }}</li>
      </ul>
      <p v-if="of > names.length" class="ab-taken__rest">{{ strings.takenBody(names.length, of) }}</p>
    </template>
    <template #footer>
      <component :is="Button" @click="emit('answer', 'skip')">{{ strings.skip }}</component>
      <component :is="Button" @click="emit('answer', 'replace')">{{ strings.replace }}</component>
      <component :is="Button" variant="primary" data-autofocus @click="emit('answer', 'number')">{{ strings.keepBoth }}</component>
    </template>
  </component>
</template>

<style scoped>
.ab-taken { margin: 0; padding: 0; list-style: none; color: var(--fg); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-taken__rest { margin: 12px 0 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); }
</style>
