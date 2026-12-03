<script setup lang="ts">
import { Cable, Check, ChevronDown, ChevronRight, Play, Plus, RefreshCw, RotateCw, Search, Settings2, Square, Undo2, X } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useOverlay } from '~/composables/useOverlay'
import { openExternal } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useRunConfigs, type LiveForward } from '~/stores/run'
import type { RunConfig } from '~/types/run'
import { commandsOf, groupDir, isCompound, pickerSections } from '~/utils/runConfigs'
import { runConfigIcon } from '~/utils/runKinds'

/**
 * The run configuration picker under the titlebar's widget. A popup of its own (not UiMenu) because every row
 * shares one column grid: kind, name over its command, folder, and the end slot (run, the chosen one's check,
 * stop and run again while it runs), so names, folders and buttons line up down the list.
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
const field = ref<HTMLInputElement | null>(null)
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
const sections = computed(() => pickerSections(configs.value, runs.recent[props.path] ?? [], selected.value?.id ?? null))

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
interface FootRow { key: string; label: string; icon: Component; disabled?: boolean; onSelect: () => void }

const configRow = (c: RunConfig, withDir: boolean): Row => ({ type: 'config', key: `c:${c.id}`, c, dir: withDir ? groupDir(c) : '' })

/* The folder and end columns are the same width in every row: sized here from the longest folder and whether
   anything runs, so rows line up without a shared (sub)grid. */
const columns = computed(() => {
  const configRows = rows.value.filter((r): r is Extract<Row, { type: 'config' }> => r.type === 'config')
  const longest = Math.max(0, ...configRows.map(r => (r.dir ?? '').length))
  const running = configRows.some(r => !!liveOf(r.c))
  return { '--rm-dir-ch': String(longest), '--rm-end-w': running ? '50px' : '24px' }
})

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
    { key: 'edit', label: t('run.edit'), icon: Settings2, onSelect: () => runs.openDialog(p) },
    { key: 'add', label: t('run.add'), icon: Plus, onSelect: () => runs.openDialog(p, 'new') },
    { key: 'look', label: detecting.value ? t('run.looking') : t('run.lookAgain'), icon: RefreshCw, disabled: detecting.value, onSelect: () => void runs.detect(p, true) },
  ]
  const hidden = runs.hidden[p]?.length ?? 0
  if (hidden) out.push({ key: 'restore', label: t('run.restore', hidden), icon: Undo2, onSelect: () => runs.restoreHidden(p) })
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
const GAP = 6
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
  pop.value?.querySelector<HTMLElement>('.rm-row.is-active, .rm-foot .is-active')?.scrollIntoView({ block: 'nearest' })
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
      <Transition name="rm">
        <div
          v-if="open"
          ref="pop"
          class="rm-pop pop"
          :class="{ 'is-keyed': keyed }"
          :style="{
            top: `${pos.top}px`,
            right: `${pos.right}px`,
            maxHeight: `${pos.maxHeight}px`,
            minWidth: minWidth ? `${minWidth}px` : undefined,
          }"
          tabindex="-1"
          @keydown="onKey"
          @mousedown="onPopDown"
        >
          <label class="pop-search">
            <Search aria-hidden="true" />
            <input
              ref="field"
              v-model="query"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              :aria-controls="`${uid}-menu`"
              :aria-activedescendant="active ? rowId(active) : undefined"
              :aria-label="t('run.find')"
              :placeholder="t('run.find')"
              autocomplete="off"
              spellcheck="false"
            >
            <span class="kbd-chip" aria-hidden="true">Esc</span>
          </label>
          <div :id="`${uid}-menu`" class="rm-menu" role="menu" :aria-label="t('run.configurations')">
            <div ref="body" class="rm-body">
              <div class="rm-grid" :style="columns">
                <template v-for="row in rows" :key="row.key">
                  <div v-if="row.type === 'head'" class="pop-head" role="presentation">{{ row.label }}</div>
                  <div v-else-if="row.type === 'sep'" class="pop-sep" role="separator" />

                  <!-- A configuration: kind, name over its command (or that it runs), folder, the end slot. -->
                  <div
                    v-else-if="row.type === 'config'"
                    :id="rowId(row.key)"
                    class="pop-row rm-row"
                    :class="{ 'is-active': row.key === active, 'is-checked': row.c.id === selected?.id, 'is-running': !!liveOf(row.c) }"
                    role="menuitemradio"
                    :aria-checked="row.c.id === selected?.id"
                    aria-keyshortcuts="Shift+Enter"
                    @mouseenter="active = row.key"
                    @click="choose(row.key)"
                  >
                    <span class="pop-ic"><component :is="runConfigIcon(row.c)" /></span>
                    <span class="rm-text rm-text--line">
                      <span class="rm-name"><template v-for="(p, k) in pieces(row.c.name)" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span>
                      <span v-if="liveOf(row.c)" class="rm-state">
                        <span class="rm-dot" aria-hidden="true"><UiRipenessDot status="working" :size="10" /></span>{{ t('run.running') }}
                      </span>
                      <span v-else class="rm-cmd"><template v-for="(p, k) in pieces(commandHint(row.c))" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span>
                    </span>
                    <span v-if="row.dir" class="rm-dir" :title="row.dir"><bdi><template v-for="(p, k) in pieces(row.dir)" :key="k"><mark v-if="p.hit" class="rm-hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></bdi></span>
                    <span v-else />
                    <!-- Not nested <button>s (invalid inside the row): the keyboard runs with Shift+Enter. -->
                    <span class="rm-end">
                      <template v-if="liveOf(row.c)">
                        <span
                          class="rm-btn rm-btn--again"
                          :title="`${t('run.rerunNamed', { name: row.c.name })} (Shift+Enter)`"
                          :aria-label="t('run.rerunNamed', { name: row.c.name })"
                          @click.stop="runRow(row.c)"
                        ><RotateCw /></span>
                        <span
                          class="rm-btn rm-btn--stop"
                          :title="stopLabel(row.c)"
                          :aria-label="stopLabel(row.c)"
                          @click.stop="stopRow(row.c)"
                        ><Square /></span>
                      </template>
                      <span
                        v-else
                        class="rm-btn rm-btn--go"
                        :class="{ 'is-chosen': row.c.id === selected?.id }"
                        :title="`${t('run.runNamed', { name: row.c.name })} (Shift+Enter)`"
                        :aria-label="t('run.runNamed', { name: row.c.name })"
                        @click.stop="runRow(row.c)"
                      >
                        <Check v-if="row.c.id === selected?.id" class="rm-check" aria-hidden="true" />
                        <Play class="rm-play" aria-hidden="true" />
                      </span>
                    </span>
                  </div>

                  <!-- A forwarded port: open it here; its end slot stops forwarding (Delete). -->
                  <div
                    v-else-if="row.type === 'forward'"
                    :id="rowId(row.key)"
                    class="pop-row rm-row"
                    :class="{ 'is-active': row.key === active }"
                    role="menuitem"
                    @mouseenter="active = row.key"
                    @click="choose(row.key)"
                  >
                    <span class="pop-ic"><Cable /></span>
                    <span class="rm-text">
                      <span class="rm-name rm-name--mono">localhost:{{ row.f.local }}</span>
                      <span class="rm-sub">{{ row.f.local === row.f.port ? t('run.samePort') : t('run.toPort', { port: row.f.port }) }}</span>
                    </span>
                    <span />
                    <span class="rm-end">
                      <span
                        class="rm-btn rm-btn--remove"
                        :title="`${t('run.unforward', { port: row.f.local })} (Delete)`"
                        :aria-label="t('run.unforward', { port: row.f.local })"
                        @click.stop="unforward(row.f)"
                      ><X /></span>
                    </span>
                  </div>

                  <div
                    v-else-if="row.type === 'all'"
                    :id="rowId(row.key)"
                    class="pop-row rm-row rm-all"
                    :class="{ 'is-active': row.key === active }"
                    role="menuitem"
                    :aria-expanded="showAll"
                    @mouseenter="active = row.key"
                    @click="choose(row.key)"
                  >
                    <span class="pop-ic"><ChevronDown v-if="showAll" /><ChevronRight v-else /></span>
                    <span class="pop-label">{{ t('run.all') }}</span>
                    <span class="rm-count">{{ row.count }}</span>
                  </div>

                  <div v-else-if="row.type === 'note'" class="pop-row rm-note is-disabled" role="menuitem" aria-disabled="true">
                    <span class="rm-text">
                      <span class="pop-label">{{ row.label }}</span>
                      <span v-if="row.hint" class="rm-sub">{{ row.hint }}</span>
                    </span>
                  </div>
                  <div v-else-if="row.type === 'empty'" class="rm-empty" role="presentation">{{ t('run.dialog.noMatch') }}</div>
                </template>
              </div>
            </div>
            <div class="pop-foot rm-foot" role="none">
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
                <span class="pop-ic"><component :is="row.icon" /></span>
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

<!-- The popup lives in <body>, outside this component's scoped subtree. Surface and rows come from `.pop*` (base.css). -->
<style>
.rm-pop {
  position: fixed;
  z-index: 80;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: max-content;
  min-width: min(360px, calc(100vw - 16px));
  max-width: min(560px, calc(100vw - 16px));
  --pop-origin: top right;
}
/* The rows scroll between the search and the foot, which stay put. */
.rm-menu { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.rm-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }

/* One line per row: [kind] [name  command] [folder] [end]. Every row has the same columns (widths from `columns`),
   so names, folders and buttons line up; the command gives way first, then the name. */
.rm-grid { display: flex; flex-direction: column; }
.pop-row.rm-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) min(calc(var(--rm-dir-ch, 0) * 0.6 * var(--text-2xs)), 220px) var(--rm-end-w, 24px);
  column-gap: 10px;
  align-items: center;
  width: auto;
  min-height: 30px;
  padding: 0 var(--space-1) 0 var(--space-2);
  cursor: default;
}
.rm-row:hover { background: var(--bg-active); color: var(--fg); }

.rm-text { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.rm-text--line { flex-direction: row; align-items: baseline; gap: var(--space-2); }
.rm-text--line .rm-name { flex: 0 1 auto; }
.rm-text--line .rm-cmd, .rm-text--line .rm-state { flex: 1 1 0; min-width: 0; }
.rm-name { color: var(--fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rm-row.is-checked .rm-name, .rm-row.is-active .rm-name { color: var(--fg); }
.rm-name--mono { font-family: var(--font-mono); font-size: var(--text-xs); font-weight: 400; }
.rm-cmd, .rm-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: var(--text-xs); color: var(--fg-faint); }
.rm-cmd { font-family: var(--font-mono); font-size: calc(11px * var(--text-scale)); }
.rm-state { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-xs); color: var(--ripe-running-fg); }
.rm-dot { display: inline-grid; place-items: center; }
.rm-hit { background: none; color: var(--accent-ink); font-weight: 600; }

/* The folder: quiet mono text in its own column, starting at the same place in every row (no chip: an edge
   that comes and goes with the row's highlight read as broken). A path too long for the window keeps its end. */
.rm-dir {
  justify-self: start;
  max-width: 100%;
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  color: var(--fg-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
}
.rm-row.is-active .rm-dir, .rm-row:hover .rm-dir { color: var(--fg-subtle); }

/* The end slot: run (green) on hover or keyboard focus; the chosen one's check, which turns into run; stop and
   run again while it runs. Hidden buttons keep their place, so nothing shifts. */
.rm-end { justify-self: end; display: flex; gap: 2px; }
.rm-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  color: var(--fg-faint);
  visibility: hidden;
}
.rm-btn > * { grid-area: 1 / 1; }
.rm-btn svg { width: 14px; height: 14px; stroke-width: 1.85; }
.rm-btn:hover { background: var(--bg-hover); }
.rm-row:hover .rm-btn, .is-keyed .rm-row.is-active .rm-btn { visibility: visible; }
.rm-btn--go, .rm-btn--again { color: var(--ripe-done); }
.rm-btn--go.is-chosen { visibility: visible; color: var(--accent-ink); }
.rm-btn--go.is-chosen .rm-play { display: none; }
.rm-row:hover .rm-btn--go.is-chosen, .is-keyed .rm-row.is-active .rm-btn--go.is-chosen { color: var(--ripe-done); }
.rm-row:hover .rm-btn--go.is-chosen .rm-check, .is-keyed .rm-row.is-active .rm-btn--go.is-chosen .rm-check { display: none; }
.rm-row:hover .rm-btn--go.is-chosen .rm-play, .is-keyed .rm-row.is-active .rm-btn--go.is-chosen .rm-play { display: block; }
.rm-check { stroke-width: 2; }
.rm-btn--stop { visibility: visible; color: var(--ripe-error-fg); }
.rm-btn--stop svg { width: 12px; height: 12px; fill: currentColor; }
.rm-btn--remove { color: var(--fg-subtle); }
.rm-btn--remove svg { width: 12px; height: 12px; stroke-width: 2; }
.rm-btn--remove:hover { color: var(--fg); }

.pop-row.rm-all { min-height: 30px; color: var(--fg-subtle); }
.rm-all .pop-label { grid-column: 2 / 3; }
.rm-count { grid-column: 3 / -1; justify-self: end; margin-right: 6px; font-size: var(--text-xs); color: var(--fg-faint); font-variant-numeric: tabular-nums; }
.rm-note { padding-top: 5px; padding-bottom: 5px; cursor: default; }
.rm-empty { padding: var(--space-2) var(--space-2) var(--space-3); color: var(--fg-faint); font-size: var(--text-sm); }
.rm-foot .pop-row:disabled { cursor: default; }

/* It comes in with the shared pop-in (base.css); it goes with a short fade. */
.rm-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.rm-leave-to { opacity: 0; }
</style>
