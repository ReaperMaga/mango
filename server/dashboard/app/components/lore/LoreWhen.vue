<script setup lang="ts">
import { momentOf } from '@/utils/loreText'
import { fullDateTime, longAgo, useNow } from '~/utils/time'

/** How long ago, the full date on demand. */
const props = defineProps<{ at: number }>()
const when = computed(() => momentOf(props.at))
const now = useNow()
</script>

<template>
  <time :datetime="new Date(when).toISOString()" :title="fullDateTime(when)">{{ longAgo(when, now) }}</time>
</template>
