<script setup lang="ts">
import { useOverlay } from '~/composables/useOverlay'
import { contextPart } from '~/utils/chatTexts'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import { AGENTS, type AgentId, type ContextUsage } from '~/types/chat'

/**
 * What the composer's context reading opens: how full the conversation is, what takes the room, and Compact.
 *
 * Teleported to <body> with fixed coordinates over the button, right edges together (it sits at the composer's right).
 */
const props = defineProps<{
  agent: AgentId
  busy?: boolean
  /** The context window at its last reading (null: none yet). */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
}>()

const emit = defineEmits<{
  /** Compact the conversation (`/compact`). */
  compact: []
  open: [open: boolean]
}>()

const { t } = useI18n()
const open = ref(false)
useOverlay(() => open.value)

/* ---------- the reading ---------- */

const pct = computed(() => contextPercent(props.context))
const tone = computed(() => (props.context ? { ok: '', high: 'is-run', full: 'is-fail' }[contextLevel(props.context)] : ''))
const total = computed(() => {
  const c = props.context
  if (!c) return '–'
  return c.max ? t('chat.context.of', { used: formatTokens(c.used), max: formatTokens(c.max) }) : t('chat.context.tokens', { used: formatTokens(c.used) })
})
/** What takes the room, when the CLI says: what is in use, then the room kept for compacting. */
const parts = computed(() => (props.context?.parts ?? [])
  .filter(p => p.kind !== 'free' && p.tokens > 0)
  .map(p => ({ id: p.id, label: contextPart(p.label), tokens: formatTokens(p.tokens) })))
const note = computed(() => {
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
/** Where the button stands, and where it stood when the menu was put to it. */
const buttonAt = () => { const r = anchor?.getBoundingClientRect(); return r ? `${r.left} ${r.top}` : '' }
let openedAt = ''

function place() {
  const r = anchor?.getBoundingClientRect()
  if (!r) return
  openedAt = buttonAt()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  up.value = above >= 240 || above >= below
  pos.value = {
    width: `${WIDTH}px`,
    left: `${Math.max(MARGIN, Math.min(r.right - WIDTH, vw - WIDTH - MARGIN))}px`,
    maxHeight: `${Math.min(MAX_HEIGHT, up.value ? above : below)}px`,
    ...(up.value ? { bottom: `${vh - r.top + GAP}px` } : { top: `${r.bottom + GAP}px` }),
  }
}

/* ---------- opening and closing ---------- */

function close(refocus = false) {
  if (!open.value) return
  open.value = false
  emit('open', false)
  if (refocus) anchor?.focus()
}
/** The button that opened it closes it. */
async function toggle(button: HTMLElement) {
  if (open.value) { close(); return }
  anchor = button
  place()
  open.value = true
  emit('open', true)
  await nextTick()
  ;(menu.value?.querySelector<HTMLElement>('button') ?? menu.value)?.focus({ preventScroll: true })
}
function compact() {
  if (props.busy) return
  emit('compact')
  close(true)
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing || (e.key !== 'Escape' && e.key !== 'Tab')) return
  // Escape here is the menu's; it must not reach the pane, which would stop the agent.
  e.stopPropagation()
  e.preventDefault()
  close(true)
}

/** Pressed elsewhere, or the focus went somewhere else (a dialog that came by its shortcut). */
function onElsewhere(e: Event) {
  const at = e.target as Node
  if (!menu.value?.contains(at) && !anchor?.contains(at)) close()
}
/** Resizing moves the button: keep it simple and close. A scroll closes it only when the button went with it: the chat scrolls while its agent writes. */
function onViewportChange(e: Event) {
  if (e.type === 'scroll' && (menu.value?.contains(e.target as Node) || (anchor?.isConnected && buttonAt() === openedAt))) return
  close()
}
watch(open, (now) => {
  const set = now ? 'addEventListener' : 'removeEventListener'
  document[set]('pointerdown', onElsewhere, true)
  document[set]('focusin', onElsewhere, true)
  window[set]('scroll', onViewportChange, true)
  window[set]('resize', onViewportChange)
  window[set]('blur', onViewportChange)
}, { flush: 'sync' })
onBeforeUnmount(() => { open.value = false })

defineExpose({ toggle, close })
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="menu" class="pop cx" :class="{ 'is-up': up }" role="dialog" :aria-label="t('chat.context.name')" tabindex="-1" data-own-escape :style="pos" @keydown="onKey">
      <div class="pop-head">
        <span class="m-grow">{{ t('chat.context.name') }}</span>
        <span class="cx__now tabular" :class="tone">{{ total }}</span>
      </div>
      <div v-if="context?.max" class="cx__bar" :class="tone" aria-hidden="true"><i :style="{ width: `${Math.max(pct ?? 0, 1)}%` }" /></div>
      <div v-for="p in parts" :key="p.id" class="m-kv tabular"><span>{{ p.label }}</span><span>{{ p.tokens }}</span></div>
      <p class="cx__note">{{ note }}</p>
      <template v-if="context">
        <div class="pop-sep" role="separator" />
        <button type="button" class="pop-row cx__do" :class="{ 'is-disabled': busy }" :aria-disabled="busy || undefined" @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })" @click="compact">
          <span class="pop-label">{{ t('chat.context.compactName') }}<span class="cx__hint">{{ t(busy ? 'chat.context.compactWait' : 'chat.context.compactHint') }}</span></span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.cx { position: fixed; z-index: 80; max-width: calc(100vw - 16px); overflow-y: auto; overscroll-behavior: contain; cursor: default; }
.cx__do { min-height: var(--h-two); padding: 6px 8px; align-items: flex-start; }
.cx__do:focus { background: var(--bg-active); outline: 0; }
.cx__hint { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: normal; }
.cx__do:focus .cx__hint { color: var(--fg-muted); }
.cx__now { font-weight: 400; color: var(--fg); }
.cx__now.is-run { color: var(--ripe-running-fg); }
.cx__now.is-fail { color: var(--ripe-error-fg); }
.cx__note { margin: 0; padding: 8px 8px 4px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }

.cx__bar { height: 4px; margin: 4px 8px 12px; border-radius: var(--radius-xs); background: var(--line); overflow: hidden; }
.cx__bar i { display: block; height: 100%; background: var(--fg-muted); }
.cx__bar.is-run i { background: var(--ripe-running); }
.cx__bar.is-fail i { background: var(--ripe-error); }
</style>
