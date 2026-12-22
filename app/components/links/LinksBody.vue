<script setup lang="ts">
import { openExternal } from '~/composables/useBackend'
import { safeHtml } from '~/utils/safeHtml'

/**
 * A description or release notes as GitHub or GitLab renders them, sanitised here (`safeHtml`:
 * allow-listed tags, https links and pictures only) and set in Mango's own reading type.
 */
const props = defineProps<{
  html: string | null | undefined
  /** The item's page: GitLab's links and uploads from the server's root are read against it. */
  base?: string
  /** Said when there is nothing to read. */
  empty: string
}>()
const body = computed(() => safeHtml(props.html ?? '', props.base))

/** Links open in the browser, never inside Mango's window. */
function onClick(e: MouseEvent) {
  const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a) return
  e.preventDefault()
  if (/^(https?:|mailto:)/i.test(a.href)) openExternal(a.href).catch(() => {})
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitised by safeHtml -->
  <div v-if="body" class="lb selectable" @click="onClick" v-html="body" />
  <p v-else class="m-note m-quiet lb__none">{{ empty }}</p>
</template>

<style scoped>
.lb { padding: 4px 8px 8px; color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.lb__none { margin: 0; color: var(--fg-subtle); }
.lb :deep(> *:first-child) { margin-top: 0; }
.lb :deep(> *:last-child) { margin-bottom: 0; }
.lb :deep(p), .lb :deep(details), .lb :deep(blockquote) { margin: 0 0 8px; }
.lb :deep(:is(ul, ol)) { margin: 0 0 8px; padding-left: 16px; }
.lb :deep(li) { margin: 4px 0; }
.lb :deep(li::marker) { color: var(--fg-subtle); }
.lb :deep(li:has(> input[type='checkbox'])) { list-style: none; margin-left: -16px; }
/* Task list boxes from the forge: shown, never pressed. */
.lb :deep(input[type='checkbox']) { width: 14px; height: 14px; margin: 0 6px 0 0; vertical-align: -2px; accent-color: var(--accent); pointer-events: none; }
.lb :deep(:is(h1, h2, h3, h4, h5, h6)) { margin: 16px 0 4px; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); color: var(--fg); }
.lb :deep(:is(strong, b)) { font-weight: var(--strong); color: var(--fg); }
.lb :deep(a) { color: var(--accent-ink); }
.lb :deep(:is(code, kbd)) { font: 400 var(--text-code)/18px var(--font-mono); padding: 1px 5px; border-radius: var(--radius-xs); background: var(--bg-raised); }
.lb :deep(pre) { margin: 0 0 8px; padding: 7px 11px; border: 1px solid var(--line-soft); border-radius: var(--radius-sm); background: var(--bg-inset); font: 400 var(--text-code)/var(--lh-sm) var(--font-mono); white-space: pre-wrap; }
.lb :deep(pre code) { padding: 0; background: none; font: inherit; }
.lb :deep(blockquote) { padding-left: 16px; color: var(--fg-subtle); }
.lb :deep(hr) { height: 1px; margin: 16px 0; border: 0; background: var(--line-soft); }
.lb :deep(table) { display: block; max-width: 100%; margin: 0 0 8px; overflow-x: auto; border-collapse: collapse; font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.lb :deep(:is(th, td)) { padding: 4px 16px 4px 0; border-bottom: 1px solid var(--line-soft); text-align: left; }
.lb :deep(th) { font-weight: var(--strong); }
.lb :deep(:is(img, video)) { max-width: 100%; height: auto; border-radius: var(--radius-sm); }
.lb :deep(summary) { cursor: default; }
</style>
