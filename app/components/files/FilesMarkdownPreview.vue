<script setup lang="ts">
import { Marked } from 'marked'
import type { MonacoApi } from '~/composables/monaco'
import { loadMonaco } from '~/composables/monaco'
import { call } from '~/composables/useBackend'
import { useBrowser } from '~/stores/browser'
import { useFiles } from '~/stores/files'
import { copyText } from '~/utils/clipboard'
import { fileTabId } from '~/utils/fileTabs'
import { imageKind, svgUrl } from '~/utils/imageFiles'
import {
  anchorLine, fenceLanguage, folderOf, lineForTop, linkTarget, orderedAnchors, projectFile, slugger, tokenLines, topForLine,
  type LineAnchor,
} from '~/utils/markdownPreview'
import { baseName } from '~/utils/paths'
import { safeProjectHtml } from '~/utils/safeHtml'

/**
 * A Markdown file as it reads, beside its editor or on its own. The text is the editor's (unsaved
 * edits included). It is a project file, which an agent may have written, so it is treated like a
 * pull request's description: raw HTML goes through the allow-list (`safeProjectHtml`), and nothing
 * is fetched from the web. Pictures come only from the project, through the same commands as the
 * Files view and the chat (raster images by their bytes, SVG shown through `<img>`, where it runs
 * nothing); a picture from the web shows as its text. Links into the project open the file, `#…`
 * jumps to a heading, web links open as they do in the chat.
 *
 * Each top-level block carries the source line it starts on (`data-line`), so the pane can keep the
 * editor and the preview at the same place (`scrollToLine`, the `scrolled` event).
 */
const props = defineProps<{ text: string; projectPath: string; file: string }>()
const emit = defineEmits<{
  /** The user scrolled the preview: the source line (fractional) at its top, or its end. */
  scrolled: [line: number, end: boolean]
  /** Double-clicked: show this source line in the editor. */
  reveal: [line: number]
  /** Drawn again (the text changed): the pane brings it back to the editor's place. */
  rendered: []
}>()

const { t } = useI18n()
const files = useFiles()

const md = new Marked({ gfm: true, breaks: false })
const dir = computed(() => folderOf(props.file))

/** The text as safe HTML, each top-level block after an empty mark that names its first line. */
function build(text: string): string {
  const tokens = md.lexer(text)
  const lines = tokenLines(tokens)
  let out = ''
  tokens.forEach((token, i) => {
    if (token.type === 'space') return
    out += `<span data-md-line="${lines[i]}"></span>${md.parser([token]) as string}`
  })
  return safeProjectHtml(out)
}

const scroller = ref<HTMLElement | null>(null)
const page = ref<HTMLElement | null>(null)
const failed = ref<string | null>(null)
/** Counts renders: work that finishes after a newer one has started is dropped. */
let renderNo = 0

function paint() {
  const el = page.value
  if (!el) return
  const n = ++renderNo
  let html: string
  try {
    html = build(props.text)
    failed.value = null
  } catch (e) {
    failed.value = e instanceof Error ? e.message : String(e)
    return
  }
  el.innerHTML = html
  placeLineMarks(el)
  const slug = slugger()
  for (const h of el.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) h.dataset.anchor = slug(h.textContent ?? '')
  for (const a of el.querySelectorAll<HTMLElement>('a[data-href]')) {
    a.setAttribute('role', 'link')
    a.tabIndex = 0
    a.title = a.dataset.href ?? ''
  }
  for (const img of el.querySelectorAll<HTMLImageElement>('img[data-web-src]:not([src]):not([data-local-src])')) webPicture(img)
  for (const img of el.querySelectorAll<HTMLImageElement>('img[data-local-src]')) projectPicture(img, n)
  for (const pre of el.querySelectorAll<HTMLElement>('pre')) addCopy(pre)
  colorize(el, n)
  anchorsStale = true
  emit('rendered')
}

/** Each block takes the line its mark names; a mark with no block right after it stays, as an empty block. */
function placeLineMarks(el: HTMLElement) {
  for (const mark of el.querySelectorAll<HTMLElement>('span[data-md-line]')) {
    let next = mark.nextSibling
    while (next && next.nodeType === Node.TEXT_NODE && !next.textContent?.trim()) next = next.nextSibling
    if (next instanceof HTMLElement && !next.matches('span[data-md-line]')) {
      next.dataset.line = mark.dataset.mdLine
      mark.remove()
    }
  }
}

watch(() => props.text, paint)
onMounted(paint)

/* ---------- pictures ---------- */

/** Pictures read for this preview, by project path: a data URL, or null when it could not be shown. */
const pictures = new Map<string, { url: string | null; at: number }>()
const loading = new Map<string, Promise<string | null>>()
/** A picture that could not be read is tried again after this long (it may be about to be written). */
const RETRY_MS = 5000

function loadPicture(rel: string): Promise<string | null> {
  let p = loading.get(rel)
  if (!p) {
    p = (async () => {
      try {
        if (imageKind(rel) === 'svg') {
          const r = await call('fs_read_file', { root: props.projectPath, file: rel })
          return r.text === null ? null : svgUrl(r.text)
        }
        const img = await call('chat_image', { path: rel, base: props.projectPath })
        return `data:${img.mime};base64,${img.data}`
      } catch {
        return null
      }
    })().then((url) => {
      pictures.set(rel, { url, at: Date.now() })
      loading.delete(rel)
      return url
    })
    loading.set(rel, p)
  }
  return p
}

function projectPicture(img: HTMLImageElement, n: number) {
  const rel = projectFile(dir.value, img.dataset.localSrc ?? '')
  if (!rel) return missingPicture(img)
  const known = pictures.get(rel)
  if (known && (known.url || Date.now() - known.at < RETRY_MS)) {
    if (known.url) img.src = known.url
    else missingPicture(img, rel)
    return
  }
  img.classList.add('is-loading')
  void loadPicture(rel).then((url) => {
    if (n !== renderNo || !img.isConnected) return
    img.classList.remove('is-loading')
    if (url) img.src = url
    else missingPicture(img, rel)
    anchorsStale = true
  })
}

/** A picture that cannot be shown leaves its text, quietly. */
function missingPicture(img: HTMLImageElement, rel?: string) {
  const note = document.createElement('span')
  note.className = 'mdp__pic-note'
  const name = img.alt.trim() || baseName(rel ?? img.dataset.localSrc ?? '')
  note.textContent = name
  note.title = t('files.markdown.pictureMissing', { name: rel ?? img.dataset.localSrc ?? '' })
  img.replaceWith(note)
}

/** Nothing is fetched from the web: a picture from there shows as its text, with where it would come from. */
function webPicture(img: HTMLImageElement) {
  const note = document.createElement('span')
  note.className = 'mdp__pic-note is-web'
  const url = img.dataset.webSrc ?? ''
  let host = ''
  try { host = new URL(url).host } catch { /* only for the label */ }
  note.textContent = img.alt.trim() || host || t('files.markdown.picture')
  note.title = t('files.markdown.webPicture', { url })
  img.replaceWith(note)
}

/* ---------- code ---------- */

let monaco: MonacoApi | null = null
/** Coloured code by language and text, so a block that did not change is coloured at once on the next render. */
const coloured = new Map<string, string>()
const MAX_COLOURED = 400

function colorize(el: HTMLElement, n: number) {
  const blocks = [...el.querySelectorAll<HTMLElement>('pre > code[class^="language-"]')]
  if (!blocks.length) return
  const later: Array<{ code: HTMLElement; lang: string; text: string }> = []
  for (const code of blocks) {
    const lang = monaco ? fenceLanguage(code.className.slice('language-'.length), monaco.languages.getLanguages()) : null
    // Marked ends a block's text with a line break of its own.
    const text = (code.textContent ?? '').replace(/\n$/, '')
    const done = lang ? coloured.get(`${lang}\n${text}`) : undefined
    if (done !== undefined) code.innerHTML = done
    else if (lang || !monaco) later.push({ code, lang: lang ?? '', text })
  }
  if (!later.length) return
  void (async () => {
    monaco ??= await loadMonaco()
    for (const b of later) {
      const lang = b.lang || fenceLanguage(b.code.className.slice('language-'.length), monaco.languages.getLanguages())
      if (!lang) continue
      const key = `${lang}\n${b.text}`
      let html = coloured.get(key)
      if (html === undefined) {
        // Monaco's tokenizer writes only its own spans around the escaped text; the last line break is its own.
        const made = await monaco.editor.colorize(b.text, lang, { tabSize: 4 }).catch(() => null)
        if (made === null) continue
        html = made.replace(/<br\/>$/, '')
        if (coloured.size >= MAX_COLOURED) coloured.clear()
        coloured.set(key, html)
      }
      if (n !== renderNo || !b.code.isConnected) return
      b.code.innerHTML = html
    }
  })()
}

function addCopy(pre: HTMLElement) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mdp__copy'
  button.dataset.copy = ''
  button.textContent = t('common.actions.copy')
  button.setAttribute('aria-label', t('chat.markdown.copyCode'))
  pre.classList.add('mdp__code')
  pre.append(button)
}

/** Monaco draws spaces as no-break spaces: copied text gets plain ones back. */
function onCopy(e: ClipboardEvent) {
  const text = window.getSelection()?.toString()
  if (!text || !e.clipboardData) return
  e.clipboardData.setData('text/plain', text.replace(/ /g, ' '))
  e.preventDefault()
}

/* ---------- links ---------- */

function onClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  const copy = target.closest<HTMLButtonElement>('[data-copy]')
  if (copy) {
    const code = copy.parentElement?.querySelector('code')?.textContent?.replace(/ /g, ' ') ?? ''
    void copyText(code).then((ok) => {
      if (!ok) return
      copy.textContent = t('common.actions.copied')
      setTimeout(() => { if (copy.isConnected) copy.textContent = t('common.actions.copy') }, 1600)
    })
    return
  }
  const local = target.closest<HTMLElement>('a[data-href]')
  if (local) {
    e.preventDefault()
    follow(local.dataset.href ?? '')
    return
  }
  const a = target.closest<HTMLAnchorElement>('a[href]')
  if (a && e.button === 0 && useBrowser().openLink(a.href, props.projectPath, null)) e.preventDefault()
}

function onKey(e: KeyboardEvent) {
  const local = (e.target as HTMLElement).closest<HTMLElement>('a[data-href]')
  if (local && e.key === 'Enter') {
    e.preventDefault()
    follow(local.dataset.href ?? '')
  }
}

function follow(href: string) {
  const to = linkTarget(dir.value, href)
  if (to.kind === 'anchor') return jump(to.anchor)
  if (to.kind === 'web') return void useBrowser().openLink(to.href, props.projectPath, null)
  if (to.kind !== 'file') return
  if (to.file === props.file) return to.anchor ? jump(to.anchor) : undefined
  if (to.folder) return void files.reveal(props.projectPath, to.file)
  void files.openFile(props.projectPath, to.file)
  const line = anchorLine(to.anchor)
  if (line) files.revealLine(fileTabId(props.projectPath, to.file), line)
}

/** Scroll a heading (or a named anchor) to the top. */
function jump(anchor: string) {
  const want = anchor.toLowerCase()
  const el = [...(page.value?.querySelectorAll<HTMLElement>('[data-anchor]') ?? [])].find(x => x.dataset.anchor === want)
  const box = scroller.value
  if (!el || !box) return
  box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - GAP
}

function onDoubleClick(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('a, button, [data-copy]')) return
  const block = (e.target as HTMLElement).closest<HTMLElement>('[data-line]')
  const line = Number(block?.dataset.line)
  if (line) emit('reveal', line)
}

/* ---------- scrolling with the editor ---------- */

/** Room above a block that is scrolled to the top. */
const GAP = 12
let anchorCache: LineAnchor[] = []
let anchorsStale = true

/** Where each block starts in the page, measured once per layout. */
function anchors(): LineAnchor[] {
  const el = page.value
  if (!el) return []
  if (!anchorsStale) return anchorCache
  const origin = el.getBoundingClientRect().top
  const found: LineAnchor[] = []
  for (const block of el.querySelectorAll<HTMLElement>('[data-line], span[data-md-line]')) {
    if (!block.getClientRects().length) continue
    found.push({ line: Number(block.dataset.line ?? block.dataset.mdLine), top: block.getBoundingClientRect().top - origin })
  }
  anchorCache = orderedAnchors(found)
  anchorsStale = false
  return anchorCache
}

let layout: ResizeObserver | null = null
onMounted(() => {
  layout = new ResizeObserver(() => { anchorsStale = true })
  if (page.value) layout.observe(page.value)
})
onBeforeUnmount(() => {
  layout?.disconnect()
  renderNo++
})

/** The top the preview was last scrolled to by the editor: its own scroll event is not the user's. */
let driven: number | null = null

/** Scroll so the block at the source `line` (fractional) is at the top; `end`: to the end. */
function scrollToLine(line: number, end: boolean) {
  const box = scroller.value
  const el = page.value
  if (!box || !el) return
  const max = box.scrollHeight - box.clientHeight
  const offset = el.offsetTop
  const top = Math.round(Math.max(0, Math.min(max, end ? max : line <= 1 ? 0 : topForLine(anchors(), line) + offset - GAP)))
  if (Math.abs(box.scrollTop - top) < 1) return
  driven = top
  box.scrollTop = top
}

function onScroll() {
  const box = scroller.value
  const el = page.value
  if (!box || !el) return
  if (driven !== null && Math.abs(box.scrollTop - driven) < 2) { driven = null; return }
  driven = null
  const max = box.scrollHeight - box.clientHeight
  emit('scrolled', lineForTop(anchors(), box.scrollTop - el.offsetTop + GAP), max > 0 && box.scrollTop >= max - 1)
}

defineExpose({ scrollToLine })
</script>

<template>
  <div
    ref="scroller"
    class="mdp selectable"
    tabindex="0"
    :aria-label="t('files.markdown.label', { name: baseName(file) })"
    @scroll.passive="onScroll"
    @click="onClick"
    @keydown="onKey"
    @dblclick="onDoubleClick"
    @copy="onCopy"
  >
    <p v-if="failed" class="mdp__failed" role="alert">{{ t('files.markdown.failed', { error: failed }) }}</p>
    <!-- Filled by paint(): the file's Markdown as HTML, through the allow-list (safeProjectHtml). -->
    <article v-show="!failed" ref="page" class="mdp__page" />
  </div>
</template>

<style scoped>
.mdp {
  position: absolute;
  inset: 0;
  overflow: auto;
  background: var(--bg-canvas);
  outline: none;
}
.mdp:focus-visible { box-shadow: inset 0 0 0 2px var(--focus-ring); }

.mdp__failed { margin: var(--space-6) var(--space-6) 0; font-size: var(--text-sm); color: var(--ripe-error-fg); }

/* The page: one reading column, the chat's prose with a document's heading scale. */
.mdp__page {
  max-width: 820px;
  margin: 0 auto;
  padding: var(--space-6) var(--space-6) 30vh;
  font-size: var(--text-md);
  line-height: var(--leading-chat);
  color: var(--fg);
  overflow-wrap: break-word;
}
.mdp__page :deep(> *:first-child) { margin-top: 0; }
.mdp__page :deep(p) { margin: 0 0 0.85em; }
.mdp__page :deep(:is(h1, h2, h3, h4, h5, h6)) {
  margin: 1.5em 0 0.55em;
  font-weight: 620;
  line-height: var(--leading-tight);
  letter-spacing: -0.01em;
  text-wrap: balance;
  scroll-margin-top: var(--space-3);
}
.mdp__page :deep(h1) { font-size: var(--text-2xl); letter-spacing: -0.02em; padding-bottom: 0.3em; border-bottom: 1px solid var(--line-soft); }
.mdp__page :deep(h2) { font-size: var(--text-xl); padding-bottom: 0.3em; border-bottom: 1px solid var(--line-soft); }
.mdp__page :deep(h3) { font-size: var(--text-lg); }
.mdp__page :deep(h4) { font-size: var(--text-md); }
.mdp__page :deep(:is(h5, h6)) { font-size: var(--text-sm); }
.mdp__page :deep(h6) { color: var(--fg-muted); }
.mdp__page :deep(:is(strong, b)) { font-weight: 640; }
.mdp__page :deep(:is(ul, ol)) { margin: 0 0 0.85em; padding-left: 1.6em; }
.mdp__page :deep(li) { margin: 0.25em 0; }
.mdp__page :deep(li > :is(ul, ol)) { margin-bottom: 0; }
.mdp__page :deep(li > p) { margin-bottom: 0.4em; }
.mdp__page :deep(li::marker) { color: var(--fg-faint); }
.mdp__page :deep(a) { color: var(--accent-ink); text-underline-offset: 2px; cursor: pointer; }
.mdp__page :deep(a[data-href]) { text-decoration: underline; }
.mdp__page :deep(a:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-radius: var(--radius-xs); }
.mdp__page :deep(hr) { border: 0; height: 1px; background: var(--line); margin: 1.6em 0; }
.mdp__page :deep(blockquote) { margin: 0 0 0.85em; padding: 0 0 0 var(--space-4); border-left: 1px solid var(--line-strong); color: var(--fg-muted); }
.mdp__page :deep(blockquote > :last-child) { margin-bottom: 0; }
.mdp__page :deep(kbd) {
  font-family: var(--font-mono);
  font-size: 0.82em;
  padding: 0.05em 0.4em;
  border-radius: var(--radius-xs);
  background: var(--bg-raised);
  border: 1px solid var(--line);
  border-bottom-width: 2px;
}

.mdp__page :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.88em;
  padding: 0.1em 0.38em;
  border-radius: var(--radius-xs);
  background: var(--bg-hover);
  border: 1px solid var(--line-soft);
}
.mdp__page :deep(pre) {
  position: relative;
  margin: 0 0 0.85em;
  padding: var(--space-3) var(--space-4);
  background: var(--bg-inset);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: 1.55;
  font-variant-ligatures: none;
}
.mdp__page :deep(pre code) { padding: 0; border: 0; background: none; font-size: inherit; }
.mdp__page :deep(.mdp__copy) {
  position: absolute;
  top: var(--space-1);
  right: var(--space-1);
  height: 22px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--bg-raised);
  border: 1px solid var(--line-soft);
  color: var(--fg-subtle);
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.mdp__page :deep(pre:hover .mdp__copy), .mdp__page :deep(.mdp__copy:focus-visible) { opacity: 1; }
.mdp__page :deep(.mdp__copy:hover) { color: var(--fg); }
.mdp__page :deep(.mdp__copy:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 1px; }

/* Tables scroll on their own rather than widen the page. */
.mdp__page :deep(table) {
  display: block;
  max-width: 100%;
  width: max-content;
  overflow-x: auto;
  margin: 0 0 0.85em;
  border-collapse: collapse;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.mdp__page :deep(:is(th, td)) { padding: 5px 12px; border: 1px solid var(--line-soft); text-align: left; vertical-align: top; }
.mdp__page :deep(th) { color: var(--fg-muted); font-weight: 600; background: var(--bg-panel); }
.mdp__page :deep(:is(th, td)[align='center']) { text-align: center; }
.mdp__page :deep(:is(th, td)[align='right']) { text-align: right; }
.mdp__page :deep(:is(p, div, h1, h2, h3, h4, h5, h6)[align='center']) { text-align: center; }
.mdp__page :deep(:is(p, div, h1, h2, h3, h4, h5, h6)[align='right']) { text-align: right; }

.mdp__page :deep(details) { margin: 0 0 0.85em; }
.mdp__page :deep(summary) { cursor: pointer; color: var(--fg-muted); }
.mdp__page :deep(summary:hover) { color: var(--fg); }
.mdp__page :deep(details[open] > summary) { margin-bottom: 0.5em; }

/* Task lists: the pull request description's boxes, read-only. */
.mdp__page :deep(li:has(> input[type='checkbox'])) { list-style: none; }
.mdp__page :deep(li > input[type='checkbox']) { margin-left: -1.4em; }
.mdp__page :deep(input[type='checkbox']) {
  appearance: none;
  position: relative;
  width: 13px;
  height: 13px;
  margin: 0 7px 0 0;
  vertical-align: -2px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  opacity: 1;
}
.mdp__page :deep(input[type='checkbox']:checked) { border-color: var(--accent); background: var(--paint-accent); }
.mdp__page :deep(input[type='checkbox']:checked::after) {
  content: '';
  position: absolute;
  left: 3.5px;
  top: 0.5px;
  width: 3.5px;
  height: 7px;
  border: solid var(--accent-fg);
  border-width: 0 1.75px 1.75px 0;
  transform: rotate(45deg);
}

.mdp__page :deep(img) { max-width: 100%; height: auto; vertical-align: middle; border-radius: var(--radius-xs); }
.mdp__page :deep(img.is-loading) { min-width: 48px; min-height: 24px; background: var(--bg-hover); }
/* A picture that is not shown: its text in a quiet chip; one from the web says so on hover. */
.mdp__page :deep(.mdp__pic-note) {
  display: inline-block;
  max-width: 100%;
  padding: 0 6px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  line-height: 18px;
  color: var(--fg-subtle);
  vertical-align: middle;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mdp__page :deep(a .mdp__pic-note) { color: inherit; }
</style>
