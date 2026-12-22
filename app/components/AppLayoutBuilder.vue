<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useWindows } from '~/stores/windows'
import { WIDGETS, workbenchOf } from '~/utils/workbench'

const ws = useWorkspace()
const win = useWindows()
const { t } = useI18n()
const bar = ref<HTMLElement>()
const draft = computed(() => ws.layoutDraft)
/** A window on one chat has no sidebar to move. */
const shownParts = computed(() => (win.spec.kind === 'chat' ? ['tools'] as const : ['sidebar', 'tools'] as const))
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
      <h2>{{ t('appearance.builder.title') }}</h2>
      <p>{{ t('appearance.builder.guide') }}</p>
      <UiButton variant="ghost" @click="ws.layoutDraft = workbenchOf()">{{ t('appearance.builder.reset') }}</UiButton>
      <UiButton kbd="Esc" @click="ws.layoutDraft = null">{{ t('appearance.builder.cancel') }}</UiButton>
      <UiButton variant="primary" @click="save">{{ t('appearance.builder.save') }}</UiButton>
    </header>
    <div class="builder__parts">
      <UiField v-for="part in shownParts" :key="part" :label="t(`appearance.builder.${part}`)">
        <UiSegmented v-model="draft[part]" :options="sides" :label="t(`appearance.builder.${part}`)" />
      </UiField>
      <UiField :label="t('appearance.builder.dock')">
        <UiSegmented v-model="draft.dock" :options="ends" :label="t('appearance.builder.dock')" />
      </UiField>
      <UiField v-if="draft.widgets.length" :label="t('appearance.builder.statusBar')">
        <UiSegmented v-model="draft.statusBar" :options="ends" :label="t('appearance.builder.statusBar')" />
      </UiField>
      <UiField :label="t('appearance.builder.shows')">
        <div class="builder__widgets" role="group" :aria-label="t('appearance.builder.shows')">
          <UiCheckbox v-for="id in WIDGETS" :key="id" v-model="draft.widgets" :value="id" :label="t(`appearance.builder.${id}`)" />
        </div>
      </UiField>
    </div>
  </section>
</template>

<style scoped>
/* Between the title bar and the sheet, on the ground: what it changes is right under it. */
.builder { order: -2; flex: none; display: grid; gap: 12px; padding: 4px 16px 16px; }
header { display: flex; align-items: center; gap: 8px; }
h2 { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
p { flex: 1; min-width: 0; margin: 0; color: var(--fg-muted); }
.builder__parts { display: flex; flex-wrap: wrap; gap: 12px 24px; }
.builder__parts > * { flex: none; width: auto; }
.builder__widgets { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; min-height: var(--h-ctl); }
</style>
