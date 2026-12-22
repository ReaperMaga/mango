<script setup lang="ts">
import { formatLocale } from '~/i18n'

/** One file's unified diff, as returned by `git_diff`. */
const props = defineProps<{
  /** null until the first load finishes */
  text: string | null
  error?: string | null
  /** Fill the parent (main pane) instead of sitting in a small inline box. */
  fill?: boolean
  /** Old and new side by side. Falls back to one column when only one side has lines. */
  split?: boolean
  /** Expose line anchors only when the caller can collect review comments. */
  comments?: boolean
}>()
defineEmits<{ comment: [line: { n: number; side: 'before' | 'after'; text: string }] }>()

interface Line {
  kind: 'hunk' | 'add' | 'del' | 'ctx' | 'meta'
  text: string
  /** Line number in the new file (old file for removed lines). */
  n: number | null
  /** Line numbers on each side, for the side-by-side view. */
  o: number | null
  w: number | null
}

const { t } = useI18n()

/** Rows drawn before the reader asks for the rest. */
const PAGE = 1200

/** A hunk's line: what it is in ("@@ function save()"), or its ranges when git names nothing. */
function hunkTitle(line: string): string {
  const m = line.match(/^(@{2,}) .+? @{2,}\s*(.*)$/)
  return m?.[2] ? `@@ ${m[2]}` : line
}

const parsed = computed(() => {
  const lines: Line[] = []
  let binary = false
  let truncated = false
  let renamedFrom: string | null = null
  let created = false
  let modeChanged = false
  let inHunk = false
  // Combined (merge) diffs carry one marker column per parent.
  let columns = 1
  let oldN = 0
  let newN = 0
  let widest = 0

  const source = props.text ?? ''
  const raw = source.split('\n')
  if (raw[raw.length - 1] === '') raw.pop()

  for (const line of raw) {
    if (line.startsWith('\\ Diff truncated')) { truncated = true; continue }
    if (line.startsWith('@@')) {
      const m = line.match(/^(@{2,}) (.+?) @{2,}/)
      columns = m ? m[1]!.length - 1 : 1
      const ranges = m ? m[2]!.split(' ') : []
      oldN = Number.parseInt(ranges[0]?.slice(1) ?? '', 10) || 0
      newN = Number.parseInt(ranges[ranges.length - 1]?.slice(1) ?? '', 10) || 0
      inHunk = true
      lines.push({ kind: 'hunk', text: hunkTitle(line), n: null, o: null, w: null })
      continue
    }
    if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) { inHunk = false; continue }
    if (!inHunk) {
      if (/^Binary files .* differ$/.test(line) || line === 'GIT binary patch') binary = true
      else if (line.startsWith('rename from ')) renamedFrom = line.slice('rename from '.length)
      else if (line.startsWith('new file mode ')) created = true
      else if (line.startsWith('old mode ')) modeChanged = true
      continue
    }
    if (line.startsWith('\\')) { lines.push({ kind: 'meta', text: line.replace(/^\\ ?/, ''), n: null, o: null, w: null }); continue }

    const marks = line.slice(0, columns)
    const kind = marks.includes('+') ? 'add' : marks.includes('-') ? 'del' : 'ctx'
    let n: number | null = null
    let o: number | null = null
    let w: number | null = null
    if (columns === 1) {
      n = kind === 'del' ? oldN : newN
      if (kind !== 'add') o = oldN++
      if (kind !== 'del') w = newN++
      widest = Math.max(widest, n)
    }
    lines.push({ kind, text: line.slice(columns), n, o, w })
  }

  return { lines, binary, truncated, renamedFrom, created, modeChanged, digits: Math.max(2, String(widest).length) }
})

const showAll = ref(false)
watch(() => props.text, () => (showAll.value = false))
const visible = computed(() => (showAll.value ? parsed.value.lines : parsed.value.lines.slice(0, PAGE)))
const hidden = computed(() => parsed.value.lines.length - visible.value.length)

/** The first line of every run of changed lines: where the arrows stop. */
const starts = computed(() => {
  const at = new Set<Line>()
  let inside = false
  for (const l of visible.value) {
    const changed = l.kind === 'add' || l.kind === 'del'
    if (changed && !inside) at.add(l)
    if (l.kind !== 'meta') inside = changed
  }
  return at
})
const hasChanges = computed(() => starts.value.size > 0)

const scroller = ref<HTMLElement | null>(null)
/** The change the arrows stand on; null once the reader scrolled away by hand. */
const at = ref<number | null>(null)
watch(() => props.text, () => { at.value = null })

/** Scroll to the next (1) or previous (-1) change. */
async function jump(dir: 1 | -1) {
  const marks = () => [...(scroller.value?.querySelectorAll<HTMLElement>('[data-change]') ?? [])]
  let all = marks()
  if (!all.length || !scroller.value) return
  const top = scroller.value.scrollTop
  let to: number
  if (at.value !== null) to = at.value + dir
  else if (dir > 0) to = all.findIndex(m => m.offsetTop >= top)
  else to = all.findLastIndex(m => m.offsetTop < top)
  // The next change may be among the lines not drawn yet.
  if (dir > 0 && (to < 0 || to >= all.length) && hidden.value > 0) {
    const last = all.length
    showAll.value = true
    await nextTick()
    all = marks()
    to = Math.min(last, all.length - 1)
  }
  to = to < 0 ? (dir > 0 ? all.length - 1 : 0) : Math.min(to, all.length - 1)
  at.value = to
  scroller.value.scrollTo({ top: Math.max(0, all[to]!.offsetTop - 60) })
}
defineExpose({ jump, hasChanges })

const release = () => { at.value = null }
/** The nth change's row, for the mark on the one the arrows stand on. */
const order = computed(() => new Map([...starts.value].map((l, i) => [l, i])))
const isAt = (...lines: (Line | null)[]) => at.value !== null && lines.some(l => l && order.value.get(l) === at.value)
const startsChange = (...lines: (Line | null)[]) => (lines.some(l => l && starts.value.has(l)) ? '' : undefined)

/** What to say when there are no lines to draw. */
const empty = computed(() => {
  const p = parsed.value
  if (props.text === null) return props.error ? null : t('git.diff.reading')
  if (p.binary) return t('git.diff.binary')
  if (p.lines.length) return null
  if (p.truncated) return null
  if (p.renamedFrom) return t('git.diff.moved')
  if (p.created) return t('git.diff.emptyFile')
  if (p.modeChanged) return t('git.diff.modeOnly')
  return t('git.diff.nothing')
})

const sign = { add: '+', del: '−', ctx: ' ', hunk: ' ', meta: ' ' } as const

/* ---------- side by side ---------- */

interface Row { head?: string; left: Line | null; right: Line | null }

/** Pair removed lines with the added lines that replaced them, hunk by hunk. */
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const dels: Line[] = []
  const adds: Line[] = []
  const flush = () => {
    const n = Math.max(dels.length, adds.length)
    for (let i = 0; i < n; i++) out.push({ left: dels[i] ?? null, right: adds[i] ?? null })
    dels.length = 0
    adds.length = 0
  }
  for (const l of visible.value) {
    if (l.kind === 'del') { dels.push(l); continue }
    if (l.kind === 'add') { adds.push(l); continue }
    flush()
    if (l.kind === 'hunk' || l.kind === 'meta') out.push({ head: l.text, left: null, right: null })
    else out.push({ left: l, right: l })
  }
  flush()
  return out
})

/** Two columns only help when both sides have something to compare. */
const sideBySide = computed(() => {
  if (!props.split) return false
  const kinds = new Set(parsed.value.lines.map(l => l.kind))
  return kinds.has('add') && kinds.has('del')
})
</script>

<template>
  <div class="gd" :class="{ 'gd--fill': fill }">
    <p v-if="error" class="gd__note gd__note--error selectable" role="alert">{{ error }}</p>
    <p v-if="parsed.renamedFrom" class="gd__note selectable">
      <i18n-t keypath="git.renamedFrom" scope="global"><template #path><code>{{ parsed.renamedFrom }}</code></template></i18n-t>
    </p>
    <p v-if="empty" class="gd__note">{{ empty }}</p>

    <div
      v-if="visible.length && sideBySide"
      ref="scroller"
      class="gd__scroll selectable"
      role="table"
      :aria-label="t('git.diff.splitLabel')"
      tabindex="0"
      :style="{ '--gd-digits': parsed.digits }"
      @wheel.passive="release"
      @pointerdown="release"
      @keydown="release"
    >
      <template v-for="(r, i) in rows" :key="i">
        <div v-if="r.head !== undefined" class="gd__head" role="row"><span role="cell">{{ r.head }}</span></div>
        <div v-else class="gd__pair" :class="{ 'is-at': isAt(r.left, r.right) }" role="row" :data-change="startsChange(r.left, r.right)">
          <div class="gd__side" :class="`is-${r.left?.kind ?? 'none'}`" role="cell">
            <span class="gd__num tabular" aria-hidden="true">{{ r.left?.o ?? '' }}</span>
            <span class="gd__sign" aria-hidden="true">{{ r.left ? sign[r.left.kind] : '' }}</span>
            <span class="gd__text">{{ r.left ? (r.left.text || ' ') : '' }}</span>
          </div>
          <div class="gd__side" :class="`is-${r.right?.kind ?? 'none'}`" role="cell">
            <span class="gd__num tabular" aria-hidden="true">{{ r.right?.w ?? '' }}</span>
            <span class="gd__sign" aria-hidden="true">{{ r.right ? sign[r.right.kind] : '' }}</span>
            <span class="gd__text">{{ r.right ? (r.right.text || ' ') : '' }}</span>
          </div>
        </div>
      </template>
    </div>

    <div
      v-else-if="visible.length"
      ref="scroller"
      class="gd__scroll selectable"
      role="table"
      :aria-label="t('git.diff.label')"
      tabindex="0"
      :style="{ '--gd-digits': parsed.digits }"
      @wheel.passive="release"
      @pointerdown="release"
      @keydown="release"
    >
      <!-- One box as wide as the longest line, so row washes reach the end when scrolled sideways. -->
      <div class="gd__lines">
        <div
          v-for="(l, i) in visible"
          :key="i"
          class="gd__line"
          :class="[`is-${l.kind}`, { 'is-at': isAt(l) }]"
          role="row"
          :data-change="startsChange(l)"
        >
          <button v-if="comments && l.kind === 'del' && l.o" type="button" class="gd__num gd__comment tabular"
            :aria-label="t('runUI.line', { n: l.o })" :title="t('runUI.line', { n: l.o })"
            @click="$emit('comment', { n: l.o, side: 'before', text: l.text })">{{ l.o }}</button>
          <span v-else class="gd__num tabular" aria-hidden="true">{{ l.o ?? '' }}</span>
          <button v-if="comments && l.w" type="button" class="gd__num gd__comment tabular"
            :aria-label="t('runUI.line', { n: l.w })" :title="t('runUI.line', { n: l.w })"
            @click="$emit('comment', { n: l.w, side: 'after', text: l.text })">{{ l.w }}</button>
          <span v-else class="gd__num tabular" aria-hidden="true">{{ l.w ?? '' }}</span>
          <span class="gd__sign" aria-hidden="true">{{ sign[l.kind] }}</span>
          <span class="gd__text" role="cell">{{ l.text || ' ' }}</span>
        </div>
      </div>
    </div>

    <button v-if="hidden > 0" type="button" class="gd__more" @click="showAll = true">
      {{ t('git.diff.more', { n: hidden.toLocaleString(formatLocale()) }, hidden) }}
    </button>
    <p v-if="parsed.truncated" class="gd__note">{{ t('git.diff.truncated') }}</p>
  </div>
</template>

<style scoped>
.gd { margin: 0 0 var(--space-2); border: 1px solid var(--line-soft); border-radius: var(--radius-lg); overflow: hidden; }
.gd__note { margin: 0; padding: 8px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); color: var(--fg-muted); overflow-wrap: anywhere; }
.gd__note code { font: 400 var(--text-code)/var(--lh-sm) var(--font-mono); color: var(--fg); }
.gd__note--error { color: var(--ripe-error-fg); white-space: pre-wrap; }

.gd__scroll {
  position: relative;
  max-height: 340px;
  padding: 8px 0;
  overflow: auto;
  font: 400 var(--text-code)/var(--lh-sm) var(--font-mono);
  font-variant-ligatures: none;
  tab-size: 4;
}
.gd__scroll:focus-visible { outline-offset: -2px; }

/* Two columns of line numbers, the sign, the code. */
.gd__lines { width: max-content; min-width: 100%; }
.gd__line { display: flex; padding-right: 16px; white-space: pre; }
.gd__num {
  flex: none;
  width: calc(var(--gd-digits, 2) * 1ch + 16px);
  padding: 0 8px 0 0;
  text-align: right;
  font: inherit;
  color: var(--fg-subtle);
  user-select: none;
  -webkit-user-select: none;
}
.gd__sign { flex: none; width: 24px; padding-left: 8px; user-select: none; -webkit-user-select: none; }
.gd__comment { cursor: pointer; }
.gd__comment:hover { color: var(--fg); text-decoration: underline; }
.gd__comment:focus-visible { outline-offset: -2px; }

.is-add { background: var(--diff-add-bg); }
.is-del { background: var(--diff-del-bg); }
.is-add > .gd__sign { color: var(--diff-add-fg); }
.is-del > .gd__sign { color: var(--diff-del-fg); }
:is(.is-add, .is-del) > .gd__num { color: var(--fg-muted); }
:is(.is-hunk, .is-meta) > .gd__text { color: var(--fg-subtle); }
.gd__line.is-hunk:not(:first-child) { margin-top: 8px; }
/* The change the arrows stand on. */
.is-at .gd__num, .is-at .gd__sign { color: var(--fg); font-weight: var(--strong); }

/* ---------- main pane (fill) ---------- */
.gd--fill { display: flex; flex-direction: column; height: 100%; margin: 0; border: 0; border-radius: 0; }
.gd--fill .gd__scroll { flex: 1; min-height: 0; max-height: none; }
.gd--fill .gd__num { width: max(40px, calc(var(--gd-digits, 2) * 1ch + 16px)); }
.gd--fill :is(.gd__line, .gd__side) > .gd__num:first-child { width: max(56px, calc(var(--gd-digits, 2) * 1ch + 24px)); }

/* ---------- side by side ---------- */
.gd__pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.gd__side { display: flex; min-width: 0; padding-right: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.gd__side .gd__text { min-width: 0; }
.gd__side + .gd__side { border-left: 1px solid var(--line-soft); }
/* Nothing stood here on this side. */
.gd__side.is-none { background: var(--bg-inset); }
.gd__head { padding: 0 16px 0 calc(max(56px, var(--gd-digits, 2) * 1ch + 24px) + 24px); color: var(--fg-subtle); white-space: pre-wrap; overflow-wrap: anywhere; }
.gd__head:not(:first-child) { padding-top: 8px; }

.gd__more { flex: none; display: block; width: 100%; height: var(--h-row); border-top: 1px solid var(--line-soft); font-size: var(--text-sm); color: var(--fg-muted); }
.gd__more:hover { background: var(--bg-hover); color: var(--fg); }
.gd__more:focus-visible { outline-offset: -2px; }
</style>
