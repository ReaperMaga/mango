<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { registerTerminalSlot } from '~/composables/useTerminalDrag'
import { parseTerminalTab } from '~/utils/terminalTabs'

/**
 * A terminal shown as a tab in the main area. The xterm itself stays owned by TerminalPanel, which
 * teleports it into `host` while this pane shows it: the shell and its scrollback never restart.
 * Its tab names it (shell and folder on hover), so the pane has no header of its own.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()

const terminalId = computed(() => parseTerminalTab(props.tabId)?.terminalId ?? '')
const tab = computed(() => ws.terminalTabs.find(x => x.id === terminalId.value) ?? null)

const host = ref<HTMLElement | null>(null)
watch([terminalId, host], ([id, el], _old, onCleanup) => {
  if (id && el) onCleanup(registerTerminalSlot(id, el))
}, { immediate: true })
</script>

<template>
  <section class="tp" :aria-label="tab ? t('terminal.named', { title: tab.title }) : t('terminal.label')">
    <Teleport defer :to="`#ca-pane-tools-${paneId}`">
      <UiIconButton :label="t('terminal.moveToPanel')" :disabled="!tab" @click="tab && ws.moveTerminalToPanel(tab.id)"><ArrowDownToLine /></UiIconButton>
    </Teleport>
    <div ref="host" class="tp__body" />
  </section>
</template>

<style scoped>
.tp { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.tp__body { position: relative; flex: 1; min-height: 0; }
</style>
