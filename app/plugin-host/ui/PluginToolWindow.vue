<script setup lang="ts">
import PluginViewHost from '~/components/plugins/PluginViewHost.vue'
import type { Owned } from '~/plugin-host/registry'
import type { PluginToolWindow, ToolWindowContext } from '~/plugin-host/types'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'

/**
 * A plugin's tool window: only its body, for its tab and the way to close it are in the panel's bar (AppToolPanel).
 * A window whose plugin is not running (turned off, failed, not loaded yet) says so instead of showing another tool.
 */
const props = defineProps<{ win: Owned<PluginToolWindow> | null }>()
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const runtime = usePluginRuntime()

const ctx = computed<ToolWindowContext>(() => ({
  projectPath: threads.workdir ?? ws.activeProjectPath,
  close: () => ws.closeTool(),
}))
</script>

<template>
  <div class="m-tool">
    <div v-if="props.win" class="ptw m-scroll">
      <PluginViewHost :view="props.win.view" :ctx="ctx" :plugin-id="props.win.pluginId" />
    </div>
    <div v-else-if="runtime.ready" class="m-tool__b"><p class="m-note">{{ t('plugins.view.toolGone') }}</p></div>
  </div>
</template>

<style scoped>
/* The view brings its own edges: windows of any plugin were made for a bare one. */
.ptw { flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: auto; }
</style>
