<script setup lang="ts">
import { Check, ChevronDown, ChevronRight, Play, RotateCw, Square, X } from 'lucide-vue-next'
import { useOverlay } from '~/composables/useOverlay'
import { openExternal } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useRunConfigs, type LiveForward } from '~/stores/run'
import type { RunConfig } from '~/types/run'
import { commandsOf, groupDir, isCompound, pickerSections } from '~/utils/runConfigs'

/**
 * The run configuration picker under the titlebar's widget. A popup of its own (not UiMenu): each row is a name with
 * its command at the end, and an end slot with the chosen one's check, or run, run again and stop.
 *
 * A search on top finds any configuration by name, command or folder. Without one: the forwarded ports of a
 * remote project, the configurations run last (or a few to start with), and "All configurations", which unfolds
 * the rest by folder in place. Enter chooses, Shift+Enter runs (again), Delete stops forwarding a port.
 */
const props = defineProps<{ path: string }>()

const { t } = useI18n()
const ws = useWorkspace()
const runs = useRunConfigs()
const uid = useId()

const open = ref(false)
/* An open menu hides the browsers' native pages, which would cover it. */
useOverlay(() => open.value)

const root = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)
const search = useTemplateRef<{ el: HTMLInputElement | null }>('field')
const field = computed(() => search.value?.el ?? null)
const query = ref('')
const active = ref<string | null>(null)
/* Set once the keyboard moves the highlight: only then does the highlighted row show its buttons (the pointer shows them on hover). */
const keyed = ref(false)
/** The rest of the configurations are folded under one row until it is opened (kept while the app runs). */
const showAll = ref(false)
const pos = ref({ top: 0, right: 8, maxHeight: 400 })
/* The width it opened with is its least: it does not shrink as a search leaves rows out. */
const minWidth = ref<number | null>(null)

const configs = computed(() => runs.configsFor(props.path))
const selected = computed(() => runs.selectedFor(props.path))
const forwards = computed(() => runs.forwardsFor(props.path))
const detecting = computed(() => !!runs.detecting[props.path])
const sections = computed(() => pickerSections(configs.value, runs.recentFor(props.path), selected.value?.id ?? null))

/** The project's name heads its own folder's group; a sub-project's folder heads its. */
const groupName = (dir: string) => dir || ws.activeProject?.name || t('run.project')
/** What a configuration's row says under its name: its command line, or each of them. */
const commandHint = (c: RunConfig) => (isCompound(c) ? commandsOf(c).map(x => x.command).join('  +  ') : c.command)
const liveOf = (c: RunConfig) => runs.liveRun(props.path, c.id)

/* ---------- search ---------- */
const needle = computed(() => query.value.trim().toLowerCase())
const matches = (c: RunConfig) => [c.name, commandHint(c), groupDir(c)].some(s => s.toLowerCase().includes(needle.value))
/** A text in pieces, the parts that match the search marked. */
function pieces(text: string): Array<{ s: string; hit: boolean }> {
  const q = needle.value
  if (!q) return [{ s: text, hit: false }]
  const out: Array<{ s: string; hit: boolean }> = []
  const low = text.toLowerCase()
  let at = 0
  for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, at)) {
    if (i > at) out.push({ s: text.slice(at, i), hit: false })
    out.push({ s: text.slice(i, i + q.length), hit: true })
    at = i + q.length
  }
  if (at < text.length) out.push({ s: text.slice(at), hit: false })
  return out
}

/* ---------- rows ---------- */
type Row =
  | { type: 'head'; key: string; label: string }
  | { type: 'sep'; key: string }
  | { type: 'forward'; key: string; f: LiveForward }
  | { type: 'config'; key: string; c: RunConfig; dir: string }
  | { type: 'all'; key: string; count: number }
  | { type: 'note'; key: string; label: string; hint?: string }
  | { type: 'empty'; key: string }
interface FootRow { key: string; label: string; disabled?: boolean; onSelect: () => void }

const configRow = (c: RunConfig, withDir: boolean): Row => ({ type: 'config', key: `c:${c.id}`, c, dir: withDir ? groupDir(c) : '' })

const rows = computed<Row[]>(() => {
  const out: Row[] = []
  // A search looks through every configuration, each with its folder.
  if (needle.value) {
    const hits = configs.value.filter(matches)
    for (const c of hits) out.push(configRow(c, true))
    if (!hits.length && configs.value.length) out.push({ type: 'empty', key: 'empty' })
  } else {
    // First, ports of this project's environment reachable here: open one in the system browser, or stop it.
    forwards.value.forEach((f, i) => {
      if (i === 0) out.push({ type: 'head', key: 'h:forwarded', label: t('run.forwarded') })
      out.push({ type: 'forward', key: `f:${f.key}`, f })
    })
    // The configurations run last, or a few to start with; their folder beside them, as they come from several.
    const { top, rest, recent } = sections.value
    if (top.length) {
      if (recent) out.push({ type: 'head', key: 'h:recent', label: t('run.recent') })
      else if (out.length) out.push({ type: 'sep', key: 's:top' })
    }
    for (const c of top) out.push(configRow(c, true))
    // The rest, folded under one row: by folder once shown, the project's own first.
    if (rest.length) {
      out.push({ type: 'all', key: 'all', count: configs.value.length })
      if (showAll.value) {
        let group: string | null = null
        for (const c of rest) {
          const g = groupName(groupDir(c))
          if (g !== group) out.push({ type: 'head', key: `h:dir:${g}`, label: g })
          out.push(configRow(c, false))
          group = g
        }
      }
    }
  }
  if (!configs.value.length) {
    const error = runs.detectError[props.path]
    out.push({ type: 'note', key: 'note', label: detecting.value ? t('run.looking') : error ? t('run.lookFailed') : t('run.none'), hint: error ?? undefined })
  }
  return out
})

const footRows = computed<FootRow[]>(() => {
  const p = props.path
  const out: FootRow[] = [
    { key: 'edit', label: t('run.edit'), onSelect: () => runs.openDialog(p) },
    { key: 'add', label: t('run.add'), onSelect: () => runs.openDialog(p, 'new') },
    { key: 'look', label: detecting.value ? t('run.looking') : t('run.lookAgain'), disabled: detecting.value, onSelect: () => void runs.detect(p, true) },
  ]
  const hidden = runs.hiddenFor(p).length
  if (hidden) out.push({ key: 'restore', label: t('run.restore', hidden), onSelect: () => runs.restoreHidden(p) })
  return out
})

/** The rows the keyboard walks, in order: the list's, then the foot's. */
const nav = computed(() => [
  ...rows.value.filter(r => r.type === 'forward' || r.type === 'config' || r.type === 'all').map(r => r.key),
  ...footRows.value.filter(r => !r.disabled).map(r => r.key),
])
const current = computed(() => rows.value.find(r => r.key === active.value) ?? footRows.value.find(r => r.key === active.value) ?? null)
const rowId = (key: string) => `${uid}-${key.replace(/[^\w-]/g, '_')}`

/* ---------- open, close, place ---------- */
const GAP = 4
const MARGIN = 8

/** The control in the slot that opens the menu. */
const trigger = () => root.value?.querySelector<HTMLElement>('[aria-haspopup]') ?? root.value?.querySelector<HTMLElement>('button') ?? null

/** Under its button, right edges lined up; it grows to the left and down to the window's edge. */
function place() {
  const el = trigger()
  if (!el) return
  const r = el.getBoundingClientRect()
  const top = r.bottom + GAP
  pos.value = { top, right: Math.max(MARGIN, window.innerWidth - r.right), maxHeight: Math.max(160, window.innerHeight - top - MARGIN) }
}

function reveal() {
  pop.value?.querySelector<HTMLElement>('.pop-row.is-active')?.scrollIntoView({ block: 'nearest' })
}

async function show() {
  // Configurations are looked for again (when stale) as the picker opens.
  void runs.detect(props.path)
  query.value = ''
  keyed.value = false
  minWidth.value = null
  place()
  open.value = true
  const chosen = selected.value ? `c:${selected.value.id}` : null
  active.value = chosen && nav.value.includes(chosen) ? chosen : nav.value[0] ?? null
  await nextTick()
  if (pop.value) minWidth.value = pop.value.offsetWidth
  field.value?.focus({ preventScroll: true })
  reveal()
}
function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (refocus) trigger()?.focus()
}
function toggle() {
  open.value ? close() : show()
}

/* Typing narrows the rows: the first one left is highlighted. */
watch(query, () => {
  active.value = nav.value[0] ?? null
  nextTick(reveal)
})
/* Rows that went (a port no longer forwarded, a configuration removed) move the highlight to a neighbour. */
watch(nav, (now, before) => {
  if (!open.value || active.value === null || now.includes(active.value)) return
  const at = Math.max(0, (before ?? []).indexOf(active.value))
  active.value = now[Math.min(at, now.length - 1)] ?? null
})
watch(() => props.path, () => close())

/* ---------- what rows do ---------- */
function choose(key: string | null) {
  const row = rows.value.find(r => r.key === key)
  if (row?.type === 'config') {
    close()
    runs.select(props.path, row.c.id)
  } else if (row?.type === 'forward') {
    close()
    openExternal(`http://localhost:${row.f.local}`).catch(() => {})
  } else if (row?.type === 'all') {
    // The rows change under the menu: it keeps the keyboard and the highlight on this row.
    showAll.value = !showAll.value
    nextTick(() => { field.value?.focus({ preventScroll: true }); reveal() })
  } else {
    const foot = footRows.value.find(r => r.key === key)
    if (!foot || foot.disabled) return
    close()
    foot.onSelect()
  }
}
/** A configuration row's run button (Shift+Enter): run it, or run it again (proxied as it ran) while it runs. */
function runRow(c: RunConfig) {
  const live = liveOf(c)
  close()
  runs.run(props.path, c.id, !!live?.run?.proxied)
}
/** Stop every command of a configuration's run; the menu stays, to show it stopping. */
function stopRow(c: RunConfig) {
  runs.stopConfig(props.path, c.id)
}
function unforward(f: LiveForward) {
  void runs.unforward(f.key)
  nextTick(() => field.value?.focus({ preventScroll: true }))
}

function stopLabel(c: RunConfig) {
  return liveOf(c)?.run?.stopping ? t('run.stopNow') : t('run.stopNamed', { name: c.name })
}

/* ---------- keyboard ---------- */
function onKey(e: KeyboardEvent) {
  const inField = !!field.value && e.target === field.value
  const row = current.value
  const forward = row && 'type' in row && row.type === 'forward' ? row.f : null
  // In the search field Delete stops forwarding only with the caret at the end (where it would delete nothing); Backspace edits.
  const caretAtEnd = inField && field.value!.selectionStart === query.value.length && field.value!.selectionEnd === query.value.length
  if (forward && (inField ? e.key === 'Delete' && caretAtEnd : e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault()
    unforward(forward)
    return
  }
  // The field keeps the keys that edit its text (Home and End once there is some).
  if (inField && (e.key === ' ' || e.key === 'Backspace' || e.key === 'Delete' || ((e.key === 'Home' || e.key === 'End') && query.value))) return
  const list = nav.value
  const at = active.value === null ? -1 : list.indexOf(active.value)
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
    e.preventDefault()
    keyed.value = true
    if (e.key === 'ArrowDown') active.value = list[(at + 1) % list.length] ?? null
    else if (e.key === 'ArrowUp') active.value = list[(at - 1 + list.length) % list.length] ?? null
    else if (e.key === 'Home') active.value = list[0] ?? null
    else active.value = list[list.length - 1] ?? null
    nextTick(reveal)
  } else if (e.key === 'Enter' && e.shiftKey && row && 'type' in row && row.type === 'config') {
    e.preventDefault()
    runRow(row.c)
  } else if (e.key === 'Enter' || (e.key === ' ' && !inField)) {
    e.preventDefault()
    choose(active.value)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    // A search is cleared first; the next Escape closes.
    if (query.value) query.value = ''
    else close(true)
  } else if (e.key === 'Tab') {
    e.preventDefault()
    close(true)
  } else if (!inField && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // Typing anywhere in the menu searches.
    e.preventDefault()
    query.value += e.key
    field.value?.focus({ preventScroll: true })
  }
}

/* A press inside the menu keeps the keyboard in the search field. */
function onPopDown(e: MouseEvent) {
  if (e.target !== field.value) e.preventDefault()
}
function onDocDown(e: MouseEvent) {
  if (!open.value) return
  const el = e.target as Node
  if (root.value?.contains(el) || pop.value?.contains(el)) return
  close()
}
/** Scrolling or resizing moves the trigger: keep it simple and close. */
function onViewportChange(e: Event) {
  if (!open.value) return
  if (e.type === 'scroll' && pop.value?.contains(e.target as Node)) return
  close()
}
onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

defineExpose({ show, close, toggle })
</script>

<template>
  <div ref="root" class="rm">
    <slot :open="open" :toggle="toggle" />
    <Teleport to="body">
      <Transition name="menu">
        <div
          v-if="open"
          ref="pop"
          class="rm-pop pop"
          :class="{ 'is-keyed': keyed }"
          :style="{ top: `${pos.top}px`, right: `${pos.right}px`, maxHeight: `${pos.maxHeight}px`, minWidth: minWidth ? `${minWidth}px` : undefined }"
          tabindex="-1"
          @keydown="onKey"
          @mousedown="onPopDown"
        >
          <UiSearch
            ref="field"
            v-model="query"
            class="pop-search"
            :label="t('run.find')"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            :aria-controls="`${uid}-menu`"
            :aria-activedescendant="active ? rowId(active) : undefined"
          />
          <div :id="`${uid}-menu`" class="rm-menu" role="menu" :aria-label="t('run.configurations')">
            <div ref="body" class="rm-body">
              <template v-for="row in rows" :key="row.key">
                <div v-if="row.type === 'head'" class="pop-head" role="presentation">{{ row.label }}</div>
                <div v-else-if="row.type === 'sep'" class="pop-sep" role="separator" />
                <!-- A configuration: its name, its folder, its command (or that it runs), the end slot. -->
                <div
                  v-else-if="row.type === 'config'"
                  :id="rowId(row.key)"
                  class="pop-row"
                  :class="{ 'is-active': row.key === active }"
                  role="menuitemradio"
                  :aria-checked="row.c.id === selected?.id"
                  aria-keyshortcuts="Shift+Enter"
                  @mouseenter="active = row.key"
                  @click="choose(row.key)"
                >
                  <span class="pop-label"><template v-for="(p, k) in pieces(row.c.name)" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template><span v-if="row.dir" class="rm-dir" :title="row.dir"><template v-for="(p, k) in pieces(row.dir)" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span></span>
                  <span v-if="liveOf(row.c)" class="pop-aside is-done">{{ t('run.running') }}</span>
                  <span v-else class="pop-aside" :title="commandHint(row.c)"><template v-for="(p, k) in pieces(commandHint(row.c))" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span>
                  <!-- Not nested <button>s (invalid inside the row): the keyboard runs with Shift+Enter. -->
                  <template v-if="liveOf(row.c)">
                    <span class="rm-btn rm-btn--quiet" :title="`${t('run.rerunNamed', { name: row.c.name })} (Shift+Enter)`" :aria-label="t('run.rerunNamed', { name: row.c.name })" @click.stop="runRow(row.c)"><RotateCw /></span>
                    <span class="rm-btn" :title="stopLabel(row.c)" :aria-label="stopLabel(row.c)" @click.stop="stopRow(row.c)"><Square /></span>
                  </template>
                  <span v-else class="rm-end">
                    <Check v-if="row.c.id === selected?.id" class="rm-check" aria-hidden="true" />
                    <span class="rm-btn rm-btn--quiet" :title="`${t('run.runNamed', { name: row.c.name })} (Shift+Enter)`" :aria-label="t('run.runNamed', { name: row.c.name })" @click.stop="runRow(row.c)"><Play /></span>
                  </span>
                </div>
                <!-- A forwarded port: open it here; its end slot stops forwarding (Delete). -->
                <div
                  v-else-if="row.type === 'forward'"
                  :id="rowId(row.key)"
                  class="pop-row"
                  :class="{ 'is-active': row.key === active }"
                  role="menuitem"
                  @mouseenter="active = row.key"
                  @click="choose(row.key)"
                >
                  <span class="pop-label">localhost:{{ row.f.local }}</span>
                  <span class="pop-aside">{{ row.f.local === row.f.port ? t('run.samePort') : t('run.toPort', { port: row.f.port }) }}</span>
                  <span class="rm-btn" :title="`${t('run.unforward', { port: row.f.local })} (Delete)`" :aria-label="t('run.unforward', { port: row.f.local })" @click.stop="unforward(row.f)"><X /></span>
                </div>
                <div
                  v-else-if="row.type === 'all'"
                  :id="rowId(row.key)"
                  class="pop-row"
                  :class="{ 'is-active': row.key === active }"
                  role="menuitem"
                  :aria-expanded="showAll"
                  @mouseenter="active = row.key"
                  @click="choose(row.key)"
                >
                  <span class="pop-label">{{ t('run.all') }}</span>
                  <span class="pop-aside tabular">{{ row.count }}</span>
                  <span class="pop-ic"><ChevronDown v-if="showAll" /><ChevronRight v-else /></span>
                </div>
                <div v-else-if="row.type === 'note'" class="rm-note" role="menuitem" aria-disabled="true">{{ row.label }}<span v-if="row.hint" class="m-small">{{ row.hint }}</span></div>
                <div v-else-if="row.type === 'empty'" class="rm-note" role="presentation">{{ t('run.dialog.noMatch') }}</div>
              </template>
            </div>
            <div class="pop-foot" role="none">
              <button
                v-for="row in footRows"
                :id="rowId(row.key)"
                :key="row.key"
                type="button"
                class="pop-row"
                :class="{ 'is-active': row.key === active }"
                role="menuitem"
                :disabled="row.disabled"
                tabindex="-1"
                @mouseenter="!row.disabled && (active = row.key)"
                @click="choose(row.key)"
              >
                <span class="pop-label">{{ row.label }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.rm { display: inline-flex; min-width: 0; }
</style>

<!-- The popup lives in <body>, outside this component's scoped subtree. Surface and rows come from `.pop*`. -->
<style>
.rm-pop { position: fixed; z-index: 80; display: flex; flex-direction: column; width: max-content; min-width: min(304px, calc(100vw - 16px)); max-width: min(480px, calc(100vw - 16px)); overflow: hidden; --pop-origin: top right; }
/* The rows scroll between the search and the foot, which stay put. */
.rm-menu { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.rm-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.rm-pop .pop-label { flex: 1 1 auto; min-width: 96px; }
.rm-pop .pop-aside { flex: 0 1000 auto; min-width: 48px; max-width: none; text-align: right; }
.rm-pop .pop-aside.is-done { flex: none; color: var(--ripe-done-fg); }
.rm-dir { margin-left: 8px; color: var(--fg-subtle); font-size: var(--text-xs); }
.rm-hit { background: none; color: var(--accent-ink); }
/* The end slot keeps its place in every row, so commands line up: the check, which turns into run under the pointer. */
.rm-end { position: relative; flex: none; width: 16px; height: 16px; }
.rm-end > * { position: absolute; inset: 0; }
.rm-check { width: 16px; height: 16px; stroke-width: 1.75; color: var(--accent-ink); }
.rm-btn { display: grid; place-items: center; flex: none; width: 24px; height: 24px; margin: 0 -4px; border-radius: var(--radius-xs); color: var(--fg-subtle); }
.rm-end > .rm-btn { inset: -4px; margin: 0; }
.rm-btn svg { width: 14px; height: 14px; stroke-width: 1.75; }
.rm-btn:hover { background: var(--bg-hover); color: var(--fg); }
.rm-btn--quiet { visibility: hidden; }
.rm-pop .pop-row:hover .rm-btn--quiet, .is-keyed .pop-row.is-active .rm-btn--quiet { visibility: visible; }
.rm-pop .pop-row:hover .rm-check, .is-keyed .pop-row.is-active .rm-check { visibility: hidden; }
.rm-note { display: grid; padding: 4px 8px; color: var(--fg-subtle); white-space: normal; overflow-wrap: anywhere; }
</style>
