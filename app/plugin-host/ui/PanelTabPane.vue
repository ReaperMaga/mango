<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next'
import { parsePanelEditorTab } from '~/plugin-host/ids'
import { findPanelTab } from '~/composables/panelTabs'
import { registerTerminalSlot } from '~/composables/useTerminalDrag'
import { useWorkspace } from '~/stores/workspace'

/**
 * A panel tab (the Git log, or a plugin's from `ui.panelTabs`) moved into the main area. Like a terminal's pane, it only gives
 * the view a place: TerminalPanel keeps the view and teleports it into `host` while this pane
 * shows it, so moving the tab between the panel and the main area keeps its state. Its tab names it.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()
const { t } = useI18n()
const ws = useWorkspace()

const ref_ = computed(() => parsePanelEditorTab(props.tabId)?.ref ?? '')
const tab = computed(() => findPanelTab(ref_.value))

const host = ref<HTMLElement | null>(null)
watch([ref_, host], ([id, el], _old, onCleanup) => {
  if (id && el) onCleanup(registerTerminalSlot(id, el))
}, { immediate: true })
</script>

<template>
  <section class="pnp" :aria-label="tab?.title ?? t('plugins.view.panelTab')">
    <Teleport defer :to="`#ca-pane-tools-${paneId}`">
      <UiIconButton :label="t('plugins.view.moveToPanel')" :disabled="!tab" @click="ws.movePanelTabToPanel(ref_)"><ArrowDownToLine /></UiIconButton>
    </Teleport>
    <div ref="host" class="pnp__body" />
  </section>
</template>

<style scoped>
.pnp { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.pnp__body { position: relative; flex: 1; min-height: 0; }
</style>
