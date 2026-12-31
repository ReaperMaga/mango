<script setup lang="ts">
import type { Do } from '~/slices/view'
import type { Said } from '~/slices/words'

/** A sentence with its command set as code, and with the words in it that lead somewhere. Everything in it is shown as text. */
defineProps<{ said: Said }>()
defineEmits<{ go: [does: Do] }>()
</script>

<template>
  <span><template v-for="(p, i) in said" :key="i"><template v-if="typeof p === 'string'">{{ p }}</template><code v-else-if="'code' in p">{{ p.code }}</code><button v-else type="button" class="st__l" @click="$emit('go', p.does)">{{ p.link }}</button></template></span>
</template>

<style scoped>
.st__l { display: inline; text-align: inherit; text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.st__l:hover { color: var(--fg); text-decoration-color: currentColor; }
</style>
