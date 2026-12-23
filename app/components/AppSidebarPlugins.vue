<script setup lang="ts">
import { ChevronDown, ChevronRight, Ellipsis, SlidersHorizontal } from 'lucide-vue-next'
import { useWorkspace, type ToolView } from '~/stores/workspace'
import { useWindows } from '~/stores/windows'
import { allPanelTabs, panelTabOffered } from '~/composables/panelTabs'
import { pluginRef } from '~/plugin-host/ids'
import { iconComponent } from '~/plugin-host/icons'
import { guarded, pluginNames, read, reg, shown, type Owned } from '~/plugin-host/registry'
import type { PluginNavItem, PluginToolWindow } from '~/plugin-host/types'
import PluginStatusItems from '~/plugin-host/ui/PluginStatusItems.vue'
import type { MenuItem } from '~/types/ui'

/**
 * Plugins that open something: a row each, with the one thing worth knowing about it at its end. The row opens the
 * plugin's tab or tool window; its menu has the rest. A plugin meant for another open project keeps its row, says
 * which project, and goes there. Many of them fold into "N more".
 */
const { t } = useI18n()
const ws = useWorkspace()
const win = useWindows()

function togglePlugins() {
  ws.sidebarPluginsCollapsed = !ws.sidebarPluginsCollapsed
  ws.persist()
}

type Place = { item: Owned<PluginNavItem> | Owned<PluginToolWindow>; tool: boolean }
/** The open project a place was last offered in, while the one in view has no use for it. */
const offeredIn = reactive<Record<string, string>>({})
const places = computed<Place[]>(() => [
  ...reg.navItems.map(item => ({ item, tool: false })),
  ...reg.toolWindows.map(item => ({ item, tool: true })),
])
watchEffect(() => {
  const path = ws.activeProjectPath
  if (path) for (const { item } of places.value) if (shown(item)) offeredIn[item.fullId] = path
})
/** Null: offered here. A project's path: only there. Undefined: nowhere now. */
const elsewhere = (p: Place) => {
  if (shown(p.item)) return null
  const at = offeredIn[p.item.fullId]
  return at && at !== ws.activeProjectPath && ws.openProjects.some(x => x.path === at) ? at : undefined
}

function open(p: Place) {
  const at = elsewhere(p)
  if (at) ws.setActiveProject(at)
  if (p.tool) { ws.toggleTool(p.item.fullId as ToolView, at ? true : undefined); return }
  const item = p.item as Owned<PluginNavItem>
  void guarded(item.pluginId, `nav item ${item.id}`, () => item.run())
}
const isOpen = (p: Place) => (p.tool ? ws.toolPanel === p.item.fullId : read((p.item as Owned<PluginNavItem>).active, p.item.pluginId, false, 'nav active') === true)
/** At the row's end: the project it is for, what the plugin says, its count, or the shortcut that opens it. */
function info(p: Place): string {
  const at = elsewhere(p)
  if (at) return ws.openProjects.find(x => x.path === at)?.name ?? ''
  const own = read(p.item.info, p.item.pluginId, '', 'info')
  if (own) return String(own)
  const badge = read(p.item.badge, p.item.pluginId, null, 'badge')
  if (typeof badge === 'number' && badge > 0) return String(Math.floor(badge))
  const key = 'shortcut' in p.item && p.item.shortcut ? ws.keyLabel(pluginRef(p.item.pluginId, p.item.shortcut)) : ''
  return key.replaceAll('+', ' ')
}

interface Row { id: string; title: string; places: Place[]; first: Place }
const rows = computed<Row[]>(() => {
  const out = new Map<string, Row>()
  for (const p of places.value) {
    if (elsewhere(p) === undefined) continue
    const row = out.get(p.item.pluginId)
    if (row) row.places.push(p)
    else out.set(p.item.pluginId, { id: p.item.pluginId, title: p.item.title, places: [p], first: p })
  }
  return [...out.values()]
})
/* Few rows in a low window. The open plugin always shows. */
const low = ref(false)
const measure = () => { low.value = window.innerHeight < 760 }
onMounted(() => { measure(); window.addEventListener('resize', measure) })
onBeforeUnmount(() => window.removeEventListener('resize', measure))
const split = computed(() => {
  const room = low.value ? 3 : 5
  if (rows.value.length <= room) return { shown: rows.value, rest: [] as Row[] }
  const first = rows.value.slice(0, room - 1)
  const on = rows.value.find(r => r.places.some(isOpen))
  if (on && !first.includes(on)) first[first.length - 1] = on
  return { shown: first, rest: rows.value.filter(r => !first.includes(r)) }
})
const restItems = computed<MenuItem[]>(() => split.value.rest.map(r => ({ label: r.title, icon: iconComponent(r.first.item.icon), aside: info(r.first) || undefined, onSelect: () => open(r.first) })))

function menu(r: Row): MenuItem[] {
  const tabs = allPanelTabs().filter(tab => tab.pluginId === r.id && panelTabOffered(tab))
  return [
    ...r.places.map(p => ({ label: r.places.length > 1 || tabs.length ? p.item.title : p.tool && isOpen(p) ? t('common.actions.close') : t('common.actions.open'), icon: iconComponent(p.item.icon), onSelect: () => open(p) })),
    ...tabs.map(tab => ({ label: tab.title, icon: iconComponent(tab.icon), onSelect: () => ws.openPanelTab(tab.fullId) })),
    { label: t('shell.sidebar.pluginSettings'), icon: SlidersHorizontal, divider: true, onSelect: () => ws.openSettings('plugins', r.id) },
  ]
}
</script>

<template>
  <section v-if="rows.length && win.spec.kind !== 'chat'" class="sbp" :aria-label="t('shell.sidebar.plugins')">
    <div class="m-head">
      <h2>
        <button type="button" class="m-head" :aria-expanded="!ws.sidebarPluginsCollapsed" @click="togglePlugins">
          {{ t('shell.sidebar.plugins') }}
          <ChevronRight v-if="ws.sidebarPluginsCollapsed" aria-hidden="true" />
          <ChevronDown v-else aria-hidden="true" />
        </button>
      </h2>
      <span class="m-head__e"><UiIconButton :label="t('shell.sidebar.managePlugins')" @click="ws.openSettings('plugins')"><SlidersHorizontal /></UiIconButton></span>
    </div>
    <template v-if="!ws.sidebarPluginsCollapsed">
      <div v-for="r in split.shown" :key="r.id" class="m-row" :class="{ 'is-on': r.places.some(isOpen) }" role="button" tabindex="0" :title="pluginNames[r.id] !== r.title ? pluginNames[r.id] : undefined" @click="open(r.first)" @keydown.enter.self.prevent="open(r.first)">
        <component :is="iconComponent(r.first.item.icon)" />
        <span class="m-cut">{{ r.title }}</span>
        <span class="m-row__e">
          <span class="m-row__rest">{{ info(r.first) }}</span>
          <span class="m-row__hover" @click.stop>
            <UiMenu :items="menu(r)" placement="bottom-end" :width="240" :label="r.title">
              <template #default="{ toggle, open: on }">
                <UiIconButton :label="t('shell.sidebar.projectActions', { name: r.title })" aria-haspopup="menu" :aria-expanded="on" @click="toggle()"><Ellipsis /></UiIconButton>
              </template>
            </UiMenu>
          </span>
        </span>
      </div>
      <UiMenu v-if="split.rest.length" :items="restItems" placement="top-start" :width="264" :label="t('shell.sidebar.plugins')">
        <template #default="{ toggle, open: on }">
          <button type="button" class="m-row m-row--end0" aria-haspopup="menu" :aria-expanded="on" @click="toggle()"><Ellipsis /><span>{{ t('shell.sidebar.more', { n: split.rest.length }) }}</span></button>
        </template>
      </UiMenu>
      <PluginStatusItems location="sidebar" />
    </template>
  </section>
  <PluginStatusItems v-else location="sidebar" />
</template>

<style scoped>
.sbp > .m-head { padding-left: 0; }
.sbp h2 { flex: 1; }
.sbp button.m-head { color: inherit; font-weight: inherit; }
.sbp { flex: none; margin-top: 12px; }
</style>
