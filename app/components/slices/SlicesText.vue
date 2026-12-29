<script setup lang="ts">
import type { Said } from '~/slices/words'

/** A sentence with its command set as code. Everything in it is shown as text. */
defineProps<{ said: Said }>()
</script>

<template>
  <span><template v-for="(p, i) in said" :key="i"><template v-if="typeof p === 'string'">{{ p }}</template><code v-else>{{ p.code }}</code></template></span>
</template>
