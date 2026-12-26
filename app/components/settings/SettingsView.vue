<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { provideSettingsQuery } from '~/composables/settingsSearch'
import SettingsAgents from './SettingsAgents.vue'
import SettingsArchive from './SettingsArchive.vue'
import SettingsAppearance from './SettingsAppearance.vue'
import SettingsBehavior from './SettingsBehavior.vue'
import SettingsChangelog from './SettingsChangelog.vue'
import SettingsEditor from './SettingsEditor.vue'
import SettingsEnvironments from './SettingsEnvironments.vue'
import SettingsGeneral from './SettingsGeneral.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsMaintenance from './SettingsMaintenance.vue'
import SettingsMcp from './SettingsMcp.vue'
import SettingsNotifications from './SettingsNotifications.vue'
import SettingsPlugins from './SettingsPlugins.vue'
import SettingsServer from './SettingsServer.vue'
import SettingsSearchPage from './SettingsSearchPage.vue'
import SettingsSearchResults from './SettingsSearchResults.vue'
import SettingsSection from './SettingsSection.vue'
import SettingsProjects from './SettingsProjects.vue'
import SettingsShortcuts from './SettingsShortcuts.vue'
import SettingsTerminal from './SettingsTerminal.vue'
import SettingsVcs from './SettingsVcs.vue'
import SettingsVoice from './SettingsVoice.vue'
import { useOverlay } from '~/composables/useOverlay'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { usePlugins } from '~/stores/plugins'
import PluginViewHost from '~/components/plugins/PluginViewHost.vue'

/**
 * Settings, in the same frame as the workspace: under the title bar its sections stand where the sidebar is, and the
 * section's page is on the sheet, in the reading column.
 *
 * Open when `ws.settings` names a section; closing sets it back to null. A section may show one of its own
 * pages (`ws.settingsPage`: an agent, a project, a server), which it reads itself.
 * Once Environments has been shown, the view stays mounted (hidden) after it closes, so installers, sign-ins and
 * shells started there keep running.
 *
 * The search shows the matching rows of the pages that can be searched in place (their real controls, so a setting
 * changes right there), and the other pages as links when their name or keywords match.
 */
type Section = NonNullable<ReturnType<typeof useWorkspace>['settings']>

const { t } = useI18n()
const ws = useWorkspace()
const build = useBuildInfo()

type BuiltIn = Exclude<Section, `plugin:${string}`>
/** Plain names in four groups. The changelog is reached from the last row. */
const groups: Array<{ id: 'app' | 'ai' | 'code' | 'mango'; items: BuiltIn[] }> = [
  { id: 'app', items: ['general', 'appearance', 'editor', 'terminal', 'shortcuts', 'notifications', 'voice'] },
  { id: 'ai', items: ['agents', 'behavior', 'mcp'] },
  { id: 'code', items: ['projects', 'vcs', 'environments', 'server'] },
  { id: 'mango', items: ['plugins', 'archive', 'maintenance'] },
]

/** Settings pages plugins registered: a group of their own in the rail, `plugin:<pluginId>.<pageId>`. */
const runtime = usePluginRuntime()
const pluginsStore = usePlugins()
const pluginPages = computed(() => runtime.settingsPages.map(p => ({ ...p, section: `plugin:${p.fullId}` as Section })))
const pluginName = (id: string) => pluginsStore.byId(id)?.manifest.name ?? id

/** The sections in rail order: what Up and Down walk. */
const sections = computed<Section[]>(() => [
  ...groups.flatMap(g => g.items),
  ...pluginPages.value.map(p => p.section),
])

const open = computed(() => ws.settings !== null)
/* Settings covers the workspace; the browsers' native pages would show through. */
useOverlay(() => open.value)
/** Stays on the last section while the view fades out. */
const section = ref<Section>(ws.settings ?? 'general')
/** The page of a plugin section, while its plugin has it. */
const pluginPage = computed(() => pluginPages.value.find(p => p.section === section.value) ?? null)
/** What shows: a plugin page whose plugin is gone (or not started yet) falls back to Plugins. */
const current = computed<Section>(() => (section.value.startsWith('plugin:') && !pluginPage.value ? 'plugins' : section.value))
/** The section whose page shows in the column: none during a search. */
const page = computed<Section | null>(() => (searching.value ? null : current.value))
/** The rail item lit for the current section: the changelog belongs with Maintenance. */
const lit = computed<Section>(() => (current.value === 'changelog' ? 'maintenance' : current.value))
/** The other sections render while the view is open or fading out. */
const rendered = ref(open.value)
/** Environments, once shown, stays mounted for the life of the window (see above). */
const envsMounted = ref(false)
watch(() => ws.settings === 'environments', (on) => { if (on) envsMounted.value = true }, { immediate: true })

const view = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const searchBox = ref<{ focus: () => void; select: () => void } | null>(null)
const titleId = useId()

function close() {
  ws.settings = null
}

function show(id: Section) {
  query.value = ''
  ws.openSettings(id)
}

/* ---------- search ---------- */

const query = ref('')
provideSettingsQuery(query)
const searching = computed(() => query.value.trim().length > 0)
/** Pages searched in place: their matching rows show with their real controls. */
const liveSections: BuiltIn[] = ['general', 'appearance', 'editor', 'terminal', 'shortcuts', 'notifications', 'voice', 'behavior', 'mcp', 'maintenance']
/** Pages that only come up as links (lists of things, or work that runs when they open). */
const linkSections: BuiltIn[] = ['agents', 'projects', 'vcs', 'environments', 'server', 'plugins', 'archive', 'changelog']
watch(searching, async (on) => {
  if (!on) return
  await nextTick()
  scroller.value?.scrollTo({ top: 0 })
})
function openFromSearch(id: Section) {
  show(id)
}
/* ---------- focus: into the view on open, back where it was on close ---------- */

let returnFocus: HTMLElement | null = null

/** The workspace underneath is covered: keep keyboard focus and assistive tech out of it. */
function setUnderlayInert(on: boolean) {
  const body = document.querySelector<HTMLElement>('.app__body')
  if (!body) return
  if (on) body.setAttribute('inert', '')
  else body.removeAttribute('inert')
}

watch(() => ws.settings, async (now, before) => {
  if (now) {
    section.value = now
    rendered.value = true
    if (!before) {
      returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null
      setUnderlayInert(true)
      await nextTick()
      view.value?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
    } else if (now !== before) {
      const inRail = !!document.activeElement?.closest('.settings__nav')
      await nextTick()
      scroller.value?.scrollTo({ top: 0 })
      // Keep keyboard focus on the section that is now showing.
      if (inRail) view.value?.querySelector<HTMLElement>('[aria-current="page"]')?.focus()
    }
    return
  }
  setUnderlayInert(false)
  const target = returnFocus
  returnFocus = null
  if (target?.isConnected) target.focus()
}, { flush: 'pre' })

/** A small window cannot show the whole list: the open section stays in view, however it was reached. */
watch([() => ws.settings, lit, searching], async () => {
  if (!open.value) return
  await nextTick()
  view.value?.querySelector('.settings__nav [aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
}, { immediate: true, flush: 'post' })

/* ---------- keys ---------- */

function onKey(e: KeyboardEvent) {
  if (!open.value || e.defaultPrevented) return
  // Ctrl+F (Cmd+F) finds a setting, unless typing goes to a terminal or the editor.
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
    if ((e.target as HTMLElement | null)?.closest?.('.xterm, .monaco-editor')) return
    e.preventDefault()
    searchBox.value?.focus()
    searchBox.value?.select()
    return
  }
  if (e.key !== 'Escape') return
  // A dialog or the palette on top handles its own Escape first.
  if (ws.paletteOpen || ws.dialog) return
  // In the sign-in terminal Escape belongs to the program.
  if ((e.target as HTMLElement | null)?.closest?.('.xterm')) return
  e.preventDefault()
  close()
}

/** Up and Down walk the section list, like a native settings sidebar. */
function onRailKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const list = sections.value
  const i = list.indexOf(lit.value)
  const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
  if (!next) return
  e.preventDefault()
  show(next)
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (open.value) setUnderlayInert(true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  setUnderlayInert(false)
})
</script>

<template>
  <Transition name="settings" @after-leave="rendered = false">
    <section v-if="open || envsMounted" v-show="open" ref="view" class="settings" :aria-labelledby="titleId">
      <div class="settings__side">
        <h1 :id="titleId" class="sr-only">{{ t('settings.title') }}</h1>
        <button type="button" class="m-row" @click="close"><ArrowLeft aria-hidden="true" /><span class="m-cut">{{ t('settings.backToChats') }}</span><span class="m-row__e">Esc</span></button>
        <UiSearch ref="searchBox" v-model="query" class="settings__search" :label="t('settings.search.placeholder')" />
        <nav class="m-scroll settings__nav" :aria-label="t('settings.sections')" @keydown="onRailKey">
          <div v-for="g in groups" :key="g.id" class="settings__group" role="group" :aria-label="t(`settings.groups.${g.id}`)">
            <div class="m-head" aria-hidden="true"><h2>{{ t(`settings.groups.${g.id}`) }}</h2></div>
            <button v-for="s in g.items" :key="s" type="button" class="m-row m-row--flat m-row--end0" :aria-current="!searching && lit === s ? 'page' : undefined" @click="show(s)">
              <span class="m-cut">{{ t(`settings.nav.${s}`) }}</span>
            </button>
          </div>
          <!-- Pages plugins registered, under their own heading -->
          <div v-if="pluginPages.length" class="settings__group" role="group" :aria-label="t('settings.pluginSettings')">
            <div class="m-head" aria-hidden="true"><h2>{{ t('settings.groups.pluginPages') }}</h2></div>
            <button
              v-for="p in pluginPages"
              :key="p.section"
              type="button"
              class="m-row m-row--flat m-row--end0"
              :aria-current="!searching && current === p.section ? 'page' : undefined"
              :title="t('settings.pluginPage', { title: p.title, plugin: pluginName(p.pluginId) })"
              @click="show(p.section)"
            >
              <span class="m-cut">{{ p.title }}</span>
            </button>
          </div>
        </nav>
        <button type="button" class="m-row m-row--flat settings__about" @click="show('changelog')">
          <span class="m-cut">Mango {{ build.version }}<template v-if="build.dev"> · dev</template></span><span class="m-row__e">{{ t('settings.whatsNew') }}</span>
        </button>
      </div>

      <div class="m-sheet settings__sheet">
        <div ref="scroller" class="settings__scroll">
          <div class="m-col m-page">
            <!-- A search: the matching rows of the pages searched in place, then the other pages that match, as links -->
            <SettingsSearchResults v-if="rendered && searching" :query="query.trim()">
              <SettingsSearchPage v-for="s in liveSections" :key="s" @open="openFromSearch(s)">
                <SettingsGeneral v-if="s === 'general'" />
                <SettingsAppearance v-else-if="s === 'appearance'" />
                <SettingsEditor v-else-if="s === 'editor'" />
                <SettingsTerminal v-else-if="s === 'terminal'" />
                <SettingsShortcuts v-else-if="s === 'shortcuts'" />
                <SettingsNotifications v-else-if="s === 'notifications'" />
                <SettingsVoice v-else-if="s === 'voice'" />
                <SettingsBehavior v-else-if="s === 'behavior'" />
                <SettingsMcp v-else-if="s === 'mcp'" />
                <SettingsMaintenance v-else-if="s === 'maintenance'" />
              </SettingsSearchPage>
              <SettingsGroup :title="t('settings.search.otherPages')" class="settings__links">
                <SettingsItem
                  v-for="s in linkSections"
                  :key="s"
                  :name="t(`settings.nav.${s}`)"
                  :meta="[t(`settings.search.about.${s}`)]"
                  :keywords="t(`settings.search.keywords.${s}`)"
                  to
                  @open="openFromSearch(s)"
                />
                <SettingsItem
                  v-for="p in pluginPages"
                  :key="p.section"
                  :name="p.title"
                  :meta="[t('settings.pluginDescription', { plugin: pluginName(p.pluginId) })]"
                  to
                  @open="openFromSearch(p.section)"
                />
              </SettingsGroup>
            </SettingsSearchResults>
            <!-- Changing section: the old page goes at once, the new one settles in (not when Settings opens: the view moves then). -->
            <template v-if="rendered">
              <!-- Agents stays mounted while Settings is open, so a sign-in in progress survives a look at another section. -->
              <Transition name="page">
                <SettingsAgents v-show="!searching && section === 'agents'" :active="open && !searching && section === 'agents'" />
              </Transition>
              <!-- Version control too: CLI installers and sign-ins (GitHub, GitLab, Lore) run there and survive a look elsewhere. -->
              <Transition name="page">
                <SettingsVcs v-show="!searching && section === 'vcs'" :active="open && !searching && section === 'vcs'" />
              </Transition>
              <Transition name="page">
                <SettingsTerminal v-if="page === 'terminal'" />
                <SettingsEditor v-else-if="page === 'editor'" />
                <SettingsMcp v-else-if="page === 'mcp'" />
                <SettingsVoice v-else-if="page === 'voice'" />
                <SettingsNotifications v-else-if="page === 'notifications'" />
                <SettingsShortcuts v-else-if="page === 'shortcuts'" />
                <SettingsAppearance v-else-if="page === 'appearance'" />
                <SettingsChangelog v-else-if="page === 'changelog'" />
                <SettingsMaintenance v-else-if="page === 'maintenance'" />
                <SettingsArchive v-else-if="page === 'archive'" />
                <SettingsProjects v-else-if="page === 'projects'" />
                <SettingsBehavior v-else-if="page === 'behavior'" />
                <SettingsGeneral v-else-if="page === 'general'" />
                <SettingsServer v-else-if="page === 'server'" />
                <SettingsPlugins v-else-if="page === 'plugins'" />
                <SettingsSection
                  v-else-if="page && pluginPage"
                  :key="pluginPage.section"
                  :title="pluginPage.title"
                  :description="t('settings.pluginDescription', { plugin: pluginName(pluginPage.pluginId) })"
                >
                  <PluginViewHost :view="pluginPage.view" :ctx="{}" :plugin-id="pluginPage.pluginId" />
                </SettingsSection>
              </Transition>
            </template>
            <Transition name="page">
              <SettingsEnvironments
                v-if="envsMounted"
                v-show="!searching && section === 'environments'"
                :active="open && !searching && section === 'environments'"
              />
            </Transition>
          </div>
        </div>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
.settings {
  --rail-w: var(--side);
  position: fixed;
  inset: var(--titlebar-h) 0 0 0;
  /* Over the workspace and its resize handles; under menus (50), dialogs (60) and the palette (70). */
  z-index: 40;
  display: flex;
  min-width: 0;
  padding: 0 var(--sheet-gap) var(--sheet-gap) 0;
  background: var(--paint-ground);
}
.settings__side { flex: none; display: flex; flex-direction: column; width: var(--side); min-height: 0; padding: 0 8px; }
.settings__side > .m-row { flex: none; }
.settings__search { flex: none; margin: 8px 0 12px; }
/* The list scrolls on its own: a short window keeps the search and the version. */
.settings__nav { flex: 1; margin: 0 -8px; padding-left: 8px; }
.settings__nav .m-row { scroll-margin-block: 8px; }
.settings__group { padding-bottom: 12px; }
.settings__group .m-row + .m-row { margin-top: 1px; }
.settings__about { margin-top: 8px; }

.settings__sheet { flex: 1; min-width: 0; }
.settings__scroll { height: 100%; overflow-y: auto; scrollbar-gutter: stable both-edges; }

/* Changing section: the new page settles in. */
.page-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.page-enter-from { opacity: 0; transform: translateY(4px); }

/* The frame stays where it is; only what is on it changes, with a short fade. */
.settings-enter-active { transition: opacity var(--dur-med) var(--ease-out); }
.settings-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.settings-enter-from, .settings-leave-to { opacity: 0; }
</style>
