<script setup lang="ts">
import type * as Monaco from 'monaco-editor'
import { X } from 'lucide-vue-next'
import { useThreads } from '~/stores/threads'
import { cssVar } from '~/utils/cssColor'
import { parseDecompiledTab, shortSymbol } from '~/utils/decompiledTabs'
import { MONACO_THEME, loadMonaco, type MonacoApi } from '~/composables/monaco'
import { widgetsOverBrowsers } from '~/composables/editorFeel'
import { decompiledReveals, decompiledSource } from '~/lsp/decompiled'

/**
 * A library's source as its language server decompiled it, opened by going to a definition in a
 * compiled assembly (UnityEngine, a NuGet package). Read-only: there is no file behind it. It lives
 * while the window does; the tab is not restored after a restart.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t, locale } = useI18n()
const threads = useThreads()

const tab = computed(() => parseDecompiledTab(props.tabId))
const source = computed(() => decompiledSource(props.tabId))
const name = computed(() => (source.value ? shortSymbol(source.value.symbol) : tab.value?.name ?? ''))

const host = ref<HTMLElement | null>(null)
let monaco: MonacoApi | null = null
let editor: Monaco.editor.IStandaloneCodeEditor | null = null
let widgets: ReturnType<typeof widgetsOverBrowsers> | null = null
let fontObserver: MutationObserver | null = null
const failed = ref<string | null>(null)
/** Each source's caret and scroll while another one is shown in this pane. */
const views = new Map<Monaco.editor.ITextModel, Monaco.editor.ICodeEditorViewState | null>()

const fontFamily = () => cssVar('--font-mono') || 'ui-monospace, monospace'
const readOnlyMessage = () => ({ value: t('files.decompiled.readOnlyHint') })
watch(locale, () => editor?.updateOptions({ readOnlyMessage: readOnlyMessage() }))
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

function show() {
  if (!editor) return
  const before = editor.getModel()
  const model = source.value?.model ?? null
  if (before === model) return reveal()
  if (before && !before.isDisposed()) views.set(before, editor.saveViewState())
  editor.setModel(model)
  if (!model) return
  editor.layout()
  const view = views.get(model)
  if (view) editor.restoreViewState(view)
  reveal()
  if (props.active) editor.focus()
}

/** Where a jump asked this source to show. */
function reveal() {
  const at = decompiledReveals[props.tabId]
  const model = editor?.getModel()
  if (!editor || !at || !model || model !== source.value?.model) return
  delete decompiledReveals[props.tabId]
  const pos = model.validatePosition(at)
  editor.setPosition(pos)
  editor.revealPositionInCenterIfOutsideViewport(pos)
  if (props.active) editor.focus()
}

async function setUp() {
  if (editor || !host.value) return
  try {
    monaco = await loadMonaco()
    await document.fonts?.load(`12.5px ${fontFamily()}`).catch(() => {})
    if (!host.value || editor) return
    editor = monaco.editor.create(host.value, {
      model: null,
      readOnly: true,
      readOnlyMessage: readOnlyMessage(),
      theme: MONACO_THEME,
      automaticLayout: true,
      fontFamily: fontFamily(),
      fontSize: 12.5,
      lineHeight: 20,
      fontLigatures: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      guides: { indentation: true, bracketPairs: false },
      padding: { top: 8, bottom: 8 },
      smoothScrolling: !reducedMotion(),
      fixedOverflowWidgets: true,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      stickyScroll: { enabled: true },
      lineDecorationsWidth: 14,
    })
    widgets = widgetsOverBrowsers(editor)
    monaco.editor.remeasureFonts()
    editor.onDidFocusEditorText(() => threads.focusPane(props.paneId))
    fontObserver = new MutationObserver(async () => {
      await document.fonts?.load(`12.5px ${fontFamily()}`).catch(() => {})
      editor?.updateOptions({ fontFamily: fontFamily() })
    })
    fontObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-font-mono'] })
    show()
  } catch (e) {
    failed.value = e instanceof Error ? e.message : String(e)
  }
}

onMounted(() => { if (source.value) void setUp() })
watch(source, async (now) => {
  if (!now) return editor?.setModel(null)
  if (!editor) return setUp()
  await nextTick()
  show()
})
watch(() => decompiledReveals[props.tabId], () => reveal())
watch(() => props.active, (active) => { if (active && editor?.getModel()) editor.focus() })

onBeforeUnmount(() => {
  widgets?.dispose()
  widgets = null
  fontObserver?.disconnect()
  // The model stays: the tab, a peek or the next jump may show it again.
  editor?.setModel(null)
  editor?.dispose()
  editor = null
})
</script>

<template>
  <section class="dcp" :aria-label="name ? t('files.decompiled.named', { name }) : t('files.decompiled.source')">
    <header class="m-bar dcp__head" :class="{ 'is-idle': split && !active }">
      <h2 class="m-name m-cut" :title="source?.symbol ?? name">{{ name }}</h2>
      <span v-if="source" class="dcp__from m-cut m-quiet" :title="source.assembly ? t('files.decompiled.fromTitle', { assembly: source.assembly }) : undefined">
        <i18n-t v-if="source.assembly" keypath="files.decompiled.from" tag="span" scope="global"><template #assembly><bdi>{{ source.assembly }}</bdi></template></i18n-t>
        <template v-else>{{ t('files.decompiled.plain') }}</template>
        · {{ t('files.decompiled.readOnly') }}
      </span>
      <div class="m-bar__e">
        <UiIconButton v-if="split" :label="t('files.editor.closePane')" @click.stop="threads.closePane(paneId)"><X /></UiIconButton>
      </div>
    </header>

    <div class="dcp__body">
      <div v-show="source && !failed" ref="host" class="dcp__editor monaco-component" />
      <div v-if="!source" class="dcp__empty">
        <p>{{ t('files.decompiled.gone') }}</p>
        <UiButton size="sm" @click="threads.closeTab(tabId)">{{ t('files.decompiled.closeTab') }}</UiButton>
      </div>
      <div v-else-if="failed" class="dcp__empty" role="alert">
        <p>{{ t('files.decompiled.failed', { error: failed }) }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dcp { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dcp__head { gap: 8px; padding-left: 16px; }
.dcp__head h2 { flex: 0 1 auto; margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); }
.dcp__head.is-idle { color: var(--fg-muted); }
.dcp__from { font-size: var(--text-xs); line-height: var(--lh-xs); }
.dcp__body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.dcp__editor { flex: 1; min-height: 0; }
.dcp__empty { display: grid; justify-items: start; gap: 4px; max-width: 560px; padding: 12px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.dcp__empty p { margin: 0; }
.dcp__empty .btn { margin-top: 8px; }
</style>
