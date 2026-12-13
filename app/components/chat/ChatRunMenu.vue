<script lang="ts">
import { FilePen, Map as MapIcon, ShieldCheck, Zap } from 'lucide-vue-next'
import type { PermissionMode } from '~/types/chat'

/** The permission modes the composer offers; their names are `general.modes`. The composer's picker shows the icon too. */
export const PERMISSION_MODES = {
  plan: { icon: MapIcon },
  ask: { icon: ShieldCheck },
  edits: { icon: FilePen },
  auto: { icon: Zap },
} as const satisfies Record<PermissionMode, unknown>

/** The three menus over the composer's pickers. */
export type RunMenuKind = 'model' | 'effort' | 'mode'
</script>

<script setup lang="ts">
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronRight, Search, Settings2 } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { useOverlay } from '~/composables/useOverlay'
import { isEnvPath } from '~/utils/envPath'
import { AGENTS, cliOf, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import { useProviders } from '~/stores/providers'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import ChatEffort from '~/components/chat/ChatEffort.vue'

/**
 * The composer's run settings as three small menus, one per picker:
 * - the model: the agents and providers, each opening its models in a flyout beside it; a search
 *   turns the list into the matching models of every agent;
 * - the reasoning effort: a slider (ChatEffort);
 * - the permission mode: four rows, each with its description.
 * Lines that explain the highlighted row keep a fixed height, and upward menus are anchored by their
 * bottom edge, so moving over the rows never moves the menu. Teleported to <body> with fixed
 * coordinates, like UiMenu.
 */
const props = defineProps<{
  agent: AgentId
  model: string
  mode: PermissionMode
  /** null: the CLI's default */
  effort: string | null
  /** Levels the chat's model accepts; empty: there is no effort to pick. */
  efforts: string[]
  /** The level the CLI picks by default, when it says. */
  fallbackEffort?: string
  busy?: boolean
  /** The chat already has messages: another agent would start without them. */
  started?: boolean
}>()

const emit = defineEmits<{
  /** A model, possibly of another agent. */
  pick: [agent: AgentId, model: string]
  'update:effort': [effort: string | null]
  'update:mode': [mode: PermissionMode]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const models = useModels()
const providers = useProviders()
onMounted(() => void providers.load())

const uid = useId()
const where = computed(() => ws.activeProjectPath)
/** The CLIs, and the providers that are set up (only for a project on this computer); the chat's own stays listed. */
const agentIds = computed(() => providers.offered(where.value, props.agent))
/** A remote project runs the CLI in its instance: whether it is installed here does not matter. A provider runs Claude Code. */
function missing(id: AgentId) {
  const info = ws.agents.find(a => a.id === cliOf(id))
  return !!info && !info.installed && !isEnvPath(where.value)
}

/* ---------- what the menus list ---------- */

interface Item {
  key: string
  kind: 'row' | 'sep' | 'empty'
  label?: string
  aside?: string
  icon?: Component
  /** An agent's row (opens its models), or the agent a model belongs to. */
  agent?: AgentId
  /** The row opens a flyout. */
  sub?: boolean
  tag?: string
  tagTitle?: string
  checked?: boolean
  disabled?: boolean
  detail?: { title?: string; text?: string }
  onSelect?: () => void
}

const kind = ref<RunMenuKind>('model')
const query = ref('')

/** What picking a model of `id` would mean for this chat, when that needs saying. */
function switchNote(id: AgentId) {
  if (id === props.agent) return undefined
  const other = AGENTS[id].name
  if (props.busy) return t('chat.run.stopToSwitch', { agent: AGENTS[props.agent].name, other })
  if (props.started) return t('chat.run.newConversation', { other })
  return undefined
}
/** Another agent's models can't be picked while this chat's agent runs. */
const locked = (id: AgentId) => id !== props.agent && !!props.busy

function modelRow(id: AgentId, m: AgentModel, withAgent: boolean): Item {
  const note = switchNote(id)
  return {
    key: `m:${id}:${m.id}`,
    kind: 'row',
    agent: id,
    label: m.label,
    // In a search the agent is named; in a flyout "Default" says whose choice it is.
    aside: withAgent ? AGENTS[id].name : m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[id].name }) : undefined,
    checked: id === props.agent && props.model === m.id,
    disabled: locked(id),
    // A flyout states the switch once above its models; a search result says it itself.
    detail: { title: m.label, text: withAgent && note ? note : m.hint },
    onSelect: () => { emit('pick', id, m.id); close(true) },
  }
}

const settingsRow = computed<Item>(() => ({
  key: 'settings',
  kind: 'row',
  icon: Settings2,
  label: t('chat.run.settings'),
  detail: { text: t('chat.run.settingsHint') },
  onSelect: () => { close(); ws.openSettings('agents') },
}))

/** The model menu: an agent per row, or while searching the matching models of them all. */
const levelOne = computed<Item[]>(() => {
  const q = query.value.trim().toLowerCase()
  const out: Item[] = []
  if (q) {
    for (const id of agentIds.value) {
      const groupHit = AGENTS[id].name.toLowerCase().includes(q)
      for (const m of models.list(id, where.value)) {
        if (groupHit || m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) out.push(modelRow(id, m, true))
      }
    }
    if (!out.length) out.push({ key: 'empty', kind: 'empty', label: t('chat.run.noMatch') })
  } else {
    for (const id of agentIds.value) {
      const name = AGENTS[id].name
      out.push({
        key: `a:${id}`,
        kind: 'row',
        agent: id,
        sub: true,
        label: name,
        tag: isProvider(id) ? AGENTS.claude.name : undefined,
        tagTitle: isProvider(id) ? t('chat.run.via', { agent: AGENTS.claude.name }) : undefined,
        aside: id === props.agent ? models.label(id, props.model, where.value) : missing(id) ? t('chat.run.notInstalled') : undefined,
        // Each of these lines names the agent itself.
        detail: {
          title: missing(id) ? t('chat.run.notInstalled') : undefined,
          text: id === props.agent ? t('chat.run.own', { agent: name }) : switchNote(id) ?? t('chat.run.switchTo', { other: name }),
        },
        onSelect: () => void openFly(id, true),
      })
    }
  }
  out.push({ key: 's:end', kind: 'sep' }, settingsRow.value)
  return out
})

const modeItems = computed<Item[]>(() => (Object.keys(PERMISSION_MODES) as PermissionMode[]).map(k => ({
  key: `p:${k}`,
  kind: 'row',
  label: t(`general.modes.${k}.label`),
  aside: t(`chat.run.modes.${k}`),
  icon: PERMISSION_MODES[k].icon,
  checked: props.mode === k,
  // The mode is read when a run starts (agents/index.ts), so a change takes effect with the next message.
  onSelect: () => { if (k !== props.mode) emit('update:mode', k); close(true) },
})))

const items = computed(() => (kind.value === 'model' ? levelOne.value : kind.value === 'mode' ? modeItems.value : []))
const nav = computed(() => items.value.filter(i => i.kind === 'row'))
const active = ref<string | null>(null)
const activeItem = computed(() => nav.value.find(i => i.key === active.value) ?? null)
const itemId = (key: string) => `${uid}-${key.replace(/[^\w-]/g, '_')}`
const activeId = computed(() => (activeItem.value ? itemId(activeItem.value.key) : undefined))
const menuLabel = computed(() => (kind.value === 'model' ? t('chat.run.model') : kind.value === 'effort' ? t('chat.effort.reasoning') : t('chat.run.permissions')))

/* ---------- the model flyout ---------- */

/** The agent whose models are out beside the menu, and whether they have the keyboard. */
const sub = ref<AgentId | null>(null)
const inFly = ref(false)
const flyActive = ref<string | null>(null)

const flyItems = computed<Item[]>(() => {
  const id = sub.value
  if (!id) return []
  let list = models.list(id, where.value)
  // Claude Code lists its aliases first, then pinned versions: set those apart.
  let firstPinned = id === 'claude' ? list.findIndex(m => m.id.startsWith('claude-')) : -1
  // OpenCode: the Go subscription's models come right after the default, the rest of the providers' below.
  if (id === 'opencode') {
    const go = list.filter(m => m.id.startsWith('opencode-go/'))
    const rest = list.filter(m => m.id !== 'default' && !m.id.startsWith('opencode-go/'))
    list = [...list.filter(m => m.id === 'default'), ...go, ...rest]
    firstPinned = go.length && rest.length ? list.length - rest.length : -1
  }
  const out: Item[] = []
  list.forEach((m, i) => {
    if (i > 0 && i === firstPinned) out.push({ key: 's:pinned', kind: 'sep' })
    out.push(modelRow(id, m, false))
  })
  return out
})
const flyNav = computed(() => flyItems.value.filter(i => i.kind === 'row'))
/** The line under the flyout: the highlighted model, else the chosen one, else the first. */
const flyShown = computed(() => flyNav.value.find(i => i.key === flyActive.value) ?? flyNav.value.find(i => i.checked) ?? flyNav.value[0] ?? null)
const flyNote = computed(() => (sub.value ? switchNote(sub.value) : undefined))
const flyActiveId = computed(() => (flyActive.value ? itemId(flyActive.value) : undefined))

/* ---------- open / close ---------- */

const open = ref(false)
useOverlay(() => open.value)
const root = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const fly = ref<HTMLElement | null>(null)
const search = ref<HTMLInputElement | null>(null)
const effortPanel = ref<InstanceType<typeof ChatEffort> | null>(null)

/** Effort and permissions have set widths; the model menus fit their content, so nothing in them is cut off. */
const WIDTHS: Record<RunMenuKind, number> = { model: 280, effort: 320, mode: 320 }
/** The effort menu widens for a model with many levels, up to this; ChatEffort measures what it needs. */
const EFFORT_MAX = 560
const effortWidth = ref(WIDTHS.effort)
const popWidth = computed(() => kind.value === 'effort'
  ? Math.max(WIDTHS.effort, Math.min(EFFORT_MAX, effortWidth.value || WIDTHS.effort))
  : WIDTHS[kind.value])
const FLY_CAP = 440
const GAP = 6
const MARGIN = 8
const pos = ref<{ left: number; top?: number; bottom?: number; up: boolean; maxHeight: number }>({ left: 0, bottom: 0, up: true, maxHeight: 480 })
const flyPos = ref<{ left: number; top: number; maxHeight: number }>({ left: 0, top: 0, maxHeight: FLY_CAP })

const opener = () => root.value?.querySelector<HTMLElement>(`[data-picker="${kind.value}"]`) ?? root.value

/**
 * Above its picker (the composer sits low), below only where there is clearly more room. Decided once
 * per opening and held by the edge next to the picker, so a change of size grows away from it.
 */
function place() {
  const r = opener()?.getBoundingClientRect()
  if (!r) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = pop.value?.offsetWidth || WIDTHS[kind.value]
  const height = pop.value?.offsetHeight ?? 320
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  const left = Math.max(MARGIN, Math.min(r.left, vw - width - MARGIN))
  const up = above >= Math.min(height, 360) || above >= below
  pos.value = up
    ? { left, bottom: vh - r.top + GAP, up, maxHeight: Math.min(560, above) }
    : { left, top: r.bottom + GAP, up, maxHeight: Math.min(560, below) }
}

/** ChatEffort measured its names: size the menu to them and place it again where it now fits. */
async function onEffortMeasured(width: number) {
  effortWidth.value = width
  if (!open.value || kind.value !== 'effort') return
  await nextTick()
  place()
}

/**
 * Beside the menu, on the side with room, its first model level with the agent's row like a native
 * submenu. Where the window is too short below, it slides up only as far as it must. Its height does
 * not change while it is out (its explaining line is fixed), so it stays where it was put.
 */
function placeFly() {
  const row = sub.value ? document.getElementById(itemId(`a:${sub.value}`)) : null
  const box = pop.value?.getBoundingClientRect()
  const el = fly.value
  if (!row || !box || !el) return
  const rr = row.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = el.offsetWidth
  let left = box.right + 4
  if (left + width > vw - MARGIN) left = box.left - width - 4
  left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN))
  const maxHeight = Math.min(FLY_CAP, vh - 2 * MARGIN)
  const need = Math.min(el.offsetHeight, maxHeight)
  // The flyout's padding: its first row lines up with the agent's.
  const top = Math.max(MARGIN, Math.min(rr.top - 4, vh - MARGIN - need))
  flyPos.value = { left, top, maxHeight }
}

/** A list that scrolls keeps its scrollbar clear of the rows' text. */
const listScrolls = ref(false)
const flyScrolls = ref(false)
const flyList = ref<HTMLElement | null>(null)
const scrolls = (el: HTMLElement | null) => !!el && el.scrollHeight > el.clientHeight + 1
function checkScroll() {
  listScrolls.value = scrolls(list.value)
  flyScrolls.value = scrolls(flyList.value)
}

function scrollActive() {
  if (activeId.value) document.getElementById(activeId.value)?.scrollIntoView({ block: 'nearest' })
  if (flyActiveId.value) document.getElementById(flyActiveId.value)?.scrollIntoView({ block: 'nearest' })
}

async function show(at: RunMenuKind) {
  clearTimeout(hoverTimer)
  kind.value = at
  if (at === 'effort') effortWidth.value = WIDTHS.effort
  query.value = ''
  sub.value = null
  inFly.value = false
  // Start on the current choice: the chat's own agent, the chosen mode.
  active.value = at === 'model' ? `a:${props.agent}` : nav.value.find(i => i.checked)?.key ?? nav.value[0]?.key ?? null
  place()
  open.value = true
  await nextTick()
  place()
  checkScroll()
  if (at === 'model') search.value?.focus({ preventScroll: true })
  else if (at === 'effort') effortPanel.value?.focus()
  else pop.value?.focus({ preventScroll: true })
  scrollActive()
}
function close(refocus = false) {
  if (!open.value) return
  clearTimeout(hoverTimer)
  const from = opener()
  open.value = false
  sub.value = null
  inFly.value = false
  if (refocus) from?.focus()
}
/** The same picker again closes its menu; another picker opens its own. */
const toggle = (at: RunMenuKind) => (open.value && at === kind.value ? close() : show(at))

async function openFly(id: AgentId, focus = false) {
  clearTimeout(hoverTimer)
  active.value = `a:${id}`
  if (sub.value !== id) {
    sub.value = id
    flyActive.value = null
    void models.refresh(id, where.value)
  }
  inFly.value = focus
  if (focus) flyActive.value = (flyNav.value.find(i => i.checked && !i.disabled) ?? flyNav.value.find(i => !i.disabled) ?? flyNav.value[0])?.key ?? null
  await nextTick()
  placeFly()
  checkScroll()
  await nextTick()
  placeFly()
  if (focus) fly.value?.focus({ preventScroll: true })
  const shown = flyShown.value
  if (shown) document.getElementById(itemId(shown.key))?.scrollIntoView({ block: 'nearest' })
}
function closeFly(refocus = true) {
  clearTimeout(hoverTimer)
  sub.value = null
  inFly.value = false
  if (refocus) search.value?.focus({ preventScroll: true })
}

// Typing a search puts the flyout away and highlights the first model found.
watch(query, () => {
  closeFly(false)
  active.value = nav.value[0]?.key ?? null
  nextTick(() => { checkScroll(); scrollActive() })
})
// The model list may arrive while its flyout is out: keep it lined up with its row.
watch(() => flyItems.value.length, () => { if (sub.value) nextTick(() => { checkScroll(); placeFly() }) })

/* A flyout follows the pointer after a short pause, so a diagonal move towards it does not swap or close it. */
let hoverTimer: ReturnType<typeof setTimeout> | undefined
function onRowEnter(it: Item) {
  active.value = it.key
  if (kind.value !== 'model') return
  clearTimeout(hoverTimer)
  if (it.sub && it.agent) {
    if (sub.value === it.agent) return
    const id = it.agent
    if (sub.value === null) void openFly(id)
    else hoverTimer = setTimeout(() => void openFly(id), 160)
  } else if (sub.value) {
    hoverTimer = setTimeout(() => closeFly(false), 160)
  }
}
/** The pointer reached the flyout: keep it, whatever row it crossed on the way. */
function holdFly() {
  clearTimeout(hoverTimer)
  if (sub.value) active.value = `a:${sub.value}`
}

/* ---------- keyboard ---------- */

function step(keys: Item[], current: string | null, delta: number) {
  if (!keys.length) return current
  const i = keys.findIndex(x => x.key === current)
  return keys[i < 0 ? (delta > 0 ? 0 : keys.length - 1) : (i + delta + keys.length) % keys.length]!.key
}
const choose = (it: Item | null | undefined) => { if (it && !it.disabled) it.onSelect?.() }

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') {
    // Escape here closes the menu (a search is cleared first); it must not reach the pane, which would stop the agent.
    e.preventDefault()
    e.stopPropagation()
    if (kind.value === 'model' && query.value) query.value = ''
    else close(true)
    return
  }
  if (kind.value === 'effort') {
    // The slider takes the arrows; Enter on it is done, Tab goes between it and Default.
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault()
      close(true)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const parts = [...(pop.value?.querySelectorAll<HTMLElement>('input, .ef__default') ?? [])]
      const at = parts.indexOf(document.activeElement as HTMLElement)
      parts[(at + (e.shiftKey ? -1 : 1) + parts.length) % parts.length]?.focus()
    }
    return
  }
  // In the search field Home/End and the side arrows move the caret while there is text.
  const typing = kind.value === 'model' && !!query.value
  const it = activeItem.value
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    active.value = step(nav.value, active.value, e.key === 'ArrowDown' ? 1 : -1)
    if (sub.value && active.value !== `a:${sub.value}`) closeFly(false)
  } else if ((e.key === 'Home' || e.key === 'End') && !typing) {
    e.preventDefault()
    const n = nav.value
    active.value = (e.key === 'Home' ? n[0] : n[n.length - 1])?.key ?? null
    if (sub.value) closeFly(false)
  } else if (e.key === 'ArrowRight' && !typing && it?.sub) {
    e.preventDefault()
    choose(it)
  } else if (e.key === 'Enter' || (e.key === ' ' && kind.value !== 'model')) {
    e.preventDefault()
    choose(it)
  } else if (e.key === 'Tab') {
    e.preventDefault()
    close(true)
    return
  } else return
  nextTick(scrollActive)
}

function onFlyKey(e: KeyboardEvent) {
  const n = flyNav.value
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    flyActive.value = step(n, flyActive.value, e.key === 'ArrowDown' ? 1 : -1)
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault()
    flyActive.value = (e.key === 'Home' ? n[0] : n[n.length - 1])?.key ?? null
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    choose(n.find(i => i.key === flyActive.value))
    return
  } else if (e.key === 'ArrowLeft' || e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeFly()
    return
  } else if (e.key === 'Tab') {
    e.preventDefault()
    close(true)
    return
  } else return
  nextTick(scrollActive)
}

/* ---------- outside the menu ---------- */

function inside(el: Node) {
  return !!(root.value?.contains(el) || pop.value?.contains(el) || fly.value?.contains(el))
}
function onDocDown(e: MouseEvent) {
  if (open.value && !inside(e.target as Node)) close()
}
/** Scrolling or resizing moves the picker: keep it simple and close. */
function onViewportChange(e: Event) {
  if (!open.value || (e.type === 'scroll' && inside(e.target as Node))) return
  close()
}
onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  clearTimeout(hoverTimer)
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

defineExpose({ toggle, close })
</script>

<template>
  <div ref="root" class="run-anchor">
    <slot :open="open" :at="open ? kind : null" :toggle="toggle" />
    <Teleport to="body">
      <div
        v-if="open"
        ref="pop"
        :key="kind"
        class="pop rm"
        :class="[`rm--${kind}`, { 'is-up': pos.up }]"
        :tabindex="kind === 'mode' ? -1 : undefined"
        :role="kind === 'mode' ? undefined : 'dialog'"
        :aria-label="kind === 'mode' ? undefined : menuLabel"
        :aria-activedescendant="kind === 'mode' ? activeId : undefined"
        :style="{
          width: kind === 'model' ? undefined : `${popWidth}px`,
          left: `${pos.left}px`,
          top: pos.top != null ? `${pos.top}px` : undefined,
          bottom: pos.bottom != null ? `${pos.bottom}px` : undefined,
          maxHeight: `${pos.maxHeight}px`,
        }"
        @keydown="onKey"
      >
        <!-- Effort: the slider, with its own heading and explaining line. -->
        <ChatEffort
          v-if="kind === 'effort'"
          ref="effortPanel"
          :efforts="efforts"
          :model-value="effort"
          :fallback="fallbackEffort"
          :agent-name="AGENTS[agent].name"
          @update:model-value="e => emit('update:effort', e)"
          @measured="onEffortMeasured"
        />

        <template v-else>
          <label v-if="kind === 'model'" class="pop-search">
            <Search aria-hidden="true" />
            <input
              ref="search"
              v-model="query"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded="true"
              :aria-controls="`${uid}-list`"
              :aria-activedescendant="activeId"
              :placeholder="t('chat.run.search')"
              :aria-label="t('chat.run.search')"
              spellcheck="false"
              autocomplete="off"
            >
            <span class="kbd-chip" aria-hidden="true">Esc</span>
          </label>
          <div v-else class="pop-head" role="presentation">{{ t('chat.run.permissions') }}</div>

          <div :id="`${uid}-list`" ref="list" class="rm__list" :class="{ 'is-scrolling': listScrolls }" role="menu" :aria-label="menuLabel">
            <template v-for="it in items" :key="it.key">
              <div v-if="it.kind === 'sep'" class="pop-sep" role="separator" />
              <div v-else-if="it.kind === 'empty'" class="rm__empty" role="presentation">{{ it.label }}</div>
              <!-- A permission mode: its name, and under it what it does. -->
              <button
                v-else-if="kind === 'mode'"
                :id="itemId(it.key)"
                type="button"
                tabindex="-1"
                class="pop-row rm__mode"
                :class="{ 'is-active': it.key === active, 'is-checked': it.checked, 'is-warn': it.key === 'p:auto' }"
                role="menuitemradio"
                :aria-checked="!!it.checked"
                @mousedown.prevent
                @pointermove="active = it.key"
                @click="choose(it)"
              >
                <span class="pop-ic"><component :is="it.icon" aria-hidden="true" /></span>
                <span class="rm__mode-text">
                  <span class="pop-label">{{ it.label }}</span>
                  <span class="rm__desc">{{ it.aside }}</span>
                </span>
                <span v-if="it.checked" class="pop-check"><Check aria-hidden="true" /></span>
              </button>
              <button
                v-else
                :id="itemId(it.key)"
                type="button"
                tabindex="-1"
                class="pop-row"
                :class="{ 'is-active': it.key === active, 'is-checked': it.checked, 'is-disabled': it.disabled }"
                :role="it.sub || it.key === 'settings' ? 'menuitem' : 'menuitemradio'"
                :aria-checked="it.sub || it.key === 'settings' ? undefined : !!it.checked"
                :aria-disabled="it.disabled || undefined"
                :aria-haspopup="it.sub ? 'menu' : undefined"
                :aria-expanded="it.sub ? sub === it.agent : undefined"
                @mousedown.prevent
                @mouseenter="onRowEnter(it)"
                @pointermove="active = it.key"
                @click="it.sub && it.agent ? openFly(it.agent) : choose(it)"
              >
                <span v-if="it.sub" class="pop-ic"><AgentIcon :agent="it.agent!" class="rm__agent" /></span>
                <span v-else-if="it.icon" class="pop-ic"><component :is="it.icon" aria-hidden="true" /></span>
                <span class="pop-label rm__label">{{ it.label }}<span v-if="it.tag" class="rm__tag" :title="it.tagTitle">{{ it.tag }}</span></span>
                <span v-if="it.aside" class="pop-aside">{{ it.aside }}</span>
                <span v-if="it.checked" class="pop-check"><Check aria-hidden="true" /></span>
                <ChevronRight v-if="it.sub" class="rm__chev" aria-hidden="true" />
              </button>
            </template>
          </div>

          <div class="pop-detail rm__detail">
            <template v-if="kind === 'model'">
              <p class="rm__explain">
                <template v-if="activeItem?.detail">
                  <b v-if="activeItem.detail.title">{{ activeItem.detail.title }}</b><template v-if="activeItem.detail.text">{{ activeItem.detail.title ? ' · ' : '' }}{{ activeItem.detail.text }}</template>
                </template>
              </p>
              <div class="rm__keys" aria-hidden="true">
                <span><span class="kbd-chip"><ArrowUp /></span><span class="kbd-chip"><ArrowDown /></span>{{ t('chat.run.keys.move') }}</span>
                <span><span class="kbd-chip"><ArrowRight /></span>{{ t('chat.run.keys.open') }}</span>
                <span><span class="kbd-chip">Enter</span>{{ t('chat.run.keys.use') }}</span>
              </div>
            </template>
            <template v-else>{{ t('chat.run.nextMessage') }}</template>
          </div>
        </template>
      </div>

      <!-- An agent's models, beside its row. -->
      <div
        v-if="open && kind === 'model' && sub"
        ref="fly"
        :key="sub"
        class="pop rm rm__fly"
        role="menu"
        :aria-label="t('chat.run.models', { agent: AGENTS[sub].name })"
        :aria-activedescendant="inFly ? flyActiveId : undefined"
        tabindex="-1"
        :style="{ left: `${flyPos.left}px`, top: `${flyPos.top}px`, maxHeight: `${flyPos.maxHeight}px` }"
        @mouseenter="holdFly"
        @keydown="onFlyKey"
      >
        <p v-if="flyNote" class="rm__fly-note">{{ flyNote }}</p>
        <div ref="flyList" class="rm__list" :class="{ 'is-scrolling': flyScrolls }">
          <template v-for="it in flyItems" :key="it.key">
            <div v-if="it.kind === 'sep'" class="pop-sep" role="separator" />
            <button
              v-else
              :id="itemId(it.key)"
              type="button"
              tabindex="-1"
              class="pop-row"
              :class="{ 'is-active': it.key === flyActive, 'is-checked': it.checked, 'is-disabled': it.disabled }"
              role="menuitemradio"
              :aria-checked="!!it.checked"
              :aria-disabled="it.disabled || undefined"
              @mousedown.prevent
              @pointermove="flyActive = it.key"
              @click="choose(it)"
            >
              <span class="pop-label">{{ it.label }}</span>
              <span v-if="it.aside" class="pop-aside">{{ it.aside }}</span>
              <span v-if="it.checked" class="pop-check"><Check aria-hidden="true" /></span>
            </button>
          </template>
        </div>
        <div class="pop-detail rm__detail">
          <p class="rm__explain">
            <template v-if="flyShown?.detail">
              <b>{{ flyShown.detail.title }}</b><template v-if="flyShown.detail.text"> · {{ flyShown.detail.text }}</template>
            </template>
          </p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.run-anchor { display: inline-flex; align-items: center; gap: 2px; min-width: 0; }

.rm {
  position: fixed;
  z-index: 80;
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 16px);
  overscroll-behavior: contain;
}
.rm__fly { z-index: 81; }
.rm__list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.rm__list.is-scrolling { padding-right: 4px; scrollbar-gutter: stable; }

/*
 * The model menus are as wide as their content (a model's name, "Claude Code's choice"), never cut off;
 * only a window too narrow for them wraps a row. The explaining lines take no part in the width.
 */
.rm--model, .rm__fly { width: max-content; min-width: 240px; max-width: calc(100vw - 16px); }
.rm--model .pop-row, .rm__fly .pop-row { white-space: normal; }
.rm--model .pop-label, .rm__fly .pop-label { overflow: visible; text-overflow: clip; }
.rm--model .pop-aside, .rm__fly .pop-aside { flex: 0 1 auto; max-width: none; margin-left: var(--space-3); overflow: visible; text-overflow: clip; text-align: right; }
.rm__detail, .rm__fly-note { contain: inline-size; }

.rm__agent { width: 13px; height: 13px; }
.rm__label { display: flex; align-items: center; gap: var(--space-2); }
.rm__tag {
  flex: none;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--fg-faint);
}
.rm__chev { width: 13px; height: 13px; flex: none; margin-right: -2px; stroke-width: 2; color: var(--fg-faint); }
.rm__empty { padding: var(--space-2); font-size: var(--text-xs); color: var(--fg-faint); }

/* A permission mode: the name, then what it does; the icon and check level with the name. */
.rm__mode { align-items: flex-start; padding-top: 6px; padding-bottom: 7px; white-space: normal; }
.rm__mode .pop-ic, .rm__mode .pop-check { height: 18px; }
.rm__mode-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.rm__mode .pop-label { line-height: 18px; }
.rm__desc { font-size: var(--text-xs); line-height: 1.4; color: var(--fg-faint); }
.rm__mode.is-active .rm__desc { color: var(--fg-subtle); }
/* The chosen mode reads in the accent; Full auto always in the warning colour. */
.rm__mode.is-checked .pop-label, .rm__mode.is-checked .pop-ic { color: var(--accent-ink); font-weight: 600; }
.rm__mode.is-warn .pop-label, .rm__mode.is-warn .pop-ic { color: var(--ripe-waiting-fg); }

/* The explaining line keeps two lines' room whatever it says, so the menu never changes size under the pointer. */
.rm__detail { flex: none; }
.rm__explain {
  margin: 0;
  height: 3em;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}
.rm__fly-note {
  flex: none;
  margin: 0;
  padding: 6px var(--space-2) var(--space-2);
  font-size: var(--text-xs);
  line-height: var(--leading-normal);
  color: var(--fg-muted);
}
.rm__keys { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 6px; color: var(--fg-faint); }
.rm__keys > span { display: inline-flex; align-items: center; gap: 4px; }
.rm__keys .kbd-chip svg { width: 10px; height: 10px; stroke-width: 2.25; }
</style>
