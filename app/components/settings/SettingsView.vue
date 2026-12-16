<script setup lang="ts">
import { Search, X } from 'lucide-vue-next'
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
 * Settings: a full view under the titlebar, not a dialog. It takes the place
 * of the workspace as two islands on the window's ground (a section rail where
 * the sidebar is, the section in a centred column beside it) and leaves the
 * titlebar and its window controls alone.
 *
 * Open when `ws.settings` names a section; closing sets it back to null. A section may show one of its own
 * pages (`ws.settingsPage`: an agent, a project, a server), which it reads itself.
 * Once Environments has been shown, the view stays mounted (hidden) after it
 * closes, so installers, sign-ins and shells started there keep running.
 *
 * The rail's search shows the matching rows of the pages that can be searched in place (their real
 * controls, so a setting changes right there), and the other pages as links when their name or
 * keywords match.
 */
type Section = NonNullable<ReturnType<typeof useWorkspace>['settings']>

const { t } = useI18n()
const ws = useWorkspace()
const build = useBuildInfo()

type BuiltIn = Exclude<Section, `plugin:${string}`>
/** The rail: plain names in four groups, the first without a heading. Changelog is reached from the rail's foot. */
const groups: Array<{ id: 'app' | 'ai' | 'code' | 'mango'; items: BuiltIn[] }> = [
  { id: 'app', items: ['general', 'appearance', 'editor', 'terminal', 'shortcuts', 'notifications', 'voice'] },
  { id: 'ai', items: ['agents', 'behavior', 'mcp'] },
  { id: 'code', items: ['projects', 'vcs', 'environments'] },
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
const searchBox = ref<HTMLInputElement | null>(null)
const titleId = useId()

/** The rail sits where the sidebar is, so the canvas edge doesn't jump. */
const railWidth = computed(() =>
  ws.hasProject && ws.sidebarOpen ? Math.min(300, Math.max(208, ws.sidebarWidth)) : 248)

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
const findKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘F' : 'Ctrl F'
const searching = computed(() => query.value.trim().length > 0)
/** Pages searched in place: their matching rows show with their real controls. */
const liveSections: BuiltIn[] = ['general', 'appearance', 'editor', 'terminal', 'shortcuts', 'notifications', 'voice', 'behavior', 'mcp', 'maintenance']
/** Pages that only come up as links (lists of things, or work that runs when they open). */
const linkSections: BuiltIn[] = ['agents', 'projects', 'vcs', 'environments', 'plugins', 'archive', 'changelog']
watch(searching, async (on) => {
  if (!on) return
  await nextTick()
  scroller.value?.scrollTo({ top: 0 })
})
function openFromSearch(id: Section) {
  show(id)
}
function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && query.value) {
    e.preventDefault()
    e.stopPropagation()
    query.value = ''
  }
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
    <section
      v-if="open || envsMounted"
      v-show="open"
      ref="view"
      class="settings"
      :aria-labelledby="titleId"
      :style="{ '--rail-w': `${railWidth}px` }"
    >
      <div class="settings__railbox island">
        <header class="settings__head">
          <h1 :id="titleId" class="settings__title">{{ t('settings.title') }}</h1>
          <UiIconButton :label="t('settings.close')" shortcut="Esc" @click="close"><X /></UiIconButton>
        </header>
        <label class="settings__search">
          <Search aria-hidden="true" />
          <input
            ref="searchBox"
            v-model="query"
            type="search"
            class="settings__search-input"
            :placeholder="t('settings.search.placeholder')"
            :aria-label="t('settings.search.label')"
            spellcheck="false"
            @keydown="onSearchKey"
          >
          <kbd v-if="!query" class="settings__search-key">{{ findKey }}</kbd>
        </label>
        <div class="settings__rail">
          <nav class="settings__nav" :aria-label="t('settings.sections')" @keydown="onRailKey">
            <div v-for="g in groups" :key="g.id" class="settings__group" role="group" :aria-label="t(`settings.groups.${g.id}`)">
              <h2 v-if="g.id !== 'app'" class="settings__heading" aria-hidden="true">{{ t(`settings.groups.${g.id}`) }}</h2>
              <button
                v-for="s in g.items"
                :key="s"
                type="button"
                class="settings__item"
                :class="{ 'is-current': !searching && lit === s }"
                :aria-current="!searching && lit === s ? 'page' : undefined"
                @click="show(s)"
              >
                {{ t(`settings.nav.${s}`) }}
              </button>
            </div>
            <!-- Pages plugins registered, under their own heading -->
            <div v-if="pluginPages.length" class="settings__group" role="group" :aria-label="t('settings.pluginSettings')">
              <h2 class="settings__heading" aria-hidden="true">{{ t('settings.groups.pluginPages') }}</h2>
              <button
                v-for="p in pluginPages"
                :key="p.section"
                type="button"
                class="settings__item"
                :class="{ 'is-current': !searching && current === p.section }"
                :aria-current="!searching && current === p.section ? 'page' : undefined"
                :title="t('settings.pluginPage', { title: p.title, plugin: pluginName(p.pluginId) })"
                @click="show(p.section)"
              >
                <span class="settings__label">{{ p.title }}</span>
              </button>
            </div>
          </nav>
        </div>
        <footer class="settings__foot">
          <button type="button" class="settings__version tabular" :title="t('settings.about.title')" @click="show('maintenance')">
            Mango {{ build.version }}<template v-if="build.dev"> · dev</template>
          </button>
          <button type="button" class="settings__news" @click="show('changelog')">{{ t('settings.whatsNew') }}</button>
        </footer>
      </div>

      <div class="settings__main island">
        <div ref="scroller" class="settings__scroll">
          <div class="settings__col">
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
  position: fixed;
  inset: var(--titlebar-h) 0 0 0;
  /* Over the workspace and its resize handles; under menus (50), dialogs (60) and the palette (70). */
  z-index: 40;
  display: flex;
  gap: var(--island-gap);
  min-width: 0;
  /* Two islands on the window's ground, framed like the workspace (a hairline between them in the classic layout).
     The tool stripe's width stays ground on the right, so the content island ends where the workspace's do. */
  padding: 0 calc(var(--tool-strip-w) + var(--island-gap)) var(--island-pad) var(--island-pad);
  background: var(--paint-ground);
}
/* Classic keeps its hairline seam. */
:root[data-layout='classic'] .settings { background: linear-gradient(to left, var(--bg-ground) var(--tool-strip-w), var(--island-seam) var(--tool-strip-w)); }

/* ---- section rail: an island where the sidebar is, same rhythm ---- */
.settings__railbox {
  flex: none;
  width: var(--rail-w, 248px);
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.settings__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  height: 44px;
  padding: var(--space-1) var(--space-2) 0 var(--space-4);
}
.settings__title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 620;
  letter-spacing: -0.01em;
}
.settings__search {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 30px;
  margin: 0 var(--space-2) var(--space-2);
  padding: 0 var(--space-2) 0 9px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg-faint);
  cursor: text;
}
:root[data-theme='light'] .settings__search { box-shadow: inset 0 0 0 1px var(--line); }
.settings__search:focus-within { box-shadow: inset 0 0 0 1px var(--line-strong); }
.settings__search svg { flex: none; width: 14px; height: 14px; }
.settings__search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: none;
  font: inherit;
  font-size: var(--text-sm);
  color: var(--fg);
}
.settings__search-input::placeholder { color: var(--fg-faint); }
.settings__search-input::-webkit-search-cancel-button { display: none; }
.settings__search-key {
  flex: none;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line);
  font: 500 var(--text-2xs) var(--font-ui);
  color: var(--fg-faint);
}
/* The list scrolls on its own, so a short window with plugin pages keeps the search and the foot. */
.settings__rail {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  padding: 0 var(--space-2) var(--space-3);
}
.settings__nav { display: grid; }
.settings__group { display: grid; gap: 1px; }
/* A heading, not a button: it names the sections under it. */
.settings__heading {
  margin: 0;
  padding: var(--space-4) var(--space-2) var(--space-1);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--fg-faint);
}
.settings__item {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  text-align: left;
  white-space: nowrap;
  color: var(--fg-muted);
}
.settings__item:hover { background: var(--bg-hover); color: var(--fg); }
.settings__item.is-current { background: var(--bg-active); color: var(--fg); font-weight: 560; }
.settings__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.page-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.page-enter-from { opacity: 0; transform: translateY(4px); }
.settings__foot {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2);
  border-top: 1px solid var(--line-soft);
}
.settings__version,
.settings__news {
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  white-space: nowrap;
  color: var(--fg-faint);
}
.settings__news { color: var(--fg-subtle); }
.settings__version:hover,
.settings__news:hover { background: var(--bg-hover); color: var(--fg); }

/* ---- the section, on its own island ---- */
.settings__main {
  flex: 1;
}
.settings__scroll {
  height: 100%;
  overflow-y: auto;
  scrollbar-gutter: stable both-edges;
}
/* One column width for every page, so moving between them never shifts the content. */
.settings__col {
  max-width: calc(680px + var(--space-8) * 2);
  margin: 0 auto;
  padding: var(--space-6) var(--space-8) var(--space-12);
}


/* ---- open / close: a short fade with a small settle ---- */
/*
 * Opening: the view fades in over the panel time; the rail (where the sidebar is) slides in from the left
 * and the page rises a beat after it, so the eye goes from the list to the section. Closing is quick.
 */
.settings-enter-active { transition: opacity var(--dur-med) var(--ease-out); }
.settings-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.settings-enter-active .settings__railbox,
.settings-enter-active .settings__main {
  transition: transform var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out);
}
.settings-enter-active .settings__main { transition-delay: calc(40ms * var(--motion-scale)); }
.settings-leave-active .settings__railbox,
.settings-leave-active .settings__main {
  transition: transform var(--dur-fast) var(--ease-out);
}
.settings-enter-from { opacity: 0; }
.settings-enter-from .settings__railbox { transform: translateX(-8px); opacity: 0; }
.settings-enter-from .settings__main { transform: translateY(6px); opacity: 0; }
.settings-leave-to { opacity: 0; }
.settings-leave-to .settings__railbox,
.settings-leave-to .settings__main { transform: translateY(4px); }

@media (prefers-reduced-motion: reduce) {
  .settings-enter-from .settings__railbox,
  .settings-enter-from .settings__main,
  .settings-leave-to .settings__railbox,
  .settings-leave-to .settings__main { transform: none; }
}
</style>
