<script setup lang="ts">
import { CircleDashed, GitPullRequest, Tag, Workflow, X } from 'lucide-vue-next'
import { useWorkspace, isForgeTool, type ForgeTool } from '~/stores/workspace'
import { useForgeTools } from '~/composables/useForgeTools'

/**
 * The forge window: the project's pull requests (GitLab: merge requests), releases and workflow runs
 * (GitLab: pipelines) as the tabs of one tool window, named after its forge. Each tab is still its own
 * tool view (`links`, `releases`, `actions`), so shortcuts, the palette and plugins open the window at
 * a tab; switching tabs is `ws.openTool`. The panels below keep their own toolbars, without titles.
 */

const { t } = useI18n()
const ws = useWorkspace()
const tools = useForgeTools()
const current = computed<ForgeTool>(() => (isForgeTool(ws.toolPanel) ? ws.toolPanel : 'links'))
const uid = useId()
const tabId = (id: ForgeTool) => `fw-${uid}-${id}`
/** Each tab's icon: shown only when the window is too narrow for every label (the open tab keeps its words). */
const ICON = { links: GitPullRequest, releases: Tag, actions: Workflow }

const strip = ref<HTMLElement | null>(null)
/** Arrow keys move along the tabs and show the one reached, as tabs do. */
function onTabKey(e: KeyboardEvent, i: number) {
  const n = tools.tabs.value.length
  let next = -1
  if (e.key === 'ArrowRight') next = (i + 1) % n
  else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = n - 1
  if (next < 0) return
  e.preventDefault()
  const tab = tools.tabs.value[next]
  if (!tab) return
  ws.openTool(tab.id)
  nextTick(() => strip.value?.querySelector<HTMLElement>(`#${tabId(tab.id)}`)?.focus())
}
const tabTitle = (tab: { label: string; keys: string; markWords: string | null }) =>
  `${tab.markWords ? `${tab.label}: ${tab.markWords}` : tab.label}${tab.keys ? ` (${tab.keys})` : ''}`
const tabLabel = (tab: { id: ForgeTool; label: string; count: number; markWords: string | null }) =>
  tab.count ? t('shell.tools.linkedItems', { label: tab.label }, tab.count) : tab.markWords ? `${tab.label}, ${tab.markWords}` : tab.label
</script>

<template>
  <div class="fw">
    <header class="fw__head">
      <h2 class="fw__title">{{ tools.title.value }}</h2>
      <div ref="strip" class="fw__tabs" role="tablist" :aria-label="tools.title.value">
        <button
          v-for="(tab, i) in tools.tabs.value"
          :id="tabId(tab.id)"
          :key="tab.id"
          type="button"
          role="tab"
          class="fw__tab"
          :class="{ 'is-active': current === tab.id }"
          :aria-selected="current === tab.id"
          :aria-controls="`${tabId(tab.id)}-panel`"
          :aria-label="tabLabel(tab)"
          :tabindex="current === tab.id ? 0 : -1"
          :title="tabTitle(tab)"
          @click="ws.openTool(tab.id)"
          @keydown="onTabKey($event, i)"
        >
          <component :is="ICON[tab.id]" class="fw__tab-icon" aria-hidden="true" />
          <span class="fw__tab-label">{{ tab.label }}</span>
          <span v-if="tab.count" class="fw__count tabular" aria-hidden="true">{{ tab.count > 99 ? '99+' : tab.count }}</span>
          <span v-if="tab.mark" class="fw__mark" :class="`is-${tab.mark}`" aria-hidden="true">
            <CircleDashed v-if="tab.mark === 'running'" />
            <X v-else />
          </span>
        </button>
      </div>
    </header>
    <div :id="`${tabId(current)}-panel`" class="fw__body" role="tabpanel" :aria-labelledby="tabId(current)">
      <!-- Switching tabs: the old one goes at once, the new one settles in. -->
      <Transition name="fw-swap">
        <LinksPanel v-if="current === 'links'" />
        <ReleasesPanel v-else-if="current === 'releases'" />
        <ActionsPanel v-else />
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.fw { display: flex; flex-direction: column; flex: 1; min-height: 0; container-type: inline-size; }
/* The island's quiet header: the forge's name, then the tabs as the bottom panel's pills. No rule under it. */
.fw__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--tabbar-h);
  padding: 0 6px 0 12px;
}
.fw__title {
  flex: none;
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.4;
  color: var(--fg);
  white-space: nowrap;
}
.fw__tabs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.fw__tabs::-webkit-scrollbar { display: none; }
.fw__tab {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 7px;
  border-radius: var(--radius-md);
  color: var(--fg-subtle);
  font-size: var(--text-sm);
  line-height: 1.4;
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.fw__tab:hover { color: var(--fg-muted); background: var(--bg-hover); }
.fw__tab.is-active { color: var(--fg); background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line-soft); }
.fw__tab:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -1px; }
.fw__tab-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.fw__tab-icon { display: none; flex: none; width: 14px; height: 14px; stroke-width: 1.75; }
/* The linked items' count: the bottom panel tabs' quiet tag. */
.fw__count {
  flex: none;
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  color: var(--fg-muted);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 14px;
  text-align: center;
}
/* A release building or a workflow running (a turning ring), or one failed (a cross): small, in the text grade. */
.fw__mark { flex: none; display: grid; place-items: center; }
.fw__mark svg { width: 11px; height: 11px; stroke-width: 2.4; }
.fw__mark.is-running { color: var(--ripe-running-fg); }
.fw__mark.is-running svg { animation: fw-turn 2.4s linear infinite; }
.fw__mark.is-failed { color: var(--ripe-error-fg); }
@keyframes fw-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .fw__mark.is-running svg { animation: none; } }
/* A narrow window keeps the tabs: the forge's name gives way (it stays the tab list's label). */
@container (max-width: 334px) {
  .fw__head { padding-left: 6px; }
  .fw__title { display: none; }
}
/* Narrower still: the tabs not shown give way to their icons (each keeps its name as its label and tooltip). */
@container (max-width: 300px) {
  .fw__tab:not(.is-active) .fw__tab-label { display: none; }
  .fw__tab:not(.is-active) .fw__tab-icon { display: block; }
}

.fw__body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.fw-swap-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.fw-swap-enter-from { opacity: 0; transform: translateY(4px); }
</style>
