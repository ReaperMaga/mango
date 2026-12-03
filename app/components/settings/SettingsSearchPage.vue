<script setup lang="ts">
import { OPEN_PAGE } from '~/composables/settingsSearch'

/** Around one page in the settings search results: its title there leads to the page itself. */
const emit = defineEmits<{ open: [] }>()
provide(OPEN_PAGE, () => emit('open'))
</script>

<template>
  <slot />
</template>
