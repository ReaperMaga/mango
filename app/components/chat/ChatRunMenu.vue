<script lang="ts">
import { FilePen, Map as MapIcon, ShieldCheck, Zap } from 'lucide-vue-next'
import type { PermissionMode } from '~/types/chat'

/** The permission modes the composer offers; their names are `general.modes`. */
export const PERMISSION_MODES = {
  plan: { icon: MapIcon },
  ask: { icon: ShieldCheck },
  edits: { icon: FilePen },
  auto: { icon: Zap },
} as const satisfies Record<PermissionMode, unknown>

/** Which of the composer's buttons opened the menu, and so what it offers. */
export type RunMenuFrom = 'mode' | 'context'
</script>

<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { useOverlay } from '~/composables/useOverlay'
import { contextPart } from '~/utils/chatTexts'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import { AGENTS, type AgentId, type ContextUsage } from '~/types/chat'

/**
 * The small menus of the composer's buttons beside the model (which has a picker of its own, ModelPicker): Permissions,
 * four choices; Context, the reading, what takes the room, and Compact. Arrows move, Enter picks, Escape closes.
 *
 * Teleported to <body> with fixed coordinates, over the button that asked for it: left edges together (right
 * edges for Context, which sits at the composer's right).
 */
const props = defineProps<{
  agent: AgentId
  mode: PermissionMode
  busy?: boolean
  /** The context window at its last reading (null: none yet). */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
}>()

const emit = defineEmits<{
  'update:mode': [mode: PermissionMode]
  /** Compact the conversation (`/compact`). */
  compact: []
  /** The menu opened (from which button) or closed. */
  open: [from: RunMenuFrom | null]
}>()

const { t } = useI18n()
/* ---------- where the menu is ---------- */

const from = ref<RunMenuFrom | null>(null)
useOverlay(() => !!from.value)
/* ---------- rows ---------- */

interface Row {
  key: string
  label: string
  hint: string
  /** One of a set; undefined: an action. */
  checked?: boolean
  disabled?: boolean
  run: () => void
}

const rows = computed<Row[]>(() => {
  if (from.value === 'mode') {
    return (Object.keys(PERMISSION_MODES) as PermissionMode[]).map(k => ({
      key: `p:${k}`,
      label: t(`general.modes.${k}.label`),
      hint: t(`chat.run.modes.${k}`),
      checked: props.mode === k,
      // The mode is read when a run starts (agents/index.ts), so a change takes effect with the next message.
      run: () => { if (k !== props.mode) emit('update:mode', k); close(true) },
    }))
  }
  return props.context
    ? [{ key: 'compact', label: t('chat.context.compactName'), hint: props.busy ? t('chat.context.compactWait') : t('chat.context.compactHint'), disabled: props.busy, run: () => { emit('compact'); close(true) } }]
    : []
})
const title = computed(() => t(from.value === 'context' ? 'chat.context.name' : 'chat.run.permissions'))

/* ---------- the context reading ---------- */

const pct = computed(() => contextPercent(props.context))
const tone = computed(() => (props.context ? { ok: '', high: 'is-run', full: 'is-fail' }[contextLevel(props.context)] : ''))
const contextTotal = computed(() => {
  const c = props.context
  if (!c) return '–'
  return c.max ? t('chat.context.of', { used: formatTokens(c.used), max: formatTokens(c.max) }) : t('chat.context.tokens', { used: formatTokens(c.used) })
})
/** What takes the room, when the CLI says: what is in use, then the room kept for compacting. */
const contextRows = computed(() => (props.context?.parts ?? [])
  .filter(p => p.kind !== 'free' && p.tokens > 0)
  .map(p => ({ id: p.id, label: contextPart(p.label), tokens: formatTokens(p.tokens) })))
const contextNote = computed(() => {
  const name = AGENTS[props.agent].name
  if (!props.context) return props.contextPending ? t('chat.context.reading', { agent: name }) : t('chat.context.noReading', { agent: name })
  if (props.busy && !props.context.parts?.length && props.context.max) return t('chat.context.partial')
  return props.context.compactAt
    ? t('chat.context.compactsAt', { agent: name, tokens: formatTokens(props.context.compactAt) })
    : t('chat.context.compactsFull', { agent: name })
})

/* ---------- place ---------- */

const menu = ref<HTMLElement | null>(null)
let anchor: HTMLElement | null = null
const GAP = 4
const MARGIN = 8
const WIDTH = 304
const MAX_HEIGHT = 420
const pos = ref<Record<string, string>>({})
const up = ref(true)

/** Over its button (the composer sits low), held by the edge next to it. */
function place() {
  const r = anchor?.getBoundingClientRect()
  if (!r || !from.value) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  up.value = above >= 240 || above >= below
  const left = from.value === 'context' ? r.right - WIDTH : r.left
  pos.value = {
    width: `${WIDTH}px`,
    left: `${Math.max(MARGIN, Math.min(left, vw - WIDTH - MARGIN))}px`,
    maxHeight: `${Math.min(MAX_HEIGHT, up.value ? above : below)}px`,
    ...(up.value ? { bottom: `${vh - r.top + GAP}px` } : { top: `${r.bottom + GAP}px` }),
  }
}

/* ---------- focus: the rows are buttons, and the one with the keyboard has real focus ---------- */

const items = (): HTMLElement[] => [...(menu.value?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
async function focusRow() {
  await nextTick()
  const all = items()
  ;(all.find(x => x.dataset.row === rows.value.find(r => r.checked)?.key) ?? all[0] ?? menu.value)?.focus({ preventScroll: true })
}

function close(refocus = false) {
  if (!from.value) return
  from.value = null
  emit('open', null)
  if (refocus) anchor?.focus()
}
/** The button that opened the menu closes it; another one opens its own over itself. */
function toggle(at: RunMenuFrom, button: HTMLElement) {
  if (from.value === at) { close(); return }
  anchor = button
  from.value = at
  place()
  emit('open', at)
  void focusRow()
}

function activate(row: Row) {
  if (!row.disabled) row.run()
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const all = items()
  const here = document.activeElement as HTMLElement
  const i = all.indexOf(here)
  const move = (to: number) => all[(to + all.length) % all.length]?.focus()
  if (e.key === 'ArrowDown') move(i + 1)
  else if (e.key === 'ArrowUp') move(i < 0 ? -1 : i - 1)
  else if (e.key === 'Home') move(0)
  else if (e.key === 'End') move(-1)
  else if (e.key === 'Escape') {
    // Escape here is the menu's; it must not reach the pane, which would stop the agent.
    e.stopPropagation()
    close(true)
  }
  else if (e.key === 'Tab') close(true)
  else return
  e.preventDefault()
}

/* ---------- outside the menu ---------- */

function onDocDown(e: PointerEvent) {
  const at = e.target as Node
  if (from.value && !menu.value?.contains(at) && !anchor?.contains(at)) close()
}
/** Scrolling or resizing moves the button: keep it simple and close. */
function onViewportChange(e: Event) {
  if (e.type === 'scroll' && menu.value?.contains(e.target as Node)) return
  close()
}
watch(from, (now, before) => {
  if (!!now === !!before) return
  const set = now ? 'addEventListener' : 'removeEventListener'
  document[set]('pointerdown', onDocDown as EventListener, true)
  window[set]('scroll', onViewportChange, true)
  window[set]('resize', onViewportChange)
  window[set]('blur', onViewportChange)
})
onBeforeUnmount(() => { from.value = null })

defineExpose({ toggle, close })
</script>

<template>
  <Teleport to="body">
    <div
      v-if="from"
      ref="menu"
      class="pop rm"
      :class="{ 'is-up': up }"
      :role="from === 'context' ? 'dialog' : 'menu'"
      :aria-label="title"
      tabindex="-1"
      :style="pos"
      @keydown="onKey"
    >
      <template v-if="from === 'context'">
        <div class="pop-head">
          <span class="m-grow">{{ title }}</span>
          <span class="rm__now tabular" :class="tone">{{ contextTotal }}</span>
        </div>
        <div v-if="context?.max" class="rm__bar" :class="tone" aria-hidden="true"><i :style="{ width: `${Math.max(pct ?? 0, 1)}%` }" /></div>
        <div v-for="r in contextRows" :key="r.id" class="m-kv tabular"><span>{{ r.label }}</span><span>{{ r.tokens }}</span></div>
        <p class="rm__note">{{ contextNote }}</p>
        <div v-if="rows.length" class="pop-sep" role="separator" />
      </template>
      <button
        v-for="row in rows"
        :key="row.key"
        type="button"
        class="pop-row is-two"
        :class="{ 'is-disabled': row.disabled }"
        :role="from === 'context' ? undefined : 'menuitemradio'"
        :aria-checked="row.checked"
        :aria-disabled="row.disabled || undefined"
        tabindex="-1"
        :data-row="row.key"
        @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
        @click="activate(row)"
      >
        <span class="pop-label">{{ row.label }}<span class="rm__hint">{{ row.hint }}</span></span>
        <span v-if="row.checked" class="pop-check"><Check aria-hidden="true" /></span>
      </button>
      <p v-if="from === 'mode' && busy" class="rm__note">{{ t('chat.run.nextMessage') }}</p>
    </div>
  </Teleport>
</template>

<style scoped>
.rm { position: fixed; z-index: 80; max-width: calc(100vw - 16px); overflow-y: auto; overscroll-behavior: contain; cursor: default; }
.rm .pop-row:focus { background: var(--bg-active); outline: 0; }
.rm .pop-row:focus .rm__hint { color: var(--fg-muted); }
.pop-row.is-two { min-height: var(--h-two); padding: 6px 8px; align-items: flex-start; }
.pop-row.is-two .pop-check { height: 20px; }
.rm__hint { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: normal; }
.rm__now { font-weight: 400; color: var(--fg); }
.rm__now.is-run { color: var(--ripe-running-fg); }
.rm__now.is-fail { color: var(--ripe-error-fg); }
.rm__note { margin: 0; padding: 8px 8px 4px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }

.rm__bar { height: 4px; margin: 4px 8px 12px; border-radius: var(--radius-xs); background: var(--line); overflow: hidden; }
.rm__bar i { display: block; height: 100%; background: var(--fg-muted); }
.rm__bar.is-run i { background: var(--ripe-running); }
.rm__bar.is-fail i { background: var(--ripe-error); }
</style>
