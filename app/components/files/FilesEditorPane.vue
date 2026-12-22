<script setup lang="ts">
import type * as Monaco from 'monaco-editor'
import { Columns2, Eye, FolderTree, Globe, Image, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { closeFileTab, useFiles } from '~/stores/files'
import { useBrowser } from '~/stores/browser'
import { isBrowserFile } from '~/utils/fileIcons'
import { failureText } from '~/utils/autoSave'
import { parseFileTab } from '~/utils/fileTabs'
import { editorModel, type EditorModel } from '~/utils/editorModels'
import { cssVar } from '~/utils/cssColor'
import { MONACO_THEME, languageFor, loadMonaco, type MonacoApi } from '~/composables/monaco'
import { pluginLanguage } from '~/plugin-host/fileHooks'
import { mediaKind, svgSize, svgUrl } from '~/utils/imageFiles'
import { changeMarkers, type ChangeMarkers } from '~/composables/changeMarkers'
import { useGit } from '~/stores/git'
import { call } from '~/composables/useBackend'
import { baseName } from '~/utils/paths'
import { documentFor, needsNewModel, takePosition } from '~/composables/editorDocuments'
import { COMPLETION_OPTIONS, caretGlide, quickSuggestions, widgetsOverBrowsers } from '~/composables/editorFeel'
import { languageService } from '~/lsp/service'
import { lspLanguage } from '~/lsp/languages'
import { useLanguageServers } from '~/lsp/store'
import { isEnvPath } from '~/utils/envPath'
import { isMarkdownFile, type MarkdownView } from '~/utils/markdownPreview'
import { holdOverlay } from '~/composables/useOverlay'
import FilesLanguageStatus from './FilesLanguageStatus.vue'
import FilesMarkdownPreview from './FilesMarkdownPreview.vue'
import FilesMediaView from './FilesMediaView.vue'

/**
 * A project file open in the main pane, edited with Monaco. Pictures open in
 * the image viewer instead, and video and sound in the media viewer; an SVG shows
 * as a picture with its source (in
 * Monaco) one switch away, and the picture follows unsaved edits. A Markdown file can show its
 * preview beside the editor or on its own (`FilesMarkdownPreview`), following unsaved edits and
 * scrolling with the editor. Each tab keeps
 * its own model (edits, undo, scroll) while it is open; the store holds what
 * is on disk and decides when a save would overwrite someone else's change.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const files = useFiles()
const git = useGit()
const browsers = useBrowser()
const servers = useLanguageServers()

const tab = computed(() => parseFileTab(props.tabId))
const file = computed(() => files.file(props.tabId))
/** The file can be shown as text. */
const editable = computed(() => !!file.value && !file.value.error && !file.value.binary && !file.value.tooLarge && file.value.disk !== null)
const kind = computed(() => (tab.value ? mediaKind(tab.value.file) : null))
/** An SVG showing as a picture rather than as code. */
const svgPreview = computed(() => kind.value === 'svg' && editable.value && file.value?.view !== 'code')

/** A Markdown file, shown as text: it has a preview. */
const markdown = computed(() => !!tab.value && editable.value && isMarkdownFile(tab.value.file))
/** A file the built-in browser can show in a local project: it can open in Mango's browser. */
const browserFile = computed(() => !!tab.value && isBrowserFile(tab.value.file) && !isEnvPath(tab.value.projectPath))
/** The editor alone, the editor with the preview beside it, or the preview alone. */
const mdView = computed<MarkdownView>(() => (markdown.value ? file.value?.markdown ?? 'code' : 'code'))
/** The editor is out of sight: it must not take the keyboard. */
const hidesEditor = computed(() => svgPreview.value || mdView.value === 'preview')

/** The SVG or Markdown as the editor has it (unsaved edits included), for the picture or the preview. */
const svgText = ref('')
const mdText = ref('')
let textTimer: ReturnType<typeof setTimeout> | undefined
function readText() {
  clearTimeout(textTimer)
  const svg = kind.value === 'svg'
  if (!svg && !markdown.value) return
  const entry = editorModel(props.tabId)
  const text = entry && !entry.model.isDisposed() ? entry.model.getValue() : file.value?.disk ?? ''
  if (svg) svgText.value = text
  else mdText.value = text
}
watch(() => [props.tabId, file.value?.version, file.value?.view, markdown.value] as const, readText, { immediate: true })
onBeforeUnmount(() => clearTimeout(textTimer))

/** What the image viewer shows, if anything. */
const picture = computed(() => {
  const f = file.value
  if (!f || f.error) return null
  if (kind.value === 'raster' && f.image) return { src: f.image, vector: false, intrinsic: null }
  if (svgPreview.value) return { src: svgUrl(svgText.value), vector: true, intrinsic: svgSize(svgText.value) }
  return null
})

/** What the media viewer shows, if anything. */
const playback = computed(() => {
  const f = file.value
  if (!f || f.error || !f.media) return null
  if (kind.value !== 'video' && kind.value !== 'audio') return null
  return { src: f.media, kind: kind.value, size: f.size }
})

const host = ref<HTMLElement | null>(null)
let monaco: MonacoApi | null = null
let editor: Monaco.editor.IStandaloneCodeEditor | null = null
let fontObserver: MutationObserver | null = null
let shownTab: string | null = null
/** The model entry behind `shownTab`; held itself, as a rename gives it another tab id. */
let shownEntry: EditorModel | null = null
let contentSub: Monaco.IDisposable | null = null
let markers: ChangeMarkers | null = null
let caret: ReturnType<typeof caretGlide> | null = null
let widgets: ReturnType<typeof widgetsOverBrowsers> | null = null
const failed = ref<string | null>(null)

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
/** Mango's Animations setting, as resolved on the root (`ws.applyTheme`): "Full" is full whatever the OS says. */
const motion = ref(true)
const readMotion = () => { motion.value = document.documentElement.dataset.motion !== 'reduced' }
readMotion()
const glides = computed(() => ws.editorSmoothCaret && motion.value)

/** The minimap (Settings > Editor): blocks rather than letters, its slider only on hover, so it stays quiet. */
function minimapOptions(): Monaco.editor.IEditorMinimapOptions {
  return { enabled: ws.editorMinimap, renderCharacters: false, showSlider: 'mouseover', maxColumn: 100, scale: 1, size: 'proportional' }
}
watch(() => ws.editorMinimap, () => editor?.updateOptions({ minimap: minimapOptions() }))
/** The fade is motion too. */
const blinking = () => (motion.value ? 'smooth' : 'blink')
watch(motion, () => editor?.updateOptions({ cursorBlinking: blinking() }))

function fontFamily() {
  return cssVar('--font-mono') || 'ui-monospace, monospace'
}

/** The shown model's Monaco language. */
const language = ref<string | null>(null)
/** Monaco has loaded (it is not reactive itself). */
const monacoReady = ref(false)
function applyLanguage(model: Monaco.editor.ITextModel) {
  language.value = model.getLanguageId()
  editor?.updateOptions({ quickSuggestions: quickSuggestions(language.value) })
}

/** A clean file renamed to another kind of script waits for a model with the new name. */
const modelDue = computed(() => {
  const f = file.value
  const entry = f && !f.dirty && !f.saving ? editorModel(props.tabId) : null
  return !!entry && needsNewModel(entry, f!.file)
})

/* A plugin gave this kind of file a language (or took it back): plugins start after the tabs are back. */
watch(() => (tab.value ? pluginLanguage(tab.value.file) : null), () => {
  const model = editorModel(props.tabId)?.model
  if (!monaco || !tab.value || !model || model.isDisposed()) return
  monaco.editor.setModelLanguage(model, languageFor(monaco, tab.value.file))
  if (editor?.getModel() === model) applyLanguage(model)
})

function syncDirty() {
  const entry = shownTab ? editorModel(shownTab) : null
  if (!entry || !shownTab) return
  // Still being brought up to date with the disk (`reloadDocument`): that is no edit.
  if (entry.loadedVersion !== files.file(shownTab)?.version) return
  files.setDirty(shownTab, entry.model.getAlternativeVersionId() !== entry.savedVersion)
}

/**
 * A field has the keyboard (a name in the Files tree, the commit message). An editor can arrive seconds
 * after it was asked for: what is being typed would end up in its file.
 */
function typingElsewhere() {
  const el = document.activeElement
  return !!el?.matches('input, textarea, [contenteditable="true"]') && !el.closest('.monaco-editor')
}

/**
 * Put the current tab's model in the editor, keeping the previous one's scroll and cursor. Also after
 * a reload from disk: then scroll, cursor and keyboard focus stay as they are.
 */
function show() {
  if (!editor || !monaco) return
  const before = editor.getModel()
  if (shownEntry && before && shownEntry.model === before) shownEntry.viewState = editor.saveViewState()
  caret?.still()
  const doc = editable.value && file.value ? documentFor(monaco, props.tabId, file.value) : null
  const model = doc?.entry.model ?? null
  const switched = before !== model || shownTab !== props.tabId
  if (before !== model) editor.setModel(model)
  // It may have been hidden until just now: measure it, or a line is revealed in a viewport of nothing.
  if (switched && model) editor.layout()
  shownTab = model ? props.tabId : null
  shownEntry = doc?.entry ?? null
  doc?.replaced?.dispose()
  if (!model) return
  languageService()?.track()
  applyLanguage(model)
  if (switched && doc!.entry.viewState) editor.restoreViewState(doc!.entry.viewState)
  syncDirty()
  readText()
  void loadBase()
  revealAsked()
  // A hidden editor must not take the keyboard: typing would change a file nobody is looking at.
  if (switched && props.active && !hidesEditor.value && !files.deleting.length && !typingElsewhere()) editor.focus()
}

/** A line someone asked to see (`files.revealLine`, a plugin's `openFile`): scroll there and put the cursor on it. */
function revealAsked() {
  const line = files.lines[props.tabId]
  const model = editor?.getModel()
  if (!editor || !line || !model || shownTab !== props.tabId) return
  delete files.lines[props.tabId]
  // A jump to a definition knows the column too.
  const exact = takePosition(props.tabId, line)
  const at = model.validatePosition(exact ?? { lineNumber: line, column: 1 })
  editor.setPosition(at)
  if (exact) editor.revealPositionInCenterIfOutsideViewport(at)
  else editor.revealPositionInCenter(at)
}
watch(() => files.lines[props.tabId], revealAsked)

async function setUp() {
  if (editor || !host.value) return
  try {
    monaco = await loadMonaco()
    monacoReady.value = true
    // Measure glyphs with the real font, not a fallback that is about to be swapped.
    await document.fonts?.load(`12.5px ${fontFamily()}`).catch(() => {})
    if (!host.value || editor) return
    editor = monaco.editor.create(host.value, {
      model: null,
      theme: MONACO_THEME,
      automaticLayout: true,
      fontFamily: fontFamily(),
      fontSize: 12.5,
      lineHeight: 20,
      fontLigatures: false,
      minimap: minimapOptions(),
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      bracketPairColorization: { enabled: false },
      // The models colour the brackets, and standalone Monaco tells them only under the flat key.
      ...{ 'bracketPairColorization.enabled': false },
      guides: { indentation: true, bracketPairs: false },
      // A language server's word on what names are (a class, a method), coloured by the theme.
      ...{ 'semanticHighlighting.enabled': true },
      padding: { top: 8, bottom: 8 },
      smoothScrolling: !reducedMotion(),
      // Mango's own glide (`caretGlide`): Monaco's is too short to see, and runs while the page moves.
      cursorSmoothCaretAnimation: 'off',
      cursorBlinking: blinking(),
      ...COMPLETION_OPTIONS,
      fixedOverflowWidgets: true,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      stickyScroll: { enabled: true },
      lineDecorationsWidth: 14,
    })
    markers = changeMarkers(monaco, editor)
    caret = caretGlide(monaco, editor, () => glides.value)
    widgets = widgetsOverBrowsers(editor)
    monaco.editor.remeasureFonts()
    contentSub = editor.onDidChangeModelContent(() => {
      syncDirty()
      if (kind.value === 'svg' || markdown.value) { clearTimeout(textTimer); textTimer = setTimeout(readText, 120) }
    })
    editor.onDidScrollChange((e) => { if (e.scrollTopChanged) editorScrolled() })
    editor.onDidFocusEditorText(() => threads.focusPane(props.paneId))
    // A new code font (Settings > Appearance) reaches the open editor too.
    fontObserver = new MutationObserver(async () => {
      caret?.still()
      await document.fonts?.load(`12.5px ${fontFamily()}`).catch(() => {})
      editor?.updateOptions({ fontFamily: fontFamily() })
    })
    fontObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-font-mono'] })
    show()
  } catch (e) {
    failed.value = e instanceof Error ? e.message : String(e)
  }
}

const motionObserver = new MutationObserver(readMotion)
onMounted(() => {
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
  if (editable.value) void setUp()
})

// Opened before the read finished, switched to another file tab in this pane, or reloaded from disk.
watch(() => [props.tabId, editable.value, file.value?.version, modelDue.value] as const, async () => {
  if (!editable.value) {
    if (editor) { editor.setModel(null); shownTab = null; shownEntry = null }
    return
  }
  if (!editor) return setUp()
  // Once `v-show` has shown it: the editor of a file that was still loading cannot take the keyboard before.
  await nextTick()
  if (editable.value) show()
})

// Not for a pane that comes forward because a file was deleted: the next Delete would edit this one.
watch(() => props.active, (active) => { if (active && editor && shownTab && !hidesEditor.value && !files.deleting.length) editor.focus() })

/* ---------- change markers ---------- */

/**
 * The committed version each tab was compared with, and the commit it was read at: read again
 * once HEAD moves (a commit, a checkout), as far as the Changes view has seen.
 */
const bases = new Map<string, { head: string; text: string | null }>()
const head = computed(() => (tab.value ? git.status(tab.value.projectPath)?.head ?? '' : ''))

async function loadBase() {
  const id = props.tabId
  const at = tab.value
  if (!markers || !at || shownTab !== id) return
  const now = head.value
  let entry = bases.get(id)
  if (!entry || entry.head !== now) {
    // No committed version, or none readable: no markers.
    const text = await call('git_base', { path: at.projectPath, file: at.file }).catch(() => null)
    entry = { head: now, text }
    bases.set(id, entry)
  }
  if (markers && shownTab === id) markers.setBase(entry.text)
}
watch(head, () => void loadBase())

function setView(view: 'preview' | 'code') {
  files.setView(props.tabId, view)
  if (view === 'code') nextTick(() => editor?.focus())
}

/* ---------- the Markdown preview ---------- */

/** The two preview buttons: pressed again, the editor is alone. */
function setMdView(to: MarkdownView) {
  const view = mdView.value === to ? 'code' : to
  files.setMarkdownView(props.tabId, view)
  if (view !== 'preview') nextTick(() => editor?.focus())
}

const preview = ref<InstanceType<typeof FilesMarkdownPreview> | null>(null)
/** The editor's share of the pane beside the preview. */
const mdSplit = ref(0.5)
const body = ref<HTMLElement | null>(null)
let dragging = false
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let releaseDrag = () => {}
function onDividerDown(e: PointerEvent) {
  dragging = true
  releaseDrag = holdOverlay()
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onDividerMove(e: PointerEvent) {
  if (!dragging || !body.value) return
  const r = body.value.getBoundingClientRect()
  mdSplit.value = Math.min(0.8, Math.max(0.2, (e.clientX - r.left) / r.width))
}
function onDividerUp() {
  if (!dragging) return
  dragging = false
  releaseDrag()
}
function onDividerKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0
  if (!step) return
  e.preventDefault()
  mdSplit.value = Math.min(0.8, Math.max(0.2, mdSplit.value + step))
}
onBeforeUnmount(onDividerUp)

/** The source line at the top of the editor (fractional), and whether it is scrolled to its end. */
function editorPlace(): { line: number; end: boolean } | null {
  const model = editor?.getModel()
  if (!editor || !model) return null
  const top = editor.getScrollTop()
  const end = top > 0 && top >= editor.getScrollHeight() - editor.getLayoutInfo().height - 1
  const line = editor.getVisibleRanges()[0]?.startLineNumber ?? 1
  const at = editor.getTopForLineNumber(line)
  const next = line < model.getLineCount() ? editor.getTopForLineNumber(line + 1) : at + 20
  return { line: line + Math.max(0, Math.min(1, (top - at) / Math.max(1, next - at))), end }
}

/** The top the editor was last scrolled to by the preview: its own scroll event is not the user's. */
let editorDriven: number | null = null

function editorScrolled() {
  if (!editor) return
  if (editorDriven !== null && Math.abs(editor.getScrollTop() - editorDriven) < 2) { editorDriven = null; return }
  editorDriven = null
  syncPreview()
}

/** Bring the preview to the editor's place (the editor leads). */
function syncPreview() {
  if (mdView.value !== 'split') return
  const at = editorPlace()
  if (at) preview.value?.scrollToLine(at.line, at.end)
}

/** The user scrolled the preview: the editor follows. */
function previewScrolled(line: number, end: boolean) {
  const model = editor?.getModel()
  if (mdView.value !== 'split' || !editor || !model || !monaco) return
  const max = editor.getScrollHeight() - editor.getLayoutInfo().height
  let top = max
  if (!end) {
    const count = model.getLineCount()
    const l = Math.max(1, Math.min(count, Math.floor(line)))
    const at = editor.getTopForLineNumber(l)
    const next = l < count ? editor.getTopForLineNumber(l + 1) : at
    top = at + (line - l) * (next - at)
  }
  top = Math.round(Math.max(0, Math.min(max, top)))
  if (Math.abs(editor.getScrollTop() - top) < 1) return
  editorDriven = top
  editor.setScrollTop(top, monaco.editor.ScrollType.Immediate)
}

/** Double-clicked in the preview: the editor shows that line, beside it. */
function revealFromPreview(line: number) {
  if (mdView.value === 'preview') files.setMarkdownView(props.tabId, 'split')
  files.revealLine(props.tabId, line)
  nextTick(() => editor?.focus())
}

onBeforeUnmount(() => {
  if (editor && shownEntry && !shownEntry.model.isDisposed()) shownEntry.viewState = editor.saveViewState()
  contentSub?.dispose()
  markers?.dispose()
  markers = null
  caret?.dispose()
  caret = null
  widgets?.dispose()
  widgets = null
  motionObserver.disconnect()
  // The model stays (the tab is still open); only this view of it goes.
  editor?.setModel(null)
  fontObserver?.disconnect()
  editor?.dispose()
  editor = null
})

/* ---------- actions ---------- */

/* "Save before closing?" takes the keyboard: focus goes to Save, Escape cancels. */
const closeSave = ref<{ $el: HTMLElement } | null>(null)
watch(() => file.value?.closing, async (closing) => {
  if (!closing) return
  await nextTick()
  closeSave.value?.$el?.focus()
})

const f = file
async function save() {
  if (f.value?.dirty) await files.save(props.tabId)
}
async function saveAndClose() {
  // Text typed while it saved is not saved: then it stays open.
  if (await files.save(props.tabId) && !files.isDirty(props.tabId)) closeFileTab(props.tabId)
}
async function openInBrowser() {
  const at = tab.value
  if (!at) return
  if (f.value?.dirty && !(await files.save(props.tabId))) return
  await browsers.openLocalFile(at.projectPath, at.file)
}
function discardAndClose() {
  closeFileTab(props.tabId)
}
async function overwrite() {
  await files.save(props.tabId, true)
}
async function reload() {
  await files.revert(props.tabId)
  // The bar that had the keyboard is gone.
  await nextTick()
  if (props.active && !typingElsewhere()) editor?.focus()
}
/**
 * Open the Files tool window with `rel` (this file, or a folder above it) selected. Once the window is up: one that
 * only now appears selects the open file by itself (when it follows it), and this is asked for after that.
 */
async function showInFiles(rel: string) {
  const at = tab.value?.projectPath
  if (!at) return
  ws.openTool('files')
  await nextTick()
  void files.reveal(at, rel)
}
function revealInTree() {
  if (tab.value) void showInFiles(tab.value.file)
}
/** A breadcrumb was pressed: its folder (the `i`th) is selected in the Files tool window. */
function revealCrumb(i: number) {
  void showInFiles(crumbs.value.slice(0, i + 1).join('/'))
}

function formatSize(n: number) {
  if (n < 1024) return t('files.editor.bytes', n)
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/* ---------- saving, as the header tells it */

/** With autosave only a save slow enough to wonder about gets a word. */
const SLOW_SAVE_MS = 1500
const savingSlowly = ref(false)
let slowTimer: ReturnType<typeof setTimeout> | undefined
watch(() => [props.tabId, !!file.value?.saving] as const, ([, saving]) => {
  clearTimeout(slowTimer)
  savingSlowly.value = false
  if (saving) slowTimer = setTimeout(() => (savingSlowly.value = true), SLOW_SAVE_MS)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(slowTimer))

/** The folders above the file, for the breadcrumbs (the tab's `dir` is relative to the project). */
const crumbs = computed(() => (tab.value?.dir ? tab.value.dir.split(/[\/]/).filter(Boolean) : []))
/** The language's own name (TypeScript, Rust…), as Monaco knows it. */
const languageName = computed(() => {
  const id = language.value
  if (!id || id === 'plaintext' || !monacoReady.value) return ''
  return monaco?.languages.getLanguages().find(l => l.id === id)?.aliases?.[0] ?? ''
})

const state = computed(() => {
  const x = f.value
  if (!x || x.loading && x.disk === null) return ''
  if (x.saving && (!ws.editorAutoSave || savingSlowly.value)) return t('files.editor.saving')
  if (files.showsUnsaved(props.tabId)) return t('files.editor.modified')
  return ''
})

/* ---------- the language server */

const server = computed(() => {
  const at = tab.value
  if (!at || !editable.value || !language.value || isEnvPath(at.projectPath) || !ws.editorLanguageServers) return null
  return servers.serverFor(lspLanguage(at.file, language.value))
})
/** The server's own word stands in the header: the language's name would say it twice. */
const serverSpeaks = computed(() => {
  const v = server.value && tab.value ? servers.session(server.value.id, tab.value.projectPath) : null
  return !!v && v.state !== 'stopped'
})
/** Every server that answers for the file, its own first (a .vue file's has TypeScript's beside it). */
const fileServers = computed(() => (server.value && tab.value && language.value ? servers.serversFor(lspLanguage(tab.value.file, language.value)) : []))
/** What an answer binds (`setConsent`): the project, or a folder that is no worktree of it. Not known until looked at. */
const consentFor = computed(() => (tab.value ? servers.folders[tab.value.projectPath]?.project : undefined))
/** An installed server fits this file and that project has not answered yet. */
const asksConsent = computed(() =>
  !!server.value && !!tab.value && !!consentFor.value && !svgPreview.value && !failed.value && servers.consentOf(tab.value.projectPath) === null)

/** A yes is for every language server there: the question names where, not this file's server. */
const consent = computed(() => {
  const path = consentFor.value
  const root = tab.value?.projectPath
  if (!path || !root) return null
  const project = ws.openProjects.find(p => p.path === path)
  // A chat's folder that is no git worktree of the project answers for itself alone.
  const alone = path === root && threads.ownerOf(root) !== root
  const scope = alone ? 'folder' : 'project'
  const worktrees = !alone && project?.isGit && (project.vcs ?? 'git') === 'git'
  return {
    scope,
    name: project?.name ?? baseName(path),
    covers: alone
      ? t('files.consent.coversFolder')
      : !worktrees
          ? t('files.consent.coversProject')
          // A yes given in a worktree binds that one too.
          : path === root ? t('files.consent.coversWorktrees') : t('files.consent.coversWorktree'),
  }
})

function answerConsent(on: boolean) {
  if (tab.value) servers.setConsent(tab.value.projectPath, on)
  nextTick(() => editor?.focus())
}
</script>

<template>
  <section class="fe" :aria-label="tab ? t('files.editor.editing', { file: tab.file }) : t('files.editor.label')">
    <header v-if="tab" class="m-bar fe__head" :class="{ 'is-idle': split && !active }">
      <!-- Where the file is: its folders, then the file itself. Each shows itself in the Files tool window. -->
      <nav class="fe__path" :aria-label="t('files.editor.path')">
        <span v-if="crumbs.length" class="fe__dir"><bdi><template v-for="(part, i) in crumbs" :key="i"><button
          type="button"
          class="fe__crumb"
          :title="t('files.editor.showCrumb', { name: crumbs.slice(0, i + 1).join('/') })"
          @click="revealCrumb(i)"
        >{{ part }}</button>/</template></bdi></span>
        <h2 class="fe__name"><button type="button" class="fe__crumb m-name" :title="t('files.editor.showCrumb', { name: tab.file })" @click="revealInTree">{{ tab.name }}</button></h2>
      </nav>
      <span v-if="state" class="fe__state">{{ state }}</span>
      <div class="m-bar__e">
        <FilesLanguageStatus v-if="server" :key="server.id" class="fe__server" :servers="fileServers" :root="tab.projectPath" />
        <span v-if="languageName && editable && !svgPreview && !serverSpeaks" class="fe__lang">{{ languageName }}</span>
        <UiButton v-if="kind !== 'raster' && kind !== 'video' && kind !== 'audio' && !ws.editorAutoSave" size="sm" variant="ghost" :disabled="!f?.dirty || f?.saving" :title="ws.withKey(t('common.actions.save'), 'save-file')" @click="save">{{ t('common.actions.save') }}</UiButton>
        <UiIconButton v-if="kind === 'svg' && editable" :label="t('files.editor.asPicture')" :active="svgPreview" @click="setView(svgPreview ? 'code' : 'preview')"><Image /></UiIconButton>
        <template v-if="markdown">
          <UiIconButton :label="t('files.editor.markdown.split')" :shortcut="ws.keyLabel('markdown-preview')" :active="mdView === 'split'" @click="setMdView('split')"><Columns2 /></UiIconButton>
          <UiIconButton :label="t('files.editor.markdown.preview')" :active="mdView === 'preview'" @click="setMdView('preview')"><Eye /></UiIconButton>
        </template>
        <UiIconButton v-if="browserFile" :label="t('files.menu.openInBrowser')" @click="openInBrowser"><Globe /></UiIconButton>
        <UiIconButton :label="t('files.editor.showInFiles')" @click="revealInTree"><FolderTree /></UiIconButton>
        <UiIconButton v-if="split" :label="t('files.editor.closePane')" @click.stop="threads.closePane(paneId)"><X /></UiIconButton>
      </div>
    </header>

    <FilesPaneBar v-if="f?.closing" :tone="f.saveError ? 'fail' : undefined" role="alertdialog" :aria-label="t('files.editor.unsavedIn', { name: tab?.name })" @keydown.esc.stop.prevent="files.cancelClose(tabId)">
      <template v-if="f.saveError">{{ t('files.editor.notSaved', { name: tab?.name, error: failureText(f.saveError) }) }}</template>
      <i18n-t v-else keypath="files.editor.saveBeforeClosing" tag="span" scope="global"><template #name><span class="m-name">{{ tab?.name }}</span></template></i18n-t>
      <template #actions>
        <UiButton size="sm" variant="ghost" @click="files.cancelClose(tabId)">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton size="sm" variant="danger" @click="discardAndClose">{{ t('files.editor.dontSave') }}</UiButton>
        <UiButton ref="closeSave" size="sm" variant="primary" :loading="f.saving" @click="saveAndClose">{{ t('common.actions.save') }}</UiButton>
      </template>
    </FilesPaneBar>
    <FilesPaneBar v-else-if="f?.conflict" tone="wait" role="alert">
      {{ t('files.editor.changedOnDisk', { name: tab?.name }) }}
      <template #actions>
        <UiButton size="sm" variant="danger" @click="reload">{{ t('files.editor.discardEdits') }}</UiButton>
        <UiButton size="sm" variant="danger" :loading="f.saving" @click="overwrite">{{ t('files.editor.overwrite') }}</UiButton>
      </template>
    </FilesPaneBar>
    <FilesPaneBar v-else-if="f?.saveError" tone="fail" role="alert">
      {{ failureText(f.saveError) }}
      <template #actions>
        <!-- With autosave it stays until the text is saved: nothing else says it is not. -->
        <UiButton v-if="ws.editorAutoSave" size="sm" :loading="f.saving" @click="save">{{ t('common.actions.retry') }}</UiButton>
        <UiButton v-else size="sm" variant="ghost" @click="f.saveError = null">{{ t('files.editor.dismiss') }}</UiButton>
      </template>
    </FilesPaneBar>
    <FilesPaneBar v-else-if="asksConsent && consent" role="region" :aria-label="t('files.consent.label', { name: consent.name })">
      <i18n-t :keypath="consent.scope === 'folder' ? 'files.consent.askFolder' : 'files.consent.askProject'" tag="span" scope="global"><template #name><span class="m-name">{{ consent.name }}</span></template></i18n-t>
      <template #actions>
        <UiButton size="sm" variant="ghost" :title="t('files.consent.offTitle')" @click="answerConsent(false)">{{ consent.scope === 'folder' ? t('files.consent.offFolder') : t('files.consent.offProject') }}</UiButton>
        <UiButton size="sm" :title="consent.covers" @click="answerConsent(true)">{{ consent.scope === 'folder' ? t('files.consent.onFolder') : t('files.consent.onProject') }}</UiButton>
      </template>
    </FilesPaneBar>

    <div ref="body" class="fe__body" :class="{ 'is-md-split': markdown && !failed && mdView === 'split' }" :style="{ '--md-split': `${mdSplit * 100}%` }">
      <div v-show="editable && !failed && !hidesEditor" ref="host" class="fe__editor monaco-component" :data-motion-full="motion ? '' : null" />
      <template v-if="markdown && !failed && mdView !== 'code' && tab">
        <div
          v-if="mdView === 'split'"
          class="fe__divider"
          role="separator"
          aria-orientation="vertical"
          tabindex="0"
          :aria-label="t('files.editor.markdown.resize')"
          :aria-valuenow="Math.round(mdSplit * 100)"
          aria-valuemin="20"
          aria-valuemax="80"
          @pointerdown="onDividerDown"
          @pointermove="onDividerMove"
          @pointerup="onDividerUp"
          @pointercancel="onDividerUp"
          @keydown="onDividerKey"
        />
        <div class="fe__preview">
          <FilesMarkdownPreview
            ref="preview"
            :text="mdText"
            :project-path="tab.projectPath"
            :file="tab.file"
            @scrolled="previewScrolled"
            @rendered="syncPreview"
            @reveal="revealFromPreview"
          />
        </div>
      </template>
      <FilesImageView
        v-if="picture && tab"
        :src="picture.src"
        :name="tab.name"
        :size="f?.size ?? 0"
        :vector="picture.vector"
        :intrinsic="picture.intrinsic"
      />
      <FilesMediaView
        v-else-if="playback && tab"
        :src="playback.src"
        :name="tab.name"
        :kind="playback.kind"
        :size="playback.size"
      />
      <div v-else-if="failed" class="fe__note" role="alert">
        <p>{{ t('files.editor.couldNotStart') }}</p>
        <p class="m-second selectable">{{ failed }}</p>
      </div>
      <template v-else-if="!editable">
        <div v-if="!f || f.loading" class="fe__skeleton" aria-busy="true" :aria-label="t('files.editor.opening')">
          <span v-for="w in [62, 44, 71, 38, 55, 66, 30]" :key="w" :style="{ width: `${w}%` }" />
        </div>
        <div v-else-if="f.error" class="fe__note" role="alert">
          <p>{{ t('files.editor.couldNotOpen', { name: tab?.name }) }}</p>
          <p class="m-second selectable">{{ f.error }}</p>
          <UiButton size="sm" @click="files.read(tabId)">{{ t('common.actions.retry') }}</UiButton>
        </div>
        <FilesBinaryView
          v-else-if="tab && (f.binary || f.tooLarge)"
          :key="tabId"
          :root="tab.projectPath"
          :file="tab.file"
          :size="formatSize(f.size)"
          :too-large="f.tooLarge"
        />
      </template>
    </div>
  </section>
</template>

<style scoped>
.fe { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.fe__head { padding-left: 16px; }
.fe__head.is-idle { color: var(--fg-muted); }
/* The folders give way first, from the start; the name only when nothing else is left. */
.fe__path { display: flex; min-width: 0; font-size: var(--text-sm); line-height: var(--lh-sm); white-space: nowrap; }
.fe__dir { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; direction: rtl; }
.fe__name { display: flex; flex: 0 1 auto; min-width: 0; margin: 0; font-size: inherit; line-height: inherit; font-weight: 400; }
.fe__crumb { border-radius: var(--radius-xs); font: inherit; color: inherit; cursor: pointer; }
.fe__crumb.m-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--strong); }
.fe__crumb:hover { text-decoration: underline; text-underline-offset: 3px; }
.fe__crumb:focus-visible { outline-offset: -2px; }
.fe__state, .fe__lang { flex: none; margin: 0 8px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); white-space: nowrap; }
@container pane (max-width: 620px) {
  .fe__dir, .fe__lang { display: none; }
}

.fe__body { position: relative; flex: 1; min-height: 0; }
.fe__editor { position: absolute; inset: 0; }

/* Markdown: the preview alone fills the body; beside the editor it takes the right part, past a divider. */
.fe__preview { position: absolute; inset: 0; }
.fe__body.is-md-split .fe__editor { right: calc(100% - var(--md-split)); }
.fe__body.is-md-split .fe__preview { left: var(--md-split); border-left: 1px solid var(--line-soft); }
.fe__divider { position: absolute; top: 0; bottom: 0; left: calc(var(--md-split) - 3px); z-index: 2; width: 7px; cursor: col-resize; touch-action: none; outline: none; }
.fe__divider::after { content: ''; position: absolute; top: 0; bottom: 0; left: 3px; width: 1px; }
.fe__divider:hover::after, .fe__divider:active::after { background: var(--line-strong); }
.fe__divider:focus-visible::after { left: 2px; width: 3px; background: var(--focus-ring); }

.fe__skeleton { display: grid; gap: 10px; padding: 13px 0 0 64px; }
.fe__skeleton span { height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }

.fe__note { display: grid; justify-items: start; gap: 4px; max-width: 560px; padding: 12px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.fe__note p { margin: 0; }
.fe__note .btn { margin-top: 8px; }
</style>

<style>
/* Change markers (composables/changeMarkers.ts): Monaco's own DOM, so not scoped. */
.monaco-editor .mango-change { cursor: pointer; }
.monaco-editor .mango-change::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 4px;
  width: 3px;
  background: var(--mark);
  transition: width var(--dur-fast) var(--ease-out);
}
.monaco-editor .mango-change:hover::before { width: 5px; }
.monaco-editor .mango-change--add { --mark: var(--diff-add-fg); }
.monaco-editor .mango-change--mod { --mark: var(--accent-ink); }
/* Removed lines: a wedge on the line they stood before. */
.monaco-editor .mango-change--del::before,
.monaco-editor .mango-change--del:hover::before {
  top: -4px;
  bottom: auto;
  width: 0;
  height: 0;
  border-radius: 0;
  background: none;
  border-style: solid;
  border-width: 4px 0 4px 6px;
  border-color: transparent transparent transparent var(--diff-del-fg);
}
.monaco-editor .mango-change--del.is-end::before { top: auto; bottom: -4px; }
.monaco-editor .mango-change-peek { box-sizing: border-box; padding: 4px 0; z-index: 3; }

/*
 * The caret's glide, on only while `caretGlide` says it was sent somewhere. Long enough to see across
 * one character, quick enough at the start to keep up with key repeat. `!important` outdoes base.css's
 * rule for the OS's reduced motion: the class is never set when Mango's motion is reduced.
 */
.fe__editor.is-caret-gliding .monaco-editor .cursors-layer > .cursor {
  transition-property: top, left;
  transition-duration: var(--dur-med) !important;
  transition-timing-function: var(--ease-out);
}
/* The same rule would freeze the blink when Animations is Full over the OS's setting. */
.fe__editor[data-motion-full] .monaco-editor .cursors-layer.cursor-smooth {
  animation-duration: 0.5s !important;
  animation-iteration-count: 20 !important;
}

/* Monaco's floating widgets, as Mango's floating layers. */
.fe__editor .monaco-editor {
  font-family: var(--font-ui);
  --monaco-monospace-font: var(--font-mono);
  --vscode-cornerRadius-large: var(--radius-lg);
  --vscode-cornerRadius-medium: var(--radius-sm);
  --vscode-cornerRadius-small: var(--radius-xs);
}
.fe__editor .monaco-editor .suggest-widget:not(.message),
.fe__editor .monaco-editor .suggest-widget.message,
.fe__editor .monaco-editor .suggest-details-container .suggest-details,
.fe__editor .monaco-editor .monaco-hover.workbench-hover,
.fe__editor .monaco-editor .monaco-resizable-hover,
.fe__editor .monaco-editor .parameter-hints-widget {
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-pop);
}
.fe__editor .monaco-editor .suggest-widget,
.fe__editor .monaco-editor .suggest-details-container,
.fe__editor .monaco-editor .monaco-hover,
.fe__editor .monaco-editor .parameter-hints-widget {
  font-variant-ligatures: none;
}
/* Peek's list is lines of code. */
.fe__editor .monaco-editor .ref-tree .monaco-tl-contents > .monaco-highlighted-label {
  font-family: var(--monaco-monospace-font);
  font-variant-ligatures: none;
}
/* Peek's close is a button, if an <a> to Monaco. */
.fe__editor .monaco-editor .peekview-widget .head .peekview-actions a.action-label { color: var(--fg-subtle); }
.fe__editor .monaco-editor .peekview-widget .head .peekview-actions a.action-label:hover { color: var(--fg); }
</style>
