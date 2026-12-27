<script setup lang="ts">
import { Marked } from 'marked'
import { linkTarget, projectFile, slugger } from '~/utils/markdownPreview'
import { safeProjectHtml } from '~/utils/safeHtml'
import { rawUrl } from '@/api/lore'
import { useLoreRepo } from '@/composables/useLoreRepo'
import { folderOf, nameOf } from '@/utils/loreAt'
import { readable } from '@/utils/loreText'

/**
 * A Markdown file as it reads. Whoever may push wrote it, so it is untrusted: raw HTML goes through the desktop's
 * allow-list (`safeProjectHtml`), and nothing is loaded from the web. Pictures come from the same revision through the
 * server, which answers only real ones; one from the web is its text. Links into the repository are places here.
 */
const props = defineProps<{ text: string; path: string; /** The revision it is from. */ rev: string }>()
const { t } = useI18n()
const { repo, at, to } = useLoreRepo()
/* The repository is read again and again, the text is not to be drawn again for it. */
const id = computed(() => repo.value.id)
const router = useRouter()
const md = new Marked({ gfm: true, breaks: false })

/** Null when it can't be drawn: its text is shown then. */
const html = computed(() => {
  try { return readable(props.text) ? draw() : null } catch { return null }
})
function draw(): string {
  const dir = folderOf(props.path)
  // In a document of its own nothing loads until it is on the page.
  const doc = new DOMParser().parseFromString(safeProjectHtml(md.parse(props.text) as string), 'text/html')
  const instead = (img: Element, title: string) => {
    const note = doc.createElement('span')
    note.className = 'is-pic'
    note.title = title
    note.textContent = img.getAttribute('alt')?.trim() || t('dashboard.repos.file.picture')
    img.replaceWith(note)
  }
  for (const img of doc.querySelectorAll('img')) {
    const web = img.getAttribute('data-web-src')
    if (web) { instead(img, t('dashboard.repos.file.webPicture', { url: web })); continue }
    const local = img.getAttribute('data-local-src')
    if (local === null) continue
    const file = projectFile(dir, local.replace(/[?#].*$/, ''))
    // The server never answers an SVG as a picture: not asked for.
    if (file && !/\.svg$/i.test(file)) img.setAttribute('src', rawUrl(id.value, props.rev, file))
    else instead(img, local)
  }
  const slug = slugger()
  for (const h of doc.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    h.setAttribute('data-anchor', slug(h.textContent ?? '').toLowerCase())
    // Its title is not the page's.
    h.setAttribute('role', 'heading')
    h.setAttribute('aria-level', `${Math.min(6, Number(h.tagName[1]) + 2)}`)
  }
  for (const a of doc.querySelectorAll('a[data-href]')) {
    const target = linkTarget(dir, a.getAttribute('data-href')!)
    a.removeAttribute('data-href')
    if (target.kind === 'anchor') { a.setAttribute('href', `#${encodeURIComponent(target.anchor)}`); a.setAttribute('data-to', '') }
    else if (target.kind === 'file') {
      a.setAttribute('href', router.resolve(to({ view: target.folder ? 'files' : 'file', path: target.file, rev: at.value.rev })).href)
      a.setAttribute('data-to', '')
    }
  }
  for (const pre of doc.querySelectorAll('pre')) pre.setAttribute('tabindex', '0')
  return doc.body.innerHTML
}

const root = ref<HTMLElement | null>(null)
function onClick(e: MouseEvent) {
  const href = (e.target as HTMLElement).closest('a[data-to]')?.getAttribute('href')
  if (!href || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  if (!href.startsWith('#')) return void router.push(href)
  const anchor = decodeURIComponent(href.slice(1)).toLowerCase()
  const found = [...root.value?.querySelectorAll<HTMLElement>('[data-anchor]') ?? []].find(x => x.dataset.anchor === anchor)
  found?.scrollIntoView({ block: 'start' })
}
/** A picture that isn't there, or isn't one, is its text. */
function onError(e: Event) {
  const img = e.target
  if (!(img instanceof HTMLImageElement)) return
  const note = document.createElement('span')
  note.className = 'is-pic'
  note.textContent = img.alt.trim() || t('dashboard.repos.file.picture')
  img.replaceWith(note)
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html: through the allow-list above -->
  <div v-if="html !== null" ref="root" class="lmd selectable" @click="onClick" @error.capture="onError" v-html="html" />
  <LoreText v-else :text="text" :label="nameOf(path)" />
</template>

<style scoped>
.lmd { max-width: 76ch; padding: 8px 24px 0; font-size: var(--text-lg); line-height: var(--lh-lg); overflow-wrap: anywhere; }
.lmd :deep(:is(p, ul, ol, blockquote, pre, table, details)) { margin: 0 0 12px; }
.lmd :deep(:is(h1, h2, h3, h4, h5, h6)) { margin: 24px 0 8px; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); text-wrap: balance; scroll-margin-top: 16px; }
.lmd :deep(h1) { font-size: var(--text-xl); line-height: var(--lh-xl); }
.lmd :deep(> :first-child) { margin-top: 0; }
.lmd :deep(:is(h5, h6)) { color: var(--fg-muted); }
.lmd :deep(:is(strong, b)) { font-weight: var(--strong); }
.lmd :deep(:is(ul, ol)) { padding-left: 24px; }
.lmd :deep(li) { margin: 4px 0; }
.lmd :deep(li::marker) { color: var(--fg-subtle); }
.lmd :deep(a) { cursor: pointer; }
.lmd :deep(hr) { height: 1px; margin: 24px 0; border: 0; background: var(--line-soft); }
.lmd :deep(blockquote) { padding-left: 24px; color: var(--fg-muted); }
.lmd :deep(:is(code, kbd)) { padding: 1px 5px; border-radius: var(--radius-xs); background: var(--bg-code); font: 400 var(--text-code)/18px var(--font-mono); }
.lmd :deep(pre) { padding: 11px 23px; overflow-x: auto; border: 1px solid var(--line-soft); border-radius: var(--radius-lg); background: var(--bg-inset); line-height: var(--lh-sm); }
.lmd :deep(pre code) { padding: 0; background: none; font: inherit; }
.lmd :deep(table) { display: block; width: max-content; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: var(--text-sm); line-height: var(--lh-sm); }
.lmd :deep(:is(th, td)) { padding: 4px 24px 4px 0; border-bottom: 1px solid var(--line-soft); text-align: left; vertical-align: top; overflow-wrap: normal; }
.lmd :deep(th) { color: var(--fg-muted); font-weight: var(--strong); }
.lmd :deep(li:has(> input[type='checkbox'])) { list-style: none; }
.lmd :deep(li > input[type='checkbox']) { margin: 0 8px 0 -24px; vertical-align: -2px; accent-color: var(--accent); }
.lmd :deep(img) { max-width: 100%; height: auto; border-radius: var(--radius-xs); vertical-align: middle; }
.lmd :deep(.is-pic) { color: var(--fg-subtle); font-size: var(--text-sm); }
@media (max-width: 720px) { .lmd { padding: 8px 16px 0; } .lmd :deep(pre) { padding: 11px 15px; } }
</style>
