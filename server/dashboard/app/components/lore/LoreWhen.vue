<script setup lang="ts">
import { fullDateTime, longAgo, useNow } from '~/utils/time'

/** How long ago, the full date on demand. */
defineProps<{ at: number }>()
const now = useNow()
</script>

<template>
  <time :datetime="new Date(at).toISOString()" :title="fullDateTime(at)">{{ longAgo(at, now) }}</time>
</template>
