<script setup lang="ts">
import { Check, Plus, LayoutDashboard, RotateCcw } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useWindows } from '~/stores/windows'
import { WIDGETS, workbenchOf } from '~/utils/workbench'
import SettingsSegmented from './settings/SettingsSegmented.vue'

const ws = useWorkspace()
const win = useWindows()
const { t } = useI18n()
const bar = ref<HTMLElement>()
const draft = computed(() => ws.layoutDraft)
const parts = ['sidebar', 'tools', 'strip'] as const
const sides = computed(() => [
  { value: 'left' as const, label: t('appearance.builder.left') },
  { value: 'right' as const, label: t('appearance.builder.right') },
])
const ends = computed(() => [
  { value: 'top' as const, label: t('appearance.builder.top') },
  { value: 'bottom' as const, label: t('appearance.builder.bottom') },
])

useOverlay(() => true)
function cancel(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  ws.layoutDraft = null
}
onMounted(() => {
  window.addEventListener('keydown', cancel, true)
  bar.value?.querySelector<HTMLInputElement>('input:checked')?.focus()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', cancel, true)
  ws.layoutDraft = null
})

function save() {
  if (!draft.value) return
  ws.workbench = workbenchOf(draft.value)
  ws.layoutDraft = null
  ws.persist()
}
</script>

<template>
  <section v-if="draft" ref="bar" class="builder" :aria-label="t('appearance.builder.title')">
    <header>
      <LayoutDashboard aria-hidden="true" />
      <strong>{{ t('appearance.builder.title') }}</strong>
      <span>{{ t('appearance.builder.guide') }}</span>
      <UiButton variant="ghost" size="sm" @click="ws.layoutDraft = workbenchOf()">
        <RotateCcw />{{ t('appearance.builder.reset') }}
      </UiButton>
      <UiButton size="sm" kbd="Esc" @click="ws.layoutDraft = null">{{ t('appearance.builder.cancel') }}</UiButton>
      <UiButton size="sm" variant="primary" @click="save">{{ t('appearance.builder.save') }}</UiButton>
    </header>
    <div class="builder__controls">
      <template v-for="part in parts" :key="part">
        <div v-if="part !== 'sidebar' || win.spec.kind !== 'chat'">
          {{ t(`appearance.builder.${part}`) }}
          <SettingsSegmented v-model="draft[part]" :options="sides" :label="t(`appearance.builder.${part}`)" />
        </div>
      </template>
      <div>
        {{ t('appearance.builder.dock') }}
        <SettingsSegmented v-model="draft.dock" :options="ends" :label="t('appearance.builder.dock')" />
      </div>
    </div>
    <div class="builder__widgets" role="group" :aria-label="t('appearance.builder.statusBar')">
      <strong>{{ t('appearance.builder.statusBar') }}</strong>
      <button
        v-for="id in WIDGETS"
        :key="id"
        type="button"
        :aria-pressed="draft.widgets.includes(id)"
        @click="draft.widgets = draft.widgets.includes(id) ? draft.widgets.filter(w => w !== id) : [...draft.widgets, id]"
      >
        <component :is="draft.widgets.includes(id) ? Check : Plus" aria-hidden="true" />
        {{ t(`appearance.builder.${id}`) }}
      </button>
      <SettingsSegmented v-if="draft.widgets.length" v-model="draft.statusBar" :options="ends" :label="t('appearance.builder.statusBar')" />
    </div>
  </section>
</template>

<style scoped>
.builder__widgets {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin-top: var(--space-2);
  min-height: 30px;
}
.builder__widgets strong { margin-right: var(--space-2); font-weight: 500; }
.builder__widgets button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 0 var(--space-2);
  height: 26px;
  color: var(--fg-subtle);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
}
.builder__widgets button:hover { background: var(--bg-hover); color: var(--fg); }
.builder__widgets button[aria-pressed="true"] { color: var(--accent-ink); border-color: var(--accent-line); }
.builder__widgets svg { width: 14px; height: 14px; }
.builder__widgets :deep(.seg) { margin-left: auto; }
.builder {
  order: -2;
  background: var(--bg-panel);
  border-block: 1px solid var(--line);
  padding: var(--space-2) var(--space-4);
  margin-bottom: var(--island-gap);
  font-size: var(--text-sm);
}
header, .builder__controls, .builder__controls > div {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
header > svg { width: 16px; height: 16px; color: var(--accent-ink); }
header span { flex: 1; color: var(--fg-subtle); }
.builder__controls {
  margin-top: var(--space-2);
  justify-content: space-between;
  flex-wrap: wrap;
  max-width: 1200px;
}
.builder__controls > div { font-weight: 500; }
@media (max-width: 1199px) {
  .builder__controls > div { flex-direction: column; align-items: start; gap: var(--space-1); }
}
</style>
