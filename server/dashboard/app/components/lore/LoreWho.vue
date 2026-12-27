<script setup lang="ts">
import type { LorePerson } from '@/api/types'
import { personName } from '@/utils/loreText'

/** Who did something: a name, the handle on demand. */
defineProps<{ person: LorePerson }>()
</script>

<template>
  <span :title="person.name ? `${person.name} (@${person.handle})` : person.handle">{{ personName(person) }}</span>
</template>
