<script setup lang="ts">
import { Check, Search, X } from 'lucide-vue-next'
import { typeAhead } from '~/utils/menuTyping'
import type { MenuItem } from '~/types/ui'
import { useOverlay } from '~/composables/useOverlay'

/**
 * Dropdown menu. The popover is teleported to <body> and positioned with
 * fixed coordinates, so no ancestor (transforms, overflow, later siblings)
 * can clip it or paint over it. It is built on the shared floating-layer classes (`.pop*`, base.css).
 */
const props = withDefaults(defineProps<{
  items: MenuItem[]
  /** `over`: the list opens over its trigger, the chosen row lined up on the trigger's text (as native selects do). */
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'over'
  width?: number
  label?: string
  /** Cap on the list's height; longer lists scroll. Without it the menu may fill the space to the window edge. */
  maxHeight?: number
  /** Grow past `width` to fit the longest row, up to this many pixels (and the window). Without it the width is fixed. */
  maxWidth?: number
  /** At least as wide as what opens it: the list of a field (UiSelect). */
  fit?: boolean
  /** A search row at the top that narrows the rows (by label, aside and hint) as you type; a string is its placeholder. */
  search?: boolean | string
  /** Reserve the full search row height even when the options overflow. */
  fixedSearch?: boolean
  /** One line at the foot: what a choice means now. */
  note?: string
}>(), { placement: 'bottom-start', width: 240, search: false })

const emit = defineEmits<{
  closed: []
  /** A row was chosen. With the keys (`keys`) the focus is back where it was; with the pointer it is the parent's to place. */
  chosen: [keys: boolean]
}>()

const { t } = useI18n()
const uid = useId()
const open = ref(false)
watch(open, (v) => { if (!v) emit('closed') })
/* An open menu hides the browsers' native pages, which would cover it. */
useOverlay(() => open.value)
const root = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)
const field = ref<HTMLInputElement | null>(null)
const active = ref(-1)
/* Set once the keyboard moves the highlight: only then does the highlighted row show its remove button (the pointer shows it on hover). */
const keyed = ref(false)
const pos = ref<{ left: number; top?: number; bottom?: number; origin: string; maxHeight: number; minWidth?: number }>({ left: 0, top: 0, origin: 'top left', maxHeight: 400 })
/* A menu that searches keeps the width it opened with, so it does not jump as rows come and go. */
const lockedWidth = ref<number | null>(null)
/* One that opens upwards keeps its height too: its search field stays where it is while the rows get fewer. */
const lockedHeight = ref<number | null>(null)

/* ---------- search ---------- */
const query = ref('')
const needle = computed(() => (props.search ? query.value.trim().toLowerCase() : ''))
const placeholder = computed(() => (typeof props.search === 'string' ? props.search : t('shell.menu.search')))
function matches(it: MenuItem) {
  const q = needle.value
  if (!q || it.foot) return true
  return [it.label, it.aside, it.hint, it.find].some(s => s?.toLowerCase().includes(q))
}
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

/*
 * The rows as shown: the list's (with the dividers and group headings that fall before each, once a search has
 * left some out), then the foot's. A group runs from its heading to the next heading or divider.
 */
interface Row { it: MenuItem; i: number; sep: boolean; head?: string }
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  let sep = false
  let group: string | undefined
  let headed = false
  props.items.forEach((it, i) => {
    if (it.foot) return
    if (it.divider) { sep = true; group = undefined }
    if (it.group) { group = it.group; headed = false }
    if (!matches(it)) return
    out.push({ it, i, sep: sep && out.length > 0, head: group && !headed ? group : undefined })
    if (group) headed = true
    sep = false
  })
  return out
})
const footRows = computed(() => props.items.map((it, i) => ({ it, i })).filter(r => r.it.foot))
/** The rows the keyboard walks, in order. */
const order = computed(() => [...rows.value.map(r => r.i), ...footRows.value.map(r => r.i)])
const enabled = computed(() => order.value.filter(i => !props.items[i]?.disabled))

const hasIcons = computed(() => props.items.some(i => i.icon))
/* A one-of-a-set (or on/off) row shows its check on the left. Where such rows have icons too, every row gets a check column before the icon; otherwise the check takes the icon's slot. */
/** Rows keep an icon slot only when some row has an icon: a check sits at the row's end, so it needs no room on the left. */
const lead = computed(() => hasIcons.value)

/** A key label in caps: `Ctrl+Alt+N` → Ctrl, Alt, N; a Mac's `⌘⇧G` → ⌘, ⇧, G. */
function caps(k: string): string[] {
  if (k.length > 1 && k.includes('+')) return k.match(/[^+]+|\+$/g) ?? [k]
  return k.match(/[⌘⌥⇧⌃]|[^⌘⌥⇧⌃]+/g) ?? [k]
}
const rowId = (i: number) => `${uid}-r${i}`

/** Set while the menu is open as a context menu: the pointer position to open at. */
let point: { x: number; y: number } | null = null
/** What had the focus when it opened, which gets it back from the keys. */
let opener: HTMLElement | null = null

const GAP = 4
const MARGIN = 8

/** The control in the slot that opens the menu (one marked as opening a popup, else its first button). */
function trigger(): HTMLElement | null {
  const el = root.value
  if (!el) return null
  return el.querySelector<HTMLElement>('[aria-haspopup]') ?? el.querySelector<HTMLElement>('button, [role="button"]')
}
/* The trigger says it opens a menu, and stays marked while it is open from it (base.css). */
watch(open, (v) => {
  const el = trigger()
  if (!el) return
  if (!el.hasAttribute('aria-haspopup')) el.setAttribute('aria-haspopup', 'menu')
  el.setAttribute('aria-expanded', String(v && !point))
}, { flush: 'post' })
onMounted(() => {
  const el = trigger()
  if (el && !el.hasAttribute('aria-haspopup')) el.setAttribute('aria-haspopup', 'menu')
})

/** Where the trigger stands, and where it stood when the menu was put to it. */
const triggerAt = () => { const r = root.value?.getBoundingClientRect(); return r ? `${r.left} ${r.top}` : '' }
let openedAt = ''

/** The list's full height, as if nothing capped it. */
function naturalHeight(): number | null {
  const l = list.value
  const b = body.value
  if (!l || !b) return null
  return l.offsetHeight - b.clientHeight + b.scrollHeight
}

function place() {
  const el = root.value
  if (!el) return
  openedAt = triggerAt()
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (props.placement === 'over' && !point && list.value && placeOver(vw, vh)) return
  const r = point
    ? { left: point.x, right: point.x, top: point.y, bottom: point.y }
    : el.getBoundingClientRect()
  const wide = props.fit && !point ? r.right - r.left : 0
  // A menu that fits its rows is measured once it is in the page; before that it is placed at its minimum.
  const measured = lockedWidth.value ?? (props.maxWidth && list.value ? list.value.offsetWidth : props.width)
  const width = Math.min(Math.max(measured, wide), vw - MARGIN * 2)
  const minWidth = wide || undefined
  const wantTop = props.placement.startsWith('top')
  const alignEnd = props.placement.endsWith('end')
  const spaceBelow = vh - r.bottom - GAP - MARGIN
  const spaceAbove = r.top - GAP - MARGIN
  // Flip when the preferred side is cramped and the other side has more room.
  const cap = props.maxHeight ?? 420
  const estimated = Math.min(naturalHeight() ?? props.items.length * 28 + 16, cap)
  const top = wantTop && !point ? (spaceAbove >= estimated || spaceAbove >= spaceBelow) : !(spaceBelow >= estimated || spaceBelow >= spaceAbove)
  // A context menu grows down and to the right of the pointer, like every other one.
  const alignRight = alignEnd && !point
  let left = alignRight ? r.right - width : r.left
  left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN))
  const room = Math.max(120, top ? spaceAbove : spaceBelow)
  const maxHeight = props.maxHeight ? Math.min(props.maxHeight, room) : room
  // A context menu too tall for either side of the pointer slides along the window instead of scrolling.
  const tall = point ? Math.min(naturalHeight() ?? 0, cap) + 2 : 0
  if (tall && tall > room && tall <= vh - MARGIN * 2) {
    pos.value = { left, top: Math.max(MARGIN, Math.min(r.bottom, vh - MARGIN - tall)), origin: `top ${alignRight ? 'right' : 'left'}`, maxHeight: tall, minWidth }
    return
  }
  pos.value = top
    ? { left, bottom: vh - r.top + (point ? 0 : GAP), origin: `bottom ${alignRight ? 'right' : 'left'}`, maxHeight, minWidth }
    : { left, top: r.bottom + (point ? 0 : GAP), origin: `top ${alignRight ? 'right' : 'left'}`, maxHeight, minWidth }
}

/** Over the trigger: the chosen row (or the first) on the trigger's line, its label on the trigger's text; kept inside the window. */
function placeOver(vw: number, vh: number): boolean {
  const l = list.value
  const el = trigger() ?? root.value
  const row = l?.querySelector<HTMLElement>('.menu__item.is-checked') ?? l?.querySelector<HTMLElement>('.menu__item')
  const label = row?.querySelector<HTMLElement>('.pop-label')
  if (!l || !el || !row || !label) return false
  const r = el.getBoundingClientRect()
  const box = l.getBoundingClientRect()
  const rowBox = row.getBoundingClientRect()
  const rowTop = rowBox.top - box.top + (body.value?.scrollTop ?? 0)
  const labelLeft = label.getBoundingClientRect().left - box.left
  const textLeft = r.left + (parseFloat(getComputedStyle(el).paddingLeft) || 0)
  const maxHeight = Math.min(props.maxHeight ?? Infinity, vh - MARGIN * 2)
  const height = Math.min(naturalHeight() ?? box.height, maxHeight)
  const minWidth = Math.ceil(r.width + labelLeft)
  const width = Math.min(Math.max(box.width, minWidth), vw - MARGIN * 2)
  const top = Math.max(MARGIN, Math.min(r.top + r.height / 2 - (rowTop + rowBox.height / 2), vh - MARGIN - height))
  const left = Math.max(MARGIN, Math.min(textLeft - labelLeft, vw - MARGIN - width))
  pos.value = { left, top, origin: 'center', maxHeight, minWidth }
  return true
}

function toggle() {
  open.value ? close() : show()
}
/** Open as a context menu at viewport coordinates (e.g. a right-click). */
function showAt(x: number, y: number) {
  return show({ x, y })
}
/** Keyboard focus inside the menu: its search field, or the list itself. */
function focusMenu() {
  ;(field.value ?? list.value)?.focus({ preventScroll: true })
}
async function show(at: { x: number; y: number } | null = null) {
  point = at
  if (!open.value) opener = document.activeElement as HTMLElement | null
  pointer = null
  keyed.value = false
  query.value = ''
  lockedWidth.value = null
  lockedHeight.value = null
  pos.value = { ...pos.value, minWidth: undefined }
  place()
  open.value = true
  active.value = props.items.findIndex(i => i.checked && !i.disabled)
  if (active.value < 0) active.value = enabled.value[0] ?? -1
  await nextTick()
  if (props.search && props.maxWidth && list.value) lockedWidth.value = list.value.offsetWidth
  place()
  await nextTick()
  if (!open.value) return
  if (props.search && pos.value.bottom != null && list.value) lockedHeight.value = list.value.offsetHeight
  focusMenu()
  revealActive()
}
/**
 * The pointer marks a row once it moves there. One that rests where the menu comes up (or scrolls) means nothing by it:
 * Enter would do something other than what is chosen.
 */
let pointer: { x: number; y: number } | null = null
function onPoint(e: PointerEvent, i: number) {
  const moved = pointer ? pointer.x !== e.clientX || pointer.y !== e.clientY : !!(e.movementX || e.movementY)
  pointer = { x: e.clientX, y: e.clientY }
  if (moved && !props.items[i]?.disabled) active.value = i
}
/** Keep the highlighted row in view when the list scrolls (the checked one on open, then the keyboard's). */
function revealActive() {
  list.value?.querySelector<HTMLElement>('.menu__item.is-active')?.scrollIntoView({ block: 'nearest' })
}

/* Filter before show() restores the checked row. A deferred reset would
   highlight the first row again when reopening after a search. */
watch(query, () => {
  active.value = enabled.value[0] ?? -1
  nextTick(revealActive)
}, { flush: 'sync' })

function close(refocus = false) {
  if (!open.value) return
  open.value = false
  if (!refocus) return
  const back = opener?.isConnected && opener !== document.body ? opener : root.value?.querySelector<HTMLElement>('button, [tabindex]')
  back?.focus({ preventScroll: true })
}
function select(i: number, keys = false) {
  const it = props.items[i]
  if (!it || it.disabled) return
  if (it.keepOpen) {
    // The rows change under the menu: it is placed again for its new height, and keeps the keyboard.
    it.onSelect?.()
    nextTick(() => {
      if (!open.value) return
      place()
      focusMenu()
      revealActive()
    })
    return
  }
  close(keys)
  it.onSelect?.()
  emit('chosen', keys)
}
/** The row's other action (`action`): like choosing the row, it closes the menu. */
function runAction(i: number) {
  const a = props.items[i]?.action
  if (!a || a.disabled || props.items[i]?.disabled) return
  close()
  a.onSelect()
}
/** The row's own second action (UiMenu keeps the menu open so several can be run in a row). */
function runRemove(i: number) {
  const it = props.items[i]
  if (!it?.remove) return
  const at = order.value.indexOf(i)
  it.remove.onSelect()
  nextTick(() => {
    if (!open.value) return
    if (!enabled.value.includes(active.value)) active.value = enabled.value[Math.min(Math.max(at, 0), enabled.value.length - 1)] ?? -1
    focusMenu()
  })
}

/* Letters typed in a menu without a search go to the row that begins with them. */
const typed = typeAhead()
function onLetter(letter: string) {
  const rows = enabled.value
  const i = rows[typed.find(letter, Date.now(), rows.map(r => props.items[r]!.label), rows.indexOf(active.value))]
  if (i !== undefined) { active.value = i; keyed.value = true }
}

function onKey(e: KeyboardEvent) {
  const inField = !!field.value && e.target === field.value
  const current = props.items[active.value]
  // In the search field Delete removes the row only with the caret at the end (where it would delete nothing); Backspace edits.
  const caretAtEnd = inField && field.value!.selectionStart === query.value.length && field.value!.selectionEnd === query.value.length
  if (current?.remove && (inField ? e.key === 'Delete' && caretAtEnd : e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); runRemove(active.value); return }
  // The field keeps the keys that edit its text.
  if (inField && (e.key === ' ' || e.key === 'Home' || e.key === 'End' || e.key === 'Backspace' || e.key === 'Delete')) return
  const nav = enabled.value
  const at = nav.indexOf(active.value)
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) keyed.value = true
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = nav[(at + 1) % nav.length] ?? -1 }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = nav[(at - 1 + nav.length) % nav.length] ?? -1 }
  else if (e.key === 'Home') { e.preventDefault(); active.value = nav[0] ?? -1 }
  else if (e.key === 'End') { e.preventDefault(); active.value = nav[nav.length - 1] ?? -1 }
  else if (e.key === 'Enter' || (e.key === ' ' && !typed.typing(Date.now()))) {
    e.preventDefault()
    // Held down on the button, it opened the menu and would choose a row right away.
    if (e.repeat) return
    if (e.key === 'Enter' && e.shiftKey && current?.action) runAction(active.value)
    else select(active.value, true)
  }
  else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    // A search is cleared first; the next Escape closes.
    if (query.value) query.value = ''
    else close(true)
  }
  else if (e.key === 'Tab') { e.preventDefault(); close(true) }
  else if (!inField && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); onLetter(e.key) }
  if (open.value) nextTick(revealActive)
}

function onDocDown(e: Event) {
  if (!open.value) return
  const el = e.target as Node
  if (root.value?.contains(el) || list.value?.contains(el)) return
  close()
}
/** The keys go where the focus is: once that is somewhere else (a dialog that came by its shortcut), this is over. */
const onFocus = (e: FocusEvent) => onDocDown(e)
/**
 * Resizing moves the trigger: keep it simple and close. A scroll closes only when the trigger went with it: a chat scrolls
 * all the time while its agent writes. A context menu belongs to what was under the pointer, which any scroll may move.
 */
function onViewportChange(e: Event) {
  if (!open.value) return
  if (e.type === 'scroll' && (list.value?.contains(e.target as Node) || (!point && root.value?.isConnected && triggerAt() === openedAt))) return
  close()
}

onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  document.addEventListener('focusin', onFocus, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown, true)
  document.removeEventListener('focusin', onFocus, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

defineExpose({ show: () => show(), showAt, close, toggle, isOpen: open })
</script>

<template>
  <div ref="root" class="menu" :class="{ 'is-open': open }">
    <slot :open="open" :toggle="toggle" />
    <Teleport to="body">
      <Transition name="menu">
        <div
          v-if="open"
          ref="list"
          class="menu__pop pop"
          data-own-escape
          :class="{ 'is-fit': maxWidth, 'is-keyed': keyed, 'is-up': pos.bottom != null }"
          :style="{
            width: lockedWidth ? `${lockedWidth}px` : maxWidth ? 'max-content' : `${Math.min(width, 9999)}px`,
            minWidth: pos.minWidth ? `${pos.minWidth}px` : maxWidth ? `${Math.min(width, maxWidth)}px` : undefined,
            maxWidth: maxWidth ? `min(${Math.max(maxWidth, pos.minWidth ?? 0)}px, calc(100vw - 16px))` : undefined,
            left: `${pos.left}px`,
            top: pos.top != null ? `${pos.top}px` : undefined,
            bottom: pos.bottom != null ? `${pos.bottom}px` : undefined,
            minHeight: lockedHeight ? `${lockedHeight}px` : undefined,
            maxHeight: `${pos.maxHeight}px`,
            '--pop-origin': pos.origin,
          }"
          :role="search ? undefined : 'menu'"
          :aria-label="search ? undefined : label ?? t('shell.menu.label')"
          :aria-activedescendant="!search && active >= 0 ? rowId(active) : undefined"
          :aria-describedby="note ? `${uid}-note` : undefined"
          tabindex="-1"
          @keydown="onKey"
        >
          <label v-if="search" class="pop-search m-box" :class="{ 'menu__search--fixed': fixedSearch }">
            <Search aria-hidden="true" />
            <input
              ref="field"
              v-model="query"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              :aria-controls="`${uid}-list`"
              :aria-activedescendant="active >= 0 ? rowId(active) : undefined"
              :aria-label="placeholder"
              :placeholder="placeholder"
              autocomplete="off"
              spellcheck="false"
            >
          </label>
          <div :id="`${uid}-list`" class="menu__list" :role="search ? 'menu' : 'none'" :aria-label="search ? label ?? t('shell.menu.label') : undefined">
            <div ref="body" class="menu__body">
              <template v-for="row in rows" :key="row.i">
                <div v-if="row.sep" class="pop-sep" role="separator" />
                <div v-if="row.head" class="pop-head" role="presentation">{{ row.head }}</div>
                <button
                  :id="rowId(row.i)"
                  type="button"
                  class="pop-row menu__item"
                  :class="{ 'is-active': row.i === active, 'is-danger': row.it.danger, 'is-checked': row.it.checked, 'is-near': row.it.asideNear && row.it.aside }"
                  :role="row.it.check ? `menuitem${row.it.check}` : 'menuitem'"
                  :aria-checked="row.it.check ? !!row.it.checked : undefined"
                  :aria-expanded="row.it.keepOpen && row.it.expanded !== undefined ? row.it.expanded : undefined"
                  :disabled="row.it.disabled"
                  tabindex="-1"
                  @pointermove="onPoint($event, row.i)"
                  @click="select(row.i)"
                >
                  <!-- No check column on the left: a chosen row shows its check at the end (below). -->
                  <template v-if="lead">
                    <span v-if="row.it.icon" class="pop-ic"><component :is="row.it.icon" /></span>
                    <span v-else class="pop-ic" />
                  </template>
                  <span class="menu__text">
                    <span class="pop-label" :class="{ 'is-mono': row.it.labelMono }" :style="row.it.preview ? { fontFamily: row.it.preview.font } : undefined">
                      <template v-for="(p, k) in pieces(row.it.label)" :key="k"><mark v-if="p.hit" class="menu__hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template>
                    </span>
                    <span v-if="row.it.hint" class="menu__hint" :class="{ 'is-mono': row.it.hintMono }">
                      <component :is="row.it.hintIcon" v-if="row.it.hintIcon" class="menu__hint-icon" aria-hidden="true" />
                      <span class="menu__hint-text"><template v-for="(p, k) in pieces(row.it.hint)" :key="k"><mark v-if="p.hit" class="menu__hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span>
                    </span>
                  </span>
                  <component :is="row.it.asideIcon" v-if="row.it.asideIcon && row.it.aside" class="menu__aside-icon" aria-hidden="true" />
                  <span v-if="row.it.aside" class="pop-aside" :class="{ 'is-mono': row.it.asideMono }">
                    <template v-for="(p, k) in pieces(row.it.aside)" :key="k"><mark v-if="p.hit" class="menu__hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template>
                  </span>
                  <span v-if="row.it.preview?.sample" class="menu__sample" :style="{ fontFamily: row.it.preview.font }" aria-hidden="true">{{ row.it.preview.sample }}</span>
                  <span v-if="row.it.mark" class="menu__mark" aria-hidden="true"><component :is="row.it.mark" /></span>
                  <!-- The row's other action, shown while the row is hovered or focused; the keyboard runs it with Shift+Enter. -->
                  <span
                    v-if="row.it.action"
                    class="menu__act"
                    :class="{ 'is-disabled': row.it.action.disabled }"
                    :title="row.it.action.disabled ? `${row.it.action.label}: ${row.it.action.reason ?? t('shell.menu.notNow')}` : `${row.it.action.label} (Shift+Enter)`"
                    :aria-label="row.it.action.label"
                    :aria-disabled="row.it.action.disabled || undefined"
                    @click.stop="runAction(row.i)"
                  ><component :is="row.it.action.icon" /></span>
                  <!-- A row that can be removed keeps one slot at its end: the check (or the open dot), which gives
                       way to the remove button while the row is hovered or focused. Not a nested <button> (invalid
                       inside the row); the keyboard reaches it with Delete. -->
                  <span v-if="row.it.remove || row.it.open" class="menu__end" :class="{ 'has-remove': row.it.remove }">
                    <Check v-if="row.it.checked" class="menu__check" />
                    <span v-else-if="row.it.open" class="menu__dot" />
                    <span
                      v-if="row.it.remove"
                      class="menu__remove"
                      :title="`${row.it.remove.label} (Delete)`"
                      :aria-label="row.it.remove.label"
                      @click.stop="runRemove(row.i)"
                    ><X /></span>
                  </span>
                  <template v-else>
                    <Check v-if="row.it.checked" class="menu__check" />
                    <span v-else-if="row.it.kbd" class="pop-keys" :aria-label="row.it.kbd">{{ caps(row.it.kbd).join(' ') }}</span>
                  </template>
                </button>
              </template>
              <div v-if="needle && !rows.length" class="menu__empty" role="presentation">{{ t('shell.menu.noMatches') }}</div>
            </div>
            <div v-if="footRows.length" class="pop-foot" role="none">
              <button
                v-for="row in footRows"
                :id="rowId(row.i)"
                :key="row.i"
                type="button"
                class="pop-row menu__item"
                :class="{ 'is-active': row.i === active, 'is-danger': row.it.danger }"
                role="menuitem"
                :disabled="row.it.disabled"
                tabindex="-1"
                @pointermove="onPoint($event, row.i)"
                @click="select(row.i)"
              >
                <span class="pop-ic"><component :is="row.it.icon" v-if="row.it.icon" /></span>
                <span class="pop-label">{{ row.it.label }}</span>
                <span v-if="row.it.aside" class="pop-aside" :class="{ 'is-mono': row.it.asideMono }">{{ row.it.aside }}</span>
                <span v-if="row.it.kbd" class="pop-keys" :aria-label="row.it.kbd">{{ caps(row.it.kbd).join(' ') }}</span>
              </button>
            </div>
          </div>
          <p v-if="note" :id="`${uid}-note`" class="pop-note">{{ note }}</p>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.menu { position: relative; display: inline-flex; min-width: 0; }
</style>

<!-- The popover lives in <body>, outside this component's scoped subtree. Surface and rows come from `.pop*` (base.css). -->
<style>
.menu__pop {
  position: fixed;
  z-index: 80;
  max-width: calc(100vw - 16px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
/* The rows scroll between the search and the foot, which stay put. */
.menu__search--fixed { flex: none; }
.menu__list { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.menu__body { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.menu__item:disabled { cursor: default; }
.menu__text { flex: 1; min-width: 0; display: grid; }
.menu__text .pop-label { flex: none; }
.menu__item:has(.menu__hint) { min-height: var(--h-two); padding-top: 6px; padding-bottom: 6px; align-items: flex-start; }
/* An icon and the check are level with the name, not with both lines. */
.menu__item:has(.menu__hint) > :is(.pop-ic, .menu__check) { margin-top: calc((var(--lh-sm) - 16px) / 2); }
/* A hint wraps rather than ending in an ellipsis: it is there to be read. */
.menu__hint { display: flex; align-items: flex-start; gap: 4px; min-width: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: normal; }
.menu__hint-text { min-width: 0; overflow-wrap: anywhere; }
.menu__hint-icon { width: 11px; height: 11px; flex: none; stroke-width: 2; color: var(--fg-subtle); }
.menu__aside-icon { width: 12px; height: 12px; flex: none; stroke-width: 1.75; color: var(--fg-subtle); margin-right: -4px; }
.pop-label.is-mono { font-family: var(--font-mono); font-size: var(--text-code); }
.pop-aside.is-mono, .menu__hint.is-mono .menu__hint-text { font-family: var(--font-mono); font-size: var(--text-xs); }
/* A menu that fits its rows gives the label its full length; the aside gives way first when the cap is reached. */
.is-fit .menu__text { flex: 1 1 auto; }
.is-fit .pop-aside { max-width: none; flex-shrink: 1000; min-width: 64px; }
/* An aside that belongs to the name (a project's branch) follows it closely; the row's end items keep the right edge.
   The name keeps its length first, the aside takes what is left and shortens with an ellipsis. */
.menu__item.is-near .menu__text { flex: 0 1 auto; }
.menu__item.is-near .pop-aside { flex: 1 1 0; max-width: none; min-width: 0; margin-left: -3px; text-align: left; }
.menu__item.is-near .menu__aside-icon { margin-left: -3px; }
/* Its icon already sits close to the name: the text keeps the icon's gap rather than pulling in too. */
.menu__item.is-near .menu__aside-icon + .pop-aside { margin-left: 0; }
.menu__hit { background: none; color: var(--accent-ink); }
.menu__sample { flex: none; margin-left: auto; font-size: var(--text-xs); color: var(--fg-subtle); }
.menu__mark { flex: none; display: grid; place-items: center; min-width: 16px; color: var(--fg-subtle); }
.menu__mark svg:not(.ripe svg) { width: 12px; height: 12px; stroke-width: 1.75; }
.menu__empty { padding: 4px 8px; color: var(--fg-subtle); font-size: var(--text-sm); }
.menu__end { flex: none; display: grid; place-items: center; width: 20px; height: 20px; margin-right: -2px; }
.menu__end > * { grid-area: 1 / 1; }
.menu__remove {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  visibility: hidden;
}
.menu__remove svg { width: 14px; height: 14px; stroke-width: 1.75; }
.menu__item:hover .menu__remove, .is-keyed .menu__item.is-active .menu__remove { visibility: visible; }
.menu__item:hover .menu__end.has-remove > :not(.menu__remove), .is-keyed .menu__item.is-active .menu__end.has-remove > :not(.menu__remove) { visibility: hidden; }
.menu__remove:hover { background: var(--bg-hover); color: var(--fg); }
/* The open dot: the thing is open (or running), the same slot as the check. */
.menu__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ripe-done); }
/* The row's other action keeps its place while hidden, so the row does not shift when it shows. */
.menu__act {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin: -1px 0;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  visibility: hidden;
}
.menu__act svg { width: 14px; height: 14px; stroke-width: 1.75; }
.menu__item:hover .menu__act, .is-keyed .menu__item.is-active .menu__act { visibility: visible; }
.menu__act:hover:not(.is-disabled) { background: var(--bg-hover); color: var(--fg); }
.menu__act.is-disabled { color: var(--fg-subtle); opacity: 0.6; }
.menu__item:disabled .menu__act { visibility: hidden; }
.menu__check { width: 16px; height: 16px; stroke-width: 1.75; color: var(--accent-ink); flex: none; }

/* It comes in with the shared pop-in (base.css), from the side it opens on; it goes with a short fade. */
.menu-leave-active { transition: opacity var(--dur-fast) var(--ease-out); }
.menu-leave-to { opacity: 0; }
</style>
