<script setup lang="ts">
import { CircleDashed, X } from 'lucide-vue-next'
import { useWorkspace, isForgeTool, type ForgeTool } from '~/stores/workspace'
import { useForgeTools } from '~/composables/useForgeTools'

/**
 * The forge window: the project's pull requests (GitLab: merge requests), releases and workflow runs
 * (GitLab: pipelines), chosen in one row at its top. Each is still its own tool view (`links`,
 * `releases`, `actions`), so shortcuts, the palette and plugins open the window at one of them;
 * switching is `ws.openTool`. A Unity VCS workspace has only its code reviews, so there is no choice.
 */

const { t } = useI18n()
const ws = useWorkspace()
const tools = useForgeTools()
const current = computed<ForgeTool>({
  get: () => (isForgeTool(ws.toolPanel) ? ws.toolPanel : 'links'),
  set: id => ws.openTool(id),
})

/** A release building or a workflow running (a ring), or one failed (a cross), before the word. */
const Running = () => h(CircleDashed, { class: 'is-run' })
const Failed = () => h(X, { class: 'is-fail' })
const options = computed(() => tools.tabs.value.map(tab => ({
  value: tab.id,
  label: tab.label,
  icon: tab.mark === 'running' ? Running : tab.mark === 'failed' ? Failed : undefined,
  title: `${tab.count ? t('shell.tools.linkedItems', { label: tab.label }, tab.count) : tab.markWords ? `${tab.label}: ${tab.markWords}` : tab.label}${tab.keys ? ` (${tab.keys})` : ''}`,
})))
</script>

<template>
  <div class="m-tool">
    <div v-if="options.length > 1" class="fw__seg">
      <UiSegmented v-model="current" :options="options" :label="tools.title.value" />
    </div>
    <LinksPanel v-if="current === 'links'" />
    <ReleasesPanel v-else-if="current === 'releases'" />
    <ActionsPanel v-else />
  </div>
</template>

<style scoped>
.fw__seg { flex: none; padding: 8px 8px 0; container-type: inline-size; }
/* Narrow: the marks draw in, so that every name still fits. */
@container (max-width: 320px) {
  .fw__seg :deep(.seg__opt) { flex: 1 1 auto; }
  .fw__seg :deep(.seg__face) { gap: 4px; padding-inline: 6px; }
  .fw__seg :deep(.seg__face svg) { width: 14px; height: 14px; }
}
</style>
