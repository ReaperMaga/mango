<script setup lang="ts">
import { computed } from 'vue'
import { colorVar } from './colors.ts'
import { personColor, personInitial, type PersonView } from './people.ts'

/** The first letter of someone's name on their colour. Beside a name, or alone with the name as its tooltip. */
const props = defineProps<{ person: PersonView }>()
const colors = computed(() => colorVar(personColor(props.person.id)))
</script>

<template>
  <span class="pl-avatar" aria-hidden="true" :style="{ background: colors.strong, color: colors.fg }">{{ person.unknown ? '?' : personInitial(person.name) }}</span>
</template>

<style scoped>
.pl-avatar { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; font-size: var(--text-2xs); line-height: 1; font-weight: var(--strong); user-select: none; }
</style>
