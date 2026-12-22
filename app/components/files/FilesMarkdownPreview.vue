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
.mdp { position: absolute; inset: 0; overflow: auto; }
.mdp:focus-visible { outline-offset: -2px; }
.mdp__failed { margin: 0; padding: 12px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--ripe-error-fg); }

/* The page: the chat's reading text with a document's headings. */
.mdp__page { max-width: 820px; margin: 0 auto; padding: 24px 24px 30vh; font-size: var(--text-lg); line-height: var(--lh-lg); overflow-wrap: break-word; }
.mdp__page :deep(:is(p, ul, ol, blockquote, pre, table, details)) { margin: 0 0 12px; }
.mdp__page :deep(> *:first-child) { margin-top: 0; }
.mdp__page :deep(:is(h1, h2, h3, h4, h5, h6)) { margin: 24px 0 8px; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); text-wrap: balance; scroll-margin-top: 12px; }
.mdp__page :deep(h1) { font-size: var(--text-2xl); line-height: 1.3; }
.mdp__page :deep(h2) { font-size: var(--text-xl); line-height: 1.4; }
.mdp__page :deep(:is(h5, h6)) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.mdp__page :deep(h6) { color: var(--fg-muted); }
.mdp__page :deep(:is(strong, b)) { font-weight: var(--strong); }
.mdp__page :deep(:is(ul, ol)) { padding-left: 24px; }
.mdp__page :deep(li) { margin: 4px 0; }
.mdp__page :deep(li > :is(ul, ol, p)) { margin-bottom: 4px; }
.mdp__page :deep(li::marker) { color: var(--fg-subtle); }
.mdp__page :deep(a) { color: var(--accent-ink); text-underline-offset: 2px; cursor: pointer; }
.mdp__page :deep(a[data-href]) { text-decoration: underline; }
.mdp__page :deep(hr) { height: 1px; margin: 24px 0; border: 0; background: var(--line-soft); }
.mdp__page :deep(blockquote) { padding-left: 24px; color: var(--fg-muted); }
.mdp__page :deep(blockquote > :last-child) { margin-bottom: 0; }

.mdp__page :deep(:is(code, kbd)) { padding: 1px 5px; border-radius: var(--radius-xs); background: var(--bg-code); font: 400 var(--text-code)/18px var(--font-mono); }
.mdp__page :deep(pre) { position: relative; padding: 11px 23px; overflow-x: auto; border: 1px solid var(--line-soft); border-radius: var(--radius-lg); background: var(--bg-inset); font: 400 var(--text-code)/var(--lh-sm) var(--font-mono); font-variant-ligatures: none; }
.mdp__page :deep(pre code) { padding: 0; background: none; font: inherit; }
.mdp__page :deep(.mdp__copy) { position: absolute; top: 7px; right: 7px; height: 24px; padding: 0 8px; border-radius: var(--radius-sm); background: var(--bg-inset); color: var(--fg-subtle); font: 400 var(--text-xs)/var(--lh-xs) var(--font-ui); opacity: 0; }
.mdp__page :deep(pre:hover .mdp__copy), .mdp__page :deep(.mdp__copy:focus-visible) { opacity: 1; }
.mdp__page :deep(.mdp__copy:hover) { background: var(--bg-raised); color: var(--fg); }

/* Tables scroll on their own rather than widen the page. */
.mdp__page :deep(table) { display: block; width: max-content; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: var(--text-sm); line-height: var(--lh-sm); font-variant-numeric: tabular-nums; }
.mdp__page :deep(:is(th, td)) { padding: 4px 24px 4px 0; border-bottom: 1px solid var(--line-soft); text-align: left; vertical-align: top; }
.mdp__page :deep(th) { color: var(--fg-muted); font-weight: var(--strong); }
.mdp__page :deep([align='center']) { text-align: center; }
.mdp__page :deep([align='right']) { text-align: right; }

.mdp__page :deep(summary) { cursor: pointer; color: var(--fg-muted); }
.mdp__page :deep(summary:hover) { color: var(--fg); }
.mdp__page :deep(details[open] > summary) { margin-bottom: 8px; }

/* Task lists: the document's boxes, read-only. */
.mdp__page :deep(li:has(> input[type='checkbox'])) { list-style: none; }
.mdp__page :deep(input[type='checkbox']) { appearance: none; display: inline-grid; width: 16px; height: 16px; margin: 0 8px 0 0; vertical-align: -3px; border: 1px solid var(--line-strong); border-radius: var(--radius-xs); opacity: 1; }
.mdp__page :deep(li > input[type='checkbox']) { margin-left: -24px; }
.mdp__page :deep(input[type='checkbox']:checked) { border-color: var(--accent); background: var(--accent); }
.mdp__page :deep(input[type='checkbox']:checked)::before { content: ''; margin: 1px; background: var(--accent-fg); mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center / contain no-repeat; }

.mdp__page :deep(img) { max-width: 100%; height: auto; vertical-align: middle; border-radius: var(--radius-xs); }
.mdp__page :deep(img.is-loading) { min-width: 48px; min-height: 24px; background: var(--bg-hover); }
/* A picture that is not shown: its text in quiet ink; one from the web says so on hover. */
.mdp__page :deep(.mdp__pic-note) { color: var(--fg-subtle); font-size: var(--text-sm); }
.mdp__page :deep(a .mdp__pic-note) { color: inherit; }
</style>
