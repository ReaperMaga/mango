<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useToolWindows } from '~/composables/useToolWindows'

/**
 * While the tool window is closed, the way back to it: the project's own tools as buttons at the end of the last
 * pane's bar, after a separator. Draws nothing while the tool window is open (its tabs are there then).
 */
const ws = useWorkspace()
const { tools } = useToolWindows()
const pinned = computed(() => tools.value.filter(x => x.pinned))
</script>

<template>
  <template v-if="!ws.toolPanel && !ws.focusMode && pinned.length">
    <span class="m-bar__sep" aria-hidden="true" />
    <UiIconButton v-for="tool in pinned" :key="tool.key" :label="tool.aria" :title="tool.title" :count="tool.count" @click="tool.open()">
      <component :is="tool.icon" />
    </UiIconButton>
  </template>
</template>
