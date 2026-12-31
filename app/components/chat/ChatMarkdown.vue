<script setup lang="ts">
import { call } from '~/composables/useBackend'
import UiDialog from '~/components/ui/UiDialog.vue'
import { Marked } from 'marked'
import { h, render } from 'vue'
import type { Attachment } from '~/types/chat'
import { chatImage, replyImagePath } from '~/utils/chatImages'
import { openImage } from '~/utils/imageViewer'
import { baseName } from '~/utils/paths'
import { useBrowser } from '~/stores/browser'
import { useFiles } from '~/stores/files'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { isEnvPath } from '~/utils/envPath'
import { isBrowserFile } from '~/utils/fileIcons'
import { chatFileLocation, localFileLink, projectLink, projectMarkdownFile, chatFilePreview } from '~/utils/browserTabs'
import { copyText } from '~/utils/clipboard'
import { reg as pluginReg, type Owned } from '~/plugin-host/registry'
import type { PluginCodeBlockRenderer } from '~/plugin-host/types'
import PluginViewHost from '~/components/plugins/PluginViewHost.vue'

/**
 * Renders agent markdown. Raw HTML in the source is escaped, never injected:
 * agent output is untrusted text. Pictures (`![alt](path)`) are shown only from
 * files on this computer, or inside the environment for a remote project, never fetched
 * from the web; `base` is the chat's project folder, for relative paths. A link to a dev server on this computer (localhost and the
 * like) or a browser-readable local file opens in Mango's browser beside the chat.
 * Project markdown follows the user's file type rule. Other project files open in a Mango tab.
 *
 * A fenced block in a language a plugin renders (`chat.codeBlocks`) becomes an empty placeholder;
 * once the reply has finished streaming the plugin's view is mounted into it and gets the code as
 * data (never as HTML).
 */
defineOptions({ inheritAttrs: false })
const { t } = useI18n()
const props = defineProps<{ text: string; streaming?: boolean; base?: string | null; threadId?: string | null }>()

/** Lucide's copy and check icons, as markup: a code block is HTML from the renderer, not a component. */
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const COPY_ICON = svg('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>')
const CHECK_ICON = svg('<path d="M20 6 9 17l-5-5"/>')

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** The pictures of the last render, in order, for the viewer. */
let shown: Attachment[] = []
/** Code blocks plugins render, of the last render, in order. */
let blocks: Array<{ code: string; language: string; renderer: Owned<PluginCodeBlockRenderer> }> = []

const md = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) { return escape(text) },
    // Both ends of a long block use the same delegated copy action (see onClick).
    code({ text, lang }) {
      const name = (lang ?? '').trim().split(/\s+/)[0] ?? ''
      const renderer = name && !props.streaming ? pluginReg.codeBlocks.find(r => r.languages.includes(name.toLowerCase())) : undefined
      if (renderer) {
        const i = blocks.push({ code: text, language: name.toLowerCase(), renderer }) - 1
        return `<div class="md__plugin" data-plugin-block="${i}"></div>\n`
      }
      const label = escape(t('chat.markdown.copyCode'))
      const copy = `<button type="button" class="icon-btn md__copy" data-copy aria-label="${label}" title="${label}">${COPY_ICON}</button>`
      const long = text.split('\n', 12).length === 12
      return `<div class="m-code md__code"><pre><code${name ? ` class="language-${escape(name)}"` : ''}>${escape(text)}</code></pre>${copy}${long ? copy : ''}</div>\n`
    },
    link({ href, text }) {
      if (/^(https?:|mailto:)/i.test(href)) {
        return `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
      }
      const file = localFileLink(href)
      if (file) return `<a href="#" data-local-file="${escape(file)}" title="${escape(file)}">${text}</a>`
      return `<span>${text}</span>`
    },
    image({ href, text }) {
      const path = replyImagePath(href, props.base)
      if (!path) return escape(text)
      const name = text.trim() || baseName(path)
      const s = chatImage(path, props.base ?? null)
      if (s.status === 'loading') return `<span class="md__img-note">${escape(name)}</span>`
      if (s.status === 'error') return `<span class="md__img-note is-error" title="${escape(s.error)}">${escape(t('chat.markdown.notFound', { name }))}</span>`
      const i = shown.push({ id: `md-img-${shown.length}`, name, path, mime: s.mime, size: s.size, kind: 'image', thumb: s.url }) - 1
      return `<button type="button" class="md__img" data-img="${i}" aria-label="${escape(t('chat.markdown.openPicture', { name }))}"><img src="${escape(s.url)}" alt="${escape(text)}"></button>`
    },
  },
})

/*
 * While a reply streams its text grows a little at a time. Parsing and re-rendering all of it on every piece
 * costs the whole reply each time, so the renders are coalesced to one per STREAM_MS (always the latest text),
 * and only the blocks that changed are replaced in the page: the paragraphs already written keep their nodes
 * (and a selection in them). Once the reply is complete it is rendered at once, exactly, in full.
 */
const STREAM_MS = 80
const source = ref(props.text)
let pending: ReturnType<typeof setTimeout> | undefined
let renderedAt = 0
function takeText() {
  pending = undefined
  renderedAt = performance.now()
  source.value = props.text
}
watch(() => [props.text, !!props.streaming] as const, ([text, streaming]) => {
  if (!streaming) {
    clearTimeout(pending)
    pending = undefined
    source.value = text
    return
  }
  if (pending) return // the render already planned takes the latest text
  const wait = renderedAt + STREAM_MS - performance.now()
  if (wait <= 0) takeText()
  else pending = setTimeout(takeText, wait)
})

/** The reply as HTML: one string per top-level block while it streams, the whole of it in one once it is complete. */
const html = computed<string[]>(() => {
  shown = []
  blocks = []
  // Read here so a renderer coming or going re-renders the reply.
  void pluginReg.codeBlocks.length
  if (!props.streaming) return [md.parse(source.value) as string]
  return md.lexer(source.value).map(token => md.parser([token]) as string)
})

/* The HTML into the page: what v-html would do, but block by block while streaming. */
const root = ref<HTMLElement | null>(null)
/** What each block of the last streaming render put into the page. */
let placed: Array<{ html: string; nodes: Node[] }> = []
/** The page holds a complete render (one string), not blocks. */
let whole: string | null = null
function paint() {
  const el = root.value
  if (!el) return
  const next = html.value
  if (!props.streaming) {
    // Complete: the whole reply, exactly as it parses.
    if (whole !== next[0]) el.innerHTML = next[0] ?? ''
    whole = next[0] ?? ''
    placed = []
    return
  }
  if (whole !== null) {
    el.textContent = ''
    whole = null
  }
  // Blocks that did not change keep their nodes; from the first that did, the rest is replaced.
  let same = 0
  while (same < placed.length && same < next.length && placed[same]!.html === next[same]) same++
  for (const block of placed.slice(same)) for (const n of block.nodes) n.parentNode?.removeChild(n)
  placed.length = same
  const scratch = document.createElement('template')
  for (const piece of next.slice(same)) {
    scratch.innerHTML = piece
    const nodes = [...scratch.content.childNodes]
    el.append(scratch.content)
    placed.push({ html: piece, nodes })
  }
}

/* Plugin views into their placeholders, after each render (the page's HTML replaced the old ones). */
const appContext = getCurrentInstance()?.appContext ?? null
let filled: HTMLElement[] = []
function unmountBlocks() {
  for (const el of filled) render(null, el)
  filled = []
}
function mountBlocks() {
  unmountBlocks()
  for (const el of root.value?.querySelectorAll<HTMLElement>('[data-plugin-block]') ?? []) {
    const b = blocks[Number(el.dataset.pluginBlock)]
    if (!b) continue
    const vnode = h(PluginViewHost, { view: b.renderer.view, ctx: { code: b.code, language: b.language, threadId: props.threadId ?? '' }, pluginId: b.renderer.pluginId })
    vnode.appContext = appContext
    render(vnode, el)
    filled.push(el)
  }
}
function update() {
  unmountBlocks()
  paint()
  mountBlocks()
}
watch(html, update, { flush: 'post' })
onMounted(update)
onBeforeUnmount(() => {
  clearTimeout(pending)
  unmountBlocks()
})

const preview = shallowRef<{ path: string; content: string; imageRoot?: string } | null>(null)
const picture = computed(() => {
  const item = preview.value
  return item?.imageRoot ? chatImage(baseName(item.path), item.imageRoot) : null
})

async function openChatFile(path: string) {
  const { file, line } = chatFileLocation(path)
  const threads = useThreads()
  const roots = [threads.workdirFor(props.threadId), props.base].filter((r, i, all): r is string => !!r && all.indexOf(r) === i)
  for (const root of roots) {
    const markdown = projectMarkdownFile(root, file)
    if (markdown) {
      void useFiles().openFile(root, markdown, true)
      return
    }
  }

  const base = roots[0] ?? ''
  if (!isEnvPath(base) && isBrowserFile(file)) {
    void useBrowser().openLocalFile(base, file, { show: 'beside', beside: props.threadId ?? null })
    return
  }
  // An agent's link can show a preview. Starting an external app takes a separate click.
  for (const root of roots) {
    const rel = projectLink(root, file)
    if (!rel) continue
    const files = useFiles()
    const id = files.ensureOpen(root, rel)
    files.pin(id)
    if (line) files.revealLine(id, line)
    threads.showBeside(id, props.threadId ?? null)
    return
  }
  const target = chatFilePreview(base, file)
  if (target?.kind === 'image') {
    preview.value = { path: file, content: t('common.actions.loading'), imageRoot: target.root }
    return
  }
  if (target) {
    const loading = { path: file, content: t('common.actions.loading') }
    preview.value = loading
    try {
      const result = await call('fs_read_file', { root: target.root, file: target.file })
      if (preview.value !== loading) return
      const content = result.text ?? t(result.tooLarge ? 'files.editor.tooLarge' : 'files.editor.binary', { name: target.file })
      preview.value = { path: file, content }
    } catch (e) {
      if (preview.value === loading) preview.value = { path: file, content: e instanceof Error ? e.message : String(e) }
    }
    return
  }
  useWorkspace().notice(t('files.editor.couldNotOpen', { name: baseName(file) }), t('files.editor.projectOnly'))
}

function onClick(e: MouseEvent) {
  const copy = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]')
  if (copy) {
    const code = copy.parentElement?.querySelector('code')?.textContent ?? ''
    void copyText(code).then((ok) => {
      if (!ok) return
      copy.innerHTML = CHECK_ICON
      copy.setAttribute('aria-label', t('common.actions.copied'))
      setTimeout(() => {
        if (!copy.isConnected) return
        copy.innerHTML = COPY_ICON
        copy.setAttribute('aria-label', t('chat.markdown.copyCode'))
      }, 1600)
    })
    return
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-img]')
  if (el) { openImage(shown, Number(el.dataset.img)); return }
  const local = (e.target as HTMLElement).closest<HTMLElement>('a[data-local-file]')
  if (local && e.button === 0) {
    e.preventDefault()
    const file = local.dataset.localFile ?? ''
    if (!file) return
    void openChatFile(file)
    return
  }
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]')
  if (a && e.button === 0 && useBrowser().openLink(a.href, props.base ?? null, props.threadId ?? null)) e.preventDefault()
}
</script>

<template>
  <!-- Filled by paint(): the agent's text as escaped, sanitised HTML (see the renderer above), as v-html would. -->
  <div ref="root" v-bind="$attrs" class="md m-prose selectable" :class="{ 'is-streaming': streaming }" @click="onClick" />
  <UiDialog v-if="preview" open :title="baseName(preview.path)" :width="800" @close="preview = null">
    <img v-if="picture?.status === 'ready'" class="picture-preview" :src="picture.url" :alt="baseName(preview.path)">
    <pre v-else class="m-code text-preview selectable">{{ picture?.status === 'error' ? picture.error : preview.content }}</pre>
  </UiDialog>
</template>

<style scoped>
.picture-preview { display: block; max-width: 100%; margin: auto; }
.text-preview { margin: 0; }
.md { overflow-wrap: anywhere; }
.md :deep(:is(h1, h2, h3, h4, h5, h6)) { margin: 8px 0 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); }
.md :deep(> :first-child) { margin-top: 0; }
.md :deep(strong) { font-weight: var(--strong); }
.md :deep(a) { color: var(--accent-ink); }
.md :deep(hr) { width: 100%; height: 1px; border: 0; background: var(--line-soft); }
.md :deep(blockquote) { display: grid; gap: 12px; margin: 0; padding-left: 24px; color: var(--fg-muted); }
.md :deep(blockquote > *) { margin: 0; }
/* Lists: the number or the dot on the text edge, the words 24px in. */
.md :deep(:is(ul, ol)) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0; padding: 0; list-style: none; }
.md :deep(li) { position: relative; display: list-item; list-style: none; padding-left: 24px; }
.md :deep(li)::before { position: absolute; left: 0; color: var(--fg-subtle); }
.md :deep(ol > li)::before { content: counter(list-item) '.'; }
.md :deep(ul > li)::before { content: '•'; }
/* A task: its box, as Mango's own checkbox, stands where the bullet would. */
.md :deep(li:has(> input, > p:first-child > input))::before { content: none; }
.md :deep(li input[type='checkbox']) { appearance: none; position: absolute; left: 0; top: 0.75em; translate: 0 -50%; display: grid; width: 16px; height: 16px; margin: 0; border: 1px solid var(--line-strong); border-radius: var(--radius-xs); }
.md :deep(li input[type='checkbox']:checked) { border-color: var(--accent); background: var(--accent); }
.md :deep(li input[type='checkbox']:checked)::before { content: ''; margin: 1px; background: var(--accent-fg); mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center / contain no-repeat; }
.md :deep(li > :is(ul, ol, p, .md__code)) { margin: 8px 0 0; }
.md :deep(li > p:first-child) { margin-top: 0; }

/* A block of code; its copy buttons (one at each end of a long one) stay outside what scrolls. */
.md :deep(.md__code pre) { margin: 0; padding-right: 32px; overflow-x: auto; white-space: pre; }
.md :deep(.md__code code) { font: inherit; }
.md :deep(.md__copy) { position: absolute; top: 7px; right: 7px; background: var(--bg-inset); }
.md :deep(.md__copy + .md__copy) { top: auto; bottom: 7px; }
.md :deep(.md__copy:hover) { background: var(--bg-raised); }
.md :deep(.md__plugin) { min-width: 0; }

.md :deep(table) { display: block; width: max-content; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: var(--text-sm); line-height: var(--lh-sm); font-variant-numeric: tabular-nums; }
.md :deep(:is(th, td)) { padding: 4px 24px 4px 0; border-bottom: 1px solid var(--line-soft); text-align: left; vertical-align: top; }
.md :deep(th) { color: var(--fg-muted); font-weight: var(--strong); }

/* A picture from the agent: capped in height, opens full size on click. */
.md :deep(.md__img) { display: block; max-width: 100%; overflow: hidden; border: 1px solid var(--line); border-radius: var(--radius-sm); cursor: zoom-in; }
.md :deep(.md__img:hover) { border-color: var(--line-strong); }
.md :deep(.md__img img) { display: block; max-width: 100%; max-height: 420px; object-fit: contain; }
/* While it loads, or when it cannot be shown: its name in quiet ink. */
.md :deep(.md__img-note) { color: var(--fg-subtle); font-size: var(--text-sm); }

.md.is-streaming :deep(> *:last-child)::after { content: ''; display: inline-block; width: 7px; height: 16px; margin-left: 2px; vertical-align: -3px; background: var(--accent); animation: caret 1s steps(2) infinite; }
@keyframes caret { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .md.is-streaming :deep(> *:last-child)::after { animation: none; } }
</style>
