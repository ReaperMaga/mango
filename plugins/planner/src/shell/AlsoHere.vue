<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../context.ts'
import PeopleStack from '../ui/PeopleStack.vue'
import { everyone, othersAt } from './presence.ts'
import { shell } from './strings.ts'

/** The others who have the same page open; with `itemId`, the same item. Nothing while there is nobody. */
const props = defineProps<{ collectionId: string; itemId?: string }>()
const { server } = usePlanner()
const people = computed(() => othersAt(everyone(server?.present.value ?? null, server?.people.value ?? null), props.collectionId, props.itemId))
</script>

<template>
  <PeopleStack :people="people" :label="shell.connection.alsoHere(people.map(p => p.name).join(', '))" />
</template>
