<script setup lang="ts">
import { CircleDashed, X } from 'lucide-vue-next'
import { useWorkspace, isForgeTool, TOOL_WIDTH } from '~/stores/workspace'
import { holdOverlay } from '~/composables/useOverlay'
import { useToolWindows } from '~/composables/useToolWindows'
import { pluginToolWindow } from '~/plugin-host/registry'
import { isPluginRef } from '~/plugin-host/ids'
import PluginToolWindow from '~/plugin-host/ui/PluginToolWindow.vue'

/**
 * The tool window beside the chats. This draws its one bar, the same for every tool: a tab each and the button
 * that closes it. Where the project runs stands apart from the tools, with its icon. What a tool shows is a body
 * below it (`m-tool`), whose own actions sit beside its search.
 */
const { t } = useI18n()
const ws = useWorkspace()
const { tools } = useToolWindows()
const uid = useId()
const root = ref<HTMLElement | null>(null)
const tabs = ref<HTMLElement | null>(null)
const current = computed(() => tools.value.find(x => x.active) ?? null)

/* A narrow window scrolls its tabs: the open one stays in view. */
watch(() => current.value?.key, async () => {
  await nextTick()
  tabs.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}, { immediate: true, flush: 'post' })

/** Arrow keys move along the tabs and show the one reached, as tabs do. */
function onKey(e: KeyboardEvent, i: number) {
  const n = tools.value.length
  const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
  if (next < 0) return
  e.preventDefault()
  tools.value[next]?.open()
  void nextTick(() => tabs.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}

let dragging = false
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let release = () => {}
function startResize(e: PointerEvent) {
  dragging = true
  release = holdOverlay()
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onResize(e: PointerEvent) {
  if (!dragging || !root.value) return
  const box = root.value.getBoundingClientRect()
  ws.setToolWidth(ws.placement.tools === 'right' ? box.right - e.clientX : e.clientX - box.left)
}
function endResize() {
  if (!dragging) return
  dragging = false
  release()
  ws.persist()
}
</script>

<template>
  <aside ref="root" class="tp" :class="{ 'is-left': ws.placement.tools === 'left' }" :style="{ '--tool-w': `${ws.toolWidth}px` }" :aria-label="current?.label ?? t('shell.tools.fallback')">
    <header class="m-bar">
      <div ref="tabs" class="m-tabs tp__tabs" role="tablist" :aria-label="t('shell.tools.label')">
        <template v-for="(tool, i) in tools" :key="tool.key">
          <span v-if="tool.apart" class="m-bar__sep tp__sep" aria-hidden="true" />
          <button
            :id="`${uid}-${tool.key}`"
            type="button"
            role="tab"
            class="m-tab is-short"
            :class="{ tp__place: tool.apart }"
            :aria-selected="tool.active"
            :aria-controls="`${uid}-body`"
            :aria-label="tool.aria"
            :tabindex="tool.active || (!current && i === 0) ? 0 : -1"
            :title="tool.title"
            @click="tool.open()"
            @keydown="onKey($event, i)"
          >
            <component :is="tool.icon" v-if="tool.apart" aria-hidden="true" />
            <span :class="{ 'm-cut': tool.apart }">{{ tool.label }}</span>
            <span v-if="tool.count" class="m-n" aria-hidden="true">{{ tool.count > 999 ? '999+' : tool.count }}</span>
            <CircleDashed v-if="tool.mark === 'running'" class="tp__mark is-run" aria-hidden="true" />
            <X v-else-if="tool.mark" class="tp__mark is-fail" aria-hidden="true" />
          </button>
        </template>
      </div>
      <div class="m-bar__e">
        <UiIconButton :label="t('shell.tools.close')" :shortcut="ws.keyLabel('tool-panel')" @click="ws.closeTool()"><X /></UiIconButton>
      </div>
    </header>
    <div :id="`${uid}-body`" class="tp__body" role="tabpanel" :aria-labelledby="current ? `${uid}-${current.key}` : undefined">
      <AppToolEnv v-if="ws.toolPanel === 'env'" />
      <FilesPanel v-else-if="ws.toolPanel === 'files'" />
      <AppForgePanel v-else-if="isForgeTool(ws.toolPanel)" />
      <OrchestratorRunPanel v-else-if="ws.toolPanel === 'run'" />
      <PluginToolWindow v-else-if="isPluginRef(ws.toolPanel)" :key="ws.toolPanel" :win="pluginToolWindow(ws.toolPanel)" />
      <GitPanel v-else />
    </div>
    <div
      class="tp__resize"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('shell.tools.resize')"
      @pointerdown="startResize"
      @pointermove="onResize"
      @pointerup="endResize"
      @pointercancel="endResize"
      @dblclick="ws.setToolWidth(TOOL_WIDTH); ws.persist()"
    />
  </aside>
</template>

<style scoped>
/* The chats keep about 400px beside it. */
.tp {
  position: relative;
  flex: none;
  width: min(var(--tool-w), max(272px, calc(100% - 400px)));
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 1px solid var(--line-soft);
  container: tool / inline-size;
}
.tp.is-left { border-left: 0; border-right: 1px solid var(--line-soft); }
.tp__tabs { overflow-x: auto; scrollbar-width: none; }
.tp__sep { align-self: center; }
/* A place can have a long name: it is cut before the tabs scroll, and in a narrow window its icon stands alone. */
.m-tab.tp__place { flex: 0 1 auto; min-width: 56px; }
@container tool (max-width: 320px) {
  .tp__sep { margin: 0; }
  .m-tab.tp__place { min-width: 32px; }
  .tp__place > .m-cut { display: none; }
}
.tp__mark { width: 12px !important; height: 12px !important; margin-left: -2px; stroke-width: 2.2 !important; }
.tp__mark.is-run { animation: tp-turn 2.4s linear infinite; }
@keyframes tp-turn { to { transform: rotate(360deg); } }
.tp__body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tp__resize { position: absolute; z-index: 5; top: 0; bottom: 0; left: -4px; width: 7px; cursor: col-resize; }
.is-left > .tp__resize { left: auto; right: -4px; }
.tp__resize::after { content: ''; position: absolute; inset: 0 3px; transition: background var(--dur-fast) var(--ease-out); }
.tp__resize:is(:hover, :active)::after { background: var(--line-strong); }
</style>
