<script setup lang="ts">
import { computed } from 'vue'
import { usePlanner } from '../context.ts'
import { shell } from './strings.ts'

/** Whether a new collection belongs to the project or shows everywhere. Nothing to choose without a project. */
const model = defineModel<'project' | 'everywhere'>({ required: true })
const { store, mango } = usePlanner()
const { Segmented } = mango.ui.components
const choices = computed(() => [{ value: 'project', label: shell.thisProject }, { value: 'everywhere', label: shell.everywhere }])
</script>

<template>
  <component :is="Segmented" v-if="store.projectPath.value" v-model="model" :options="choices" :label="shell.scope" />
</template>
