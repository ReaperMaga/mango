<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { usePlugins } from '~/stores/plugins'
import { useWorkspace } from '~/stores/workspace'
import { usePluginsView, type PluginsTab } from '~/composables/pluginsView'
import SettingsSection from './SettingsSection.vue'
import PluginsBrowse from '~/components/plugins/PluginsBrowse.vue'
import PluginsInstalled from '~/components/plugins/PluginsInstalled.vue'
import PluginDetail from '~/components/plugins/PluginDetail.vue'
import PluginAddDialog from '~/components/plugins/PluginAddDialog.vue'
import PluginsSafeMode from '~/components/plugins/PluginsSafeMode.vue'

/**
 * Settings > Plugins: Installed and Browse (the official catalog) as tabs under the header, and a plugin's
 * own page (`ws.settingsPage` = its id, with a crumb back, Alt+Left too), and the Add plugin dialog.
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()
const ws = useWorkspace()

onMounted(() => { void plugins.load() })

const tab = computed<PluginsTab>({
  get: () => view.tab ?? (plugins.installed.length ? 'installed' : 'browse'),
  set: (id) => { view.tab = id },
})
const tabs = computed(() => [
  { value: 'installed' as const, label: t('settings.plugins.installed'), count: plugins.installed.length || null },
  { value: 'browse' as const, label: t('settings.plugins.browse'), count: null },
])
const tabId = useId()
const tabEls = ref<HTMLElement[]>([])
/** Arrow keys, Home and End move between the tabs (and pick them), as tabs do. */
function onTabKey(e: KeyboardEvent, i: number) {
  const n = tabs.value.length
  const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
  if (to < 0) return
  e.preventDefault()
  tab.value = tabs.value[to]!.value
  tabEls.value[to]?.focus()
}

const detail = computed(() => ws.settingsPage)
const root = ref<HTMLElement | null>(null)

function back() {
  const was = ws.settingsPage
  ws.settingsPage = null
  void nextTick(() => {
    const row = was ? root.value?.querySelector<HTMLElement>(`[data-plugin-row="${CSS.escape(was)}"] .sitem__open`) : null
    ;(row ?? root.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus()
  })
}

/* Into a plugin and back: start at the top. */
watch(detail, async () => {
  await nextTick()
  document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
})

function onKey(e: KeyboardEvent) {
  if (!detail.value || e.defaultPrevented || view.addOpen || ws.settings !== 'plugins') return
  if (!(e.altKey && e.key === 'ArrowLeft') || e.ctrlKey || e.metaKey || e.shiftKey) return
  if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) return
  e.preventDefault()
  back()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

function add() {
  view.addLink = ''
  view.addOpen = true
}
</script>

<template>
  <div ref="root">
    <PluginDetail v-if="detail" :id="detail" :key="detail" @back="back" @removed="back">
      <PluginsSafeMode />
    </PluginDetail>

    <SettingsSection
      v-else
      :title="t('settings.nav.plugins')"
      :description="t('settings.plugins.description')"
    >
      <template #actions>
        <UiButton size="sm" @click="add"><Plus />{{ t('plugins.addFromLink') }}</UiButton>
      </template>

      <PluginsSafeMode />

      <div class="sp__tabs" role="tablist" :aria-label="t('settings.nav.plugins')">
        <button
          v-for="(o, i) in tabs"
          :id="`${tabId}-${o.value}`"
          :key="o.value"
          ref="tabEls"
          type="button"
          role="tab"
          class="sp__tab"
          :aria-selected="tab === o.value"
          :aria-controls="`${tabId}-panel`"
          :tabindex="tab === o.value ? 0 : -1"
          @click="tab = o.value"
          @keydown="onTabKey($event, i)"
        >
          {{ o.label }}<span v-if="o.count" class="sp__count tabular">{{ o.count }}</span>
        </button>
      </div>

      <div :id="`${tabId}-panel`" role="tabpanel" :aria-labelledby="`${tabId}-${tab}`">
        <PluginsInstalled v-if="tab === 'installed'" />
        <PluginsBrowse v-else />
      </div>
    </SettingsSection>

    <PluginAddDialog />
  </div>
</template>

<style scoped>
/* Tabs: words on a hairline, the current one underlined. */
.sp__tabs {
  display: flex;
  gap: 2px;
  margin: calc(var(--space-2) * -1) 0 var(--space-5);
  box-shadow: inset 0 -1px 0 var(--line-soft);
}
.sp__tab {
  position: relative;
  padding: 6px 10px 8px;
  font-size: var(--text-sm);
  color: var(--fg-subtle);
  border-radius: var(--radius-xs) var(--radius-xs) 0 0;
  transition: color var(--dur-fast) var(--ease-out);
}
.sp__tab:hover { color: var(--fg); }
.sp__tab[aria-selected='true'] { color: var(--fg); font-weight: 560; }
.sp__tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  border-radius: var(--radius-pill);
  background: var(--fg);
}
.sp__count { margin-left: 5px; font-weight: 400; color: var(--fg-faint); }
</style>
