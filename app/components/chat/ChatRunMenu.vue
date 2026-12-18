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

/** Which button opened the menu: the run settings button (left edge on it) or the context ring (right edge on it). */
export type RunMenuFrom = 'run' | 'context'
</script>

<script setup lang="ts">
import { ArrowLeft, Check, ChevronRight, Cpu, Gauge, MessagesSquare, Minimize2, Search, Settings2 } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useAgentCalls } from '~/stores/agentCalls'
import { useOverlay } from '~/composables/useOverlay'
import { isEnvPath } from '~/utils/envPath'
import { contextPart } from '~/utils/chatTexts'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId, type AgentModel, type ContextUsage } from '~/types/chat'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import ChatContextRing from '~/components/chat/ChatContextRing.vue'

/**
 * How the chat runs, behind one button (and the context ring): a menu whose first step lists the
 * settings with their current values (Agent, Model, Effort, Permissions, Context). A row goes one step
 * deeper, to that setting's options (a tick on the current one) or, for Context, to the reading with its
 * breakdown and Compact; picking an option returns to the first step with the menu still open.
 *
 * Typing searches: from the first step every setting's options (a setting's name matches too), inside a
 * step only its own. The search line shows only once something is typed; Backspace edits it. Escape clears
 * the search, then goes back, then closes. Arrows move, Right or Enter steps in, Left steps back.
 *
 * The menu is teleported to <body> with fixed coordinates and opens over whichever button asked for it:
 * its left edge on the run button, its right edge on the context ring.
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
  /** The context window at its last reading (null: none yet); left out: no chat yet, so no Context. */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
  /** The buttons the menu opens from. */
  runEl: HTMLElement | null
  contextEl: HTMLElement | null
}>()

const emit = defineEmits<{
  /** A model, possibly of another agent. */
  pick: [agent: AgentId, model: string]
  'update:effort': [effort: string | null]
  'update:mode': [mode: PermissionMode]
  /** Compact the conversation (`/compact`). */
  compact: []
  /** "Ask another agent": write `/ask <agent> ` into the message. */
  ask: [agent: AgentId]
  /** The menu opened (from which button) or closed. */
  open: [from: RunMenuFrom | null]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const models = useModels()
const providers = useProviders()
const calls = useAgentCalls()
onMounted(() => void providers.load())

const where = computed(() => ws.activeProjectPath)
/** The CLIs, and the providers that are set up (only for a project on this computer); the chat's own stays listed. */
const agentIds = computed(() => providers.offered(where.value, props.agent))
/** A remote project runs the CLI in its instance: whether it is installed here does not matter. A provider runs Claude Code. */
function missing(id: AgentId) {
  const info = ws.agents.find(a => a.id === cliOf(id))
  return !!info && !info.installed && !isEnvPath(where.value)
}
/** Another agent can't be picked while this chat's agent runs. */
const locked = (id: AgentId) => id !== props.agent && !!props.busy
/** What switching to `id` would mean for this chat, when that needs saying. */
function switchNote(id: AgentId) {
  if (id === props.agent) return undefined
  const other = AGENTS[id].name
  if (props.busy) return t('chat.run.stopToSwitch', { agent: AGENTS[props.agent].name, other })
  if (props.started) return t('chat.run.newConversation')
  return undefined
}

/* ---------- the settings and their options ---------- */

type StepId = 'agent' | 'model' | 'effort' | 'mode' | 'ask' | 'context'

interface Option {
  key: string
  label: string
  hint?: string
  icon?: Component
  /** The option is an agent: its mark. */
  agent?: AgentId
  /** A quiet word at the right ("Not installed"), or in a search the setting it belongs to. */
  aside?: string
  /** A provider runs through Claude Code: said in a small tag. */
  tag?: string
  checked?: boolean
  disabled?: boolean
  /** Full auto reads in the warning grade. */
  warn?: boolean
  /** A divider goes above this option (Claude Code's pinned versions, OpenCode's other providers). */
  sepBefore?: boolean
  /** More text a search matches (a model's id). */
  also?: string
  pick: () => void
}

interface Setting {
  id: StepId
  name: string
  /** The current value, at the right of its row. */
  value: string
  options: Option[]
}

const levelName = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)
/** The level the chat runs at: the chosen one, else the CLI's default; "Default" until the CLI says. */
const effortText = computed(() => {
  const level = props.effort ?? props.fallbackEffort
  return level ? levelName(level) : t('chat.effort.default')
})

function modelOption(id: AgentId, m: AgentModel, sepBefore = false): Option {
  return {
    key: `m:${id}:${m.id}`,
    label: m.label,
    hint: m.hint ?? (m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[id].name }) : undefined),
    checked: id === props.agent && props.model === m.id,
    disabled: locked(id),
    sepBefore,
    also: m.id,
    pick: () => { if (id !== props.agent || m.id !== props.model) emit('pick', id, m.id) },
  }
}

/** An agent's models in the order the old flyout had them: Claude Code's pinned versions and OpenCode's other providers set apart. */
function modelOptions(id: AgentId): Option[] {
  let list = models.list(id, where.value)
  let firstApart = id === 'claude' ? list.findIndex(m => m.id.startsWith('claude-')) : -1
  if (id === 'opencode') {
    const go = list.filter(m => m.id.startsWith('opencode-go/'))
    const rest = list.filter(m => m.id !== 'default' && !m.id.startsWith('opencode-go/'))
    list = [...list.filter(m => m.id === 'default'), ...go, ...rest]
    firstApart = go.length && rest.length ? list.length - rest.length : -1
  }
  return list.map((m, i) => modelOption(id, m, i > 0 && i === firstApart))
}

const settings = computed<Setting[]>(() => {
  const out: Setting[] = [
    {
      id: 'agent',
      name: t('chat.run.agent'),
      value: AGENTS[props.agent].name,
      options: agentIds.value.map(id => ({
        key: `a:${id}`,
        label: AGENTS[id].name,
        agent: id,
        tag: isProvider(id) ? AGENTS.claude.name : undefined,
        // One line under the name: that it is missing matters more than what switching means.
        hint: missing(id) ? t('chat.run.notInstalled') : switchNote(id),
        checked: id === props.agent,
        disabled: locked(id),
        // Another agent starts on its default model; the Model step picks another.
        pick: () => { if (id !== props.agent) emit('pick', id, models.list(id, where.value)[0]?.id ?? AGENTS[id].models[0]!.id) },
      })),
    },
    {
      id: 'model',
      name: t('chat.run.model'),
      value: models.label(props.agent, props.model, where.value),
      options: modelOptions(props.agent),
    },
  ]
  if (props.efforts.length) {
    out.push({
      id: 'effort',
      name: t('chat.effort.title'),
      value: effortText.value,
      options: [
        {
          key: 'e:default',
          label: t('chat.effort.default'),
          hint: props.fallbackEffort
            ? t('chat.run.effortDefault', { agent: AGENTS[props.agent].name, level: levelName(props.fallbackEffort).toLowerCase() })
            : t('chat.effort.configured', { agent: AGENTS[props.agent].name }),
          checked: !props.effort,
          pick: () => { if (props.effort) emit('update:effort', null) },
        },
        ...props.efforts.map(level => ({
          key: `e:${level}`,
          label: levelName(level),
          hint: EFFORT_LABELS[level] ? t(`chat.effort.hints.${level}`) : undefined,
          checked: props.effort === level,
          pick: () => { if (props.effort !== level) emit('update:effort', level) },
        })),
      ],
    })
  }
  out.push({
    id: 'mode',
    name: t('chat.run.permissions'),
    value: t(`general.modes.${props.mode}.label`),
    options: (Object.keys(PERMISSION_MODES) as PermissionMode[]).map(k => ({
      key: `p:${k}`,
      label: t(`general.modes.${k}.label`),
      hint: t(`chat.run.modes.${k}`),
      icon: PERMISSION_MODES[k].icon,
      checked: props.mode === k,
      warn: k === 'auto',
      // The mode is read when a run starts (agents/index.ts), so a change takes effect with the next message.
      pick: () => { if (k !== props.mode) emit('update:mode', k) },
    })),
  })
  // Ask another agent with this chat as context (`/ask`): the agents that can run here.
  out.push({
    id: 'ask',
    name: t('chat.run.ask'),
    value: '',
    options: calls.callable(where.value).map(a => ({
      key: `k:${a.id}`,
      label: a.name,
      agent: a.id,
      tag: isProvider(a.id) ? AGENTS.claude.name : undefined,
      pick: () => emit('ask', a.id),
    })),
  })
  if (props.context !== undefined) out.push({ id: 'context', name: t('chat.context.name'), value: contextValue.value, options: [] })
  return out
})

const SETTING_ICONS: Partial<Record<StepId, Component>> = { model: Cpu, effort: Gauge, mode: ShieldCheck, ask: MessagesSquare }

/* ---------- the context reading ---------- */

const usage = computed<ContextUsage>(() => props.context ?? { used: 0, max: 0, at: 0 })
const pct = computed(() => contextPercent(props.context))
const level = computed(() => (props.context ? contextLevel(props.context) : 'ok'))
const contextValue = computed(() => (!props.context ? '–' : pct.value !== null ? `${pct.value}%` : formatTokens(props.context.used)))
const contextTotal = computed(() => (usage.value.max
  ? t('chat.context.ofTokens', { used: formatTokens(usage.value.used), max: formatTokens(usage.value.max) })
  : t('chat.context.tokens', { used: formatTokens(usage.value.used) })))
/** What takes the room, when the CLI says: what is in use, then the room kept for compacting. */
const contextRows = computed(() => (props.context?.parts ?? [])
  .filter(p => p.kind !== 'free' && p.tokens > 0)
  .map(p => ({ id: p.id, label: contextPart(p.label), tokens: formatTokens(p.tokens), buffer: p.kind === 'buffer' })))
const contextNote = computed(() => {
  const name = AGENTS[props.agent].name
  if (!props.context) return props.contextPending ? t('chat.context.reading', { agent: name }) : t('chat.context.noReading', { agent: name })
  if (props.busy && !props.context.parts?.length && props.context.max) return t('chat.context.partial')
  return props.context.compactAt
    ? t('chat.context.compactsAt', { agent: name, tokens: formatTokens(props.context.compactAt) })
    : t('chat.context.compactsFull', { agent: name })
})

/* ---------- where the menu is ---------- */

const open = ref(false)
useOverlay(() => open.value)
const from = ref<RunMenuFrom>('run')
const step = ref<StepId | null>(null)
const query = ref('')
/** Bumped on every step change, so the new step slides in (and a search does not). */
const stepKey = ref(0)
const back = ref(false)

const current = computed(() => (step.value ? settings.value.find(s => s.id === step.value) ?? null : null))

interface Row {
  key: string
  /** 'setting': a row of the first step (opens its step); 'option': picks; 'compact': the context step's action. */
  kind: 'setting' | 'option' | 'settings' | 'compact'
  setting: Setting
  option?: Option
  /** In a search from the first step: which setting the option belongs to, at the right. */
  withSetting?: boolean
}

const q = computed(() => query.value.trim().toLowerCase())
const matches = (text: string | undefined) => !!text && text.toLowerCase().includes(q.value)

/** Other agents' models, offered by a search from the first step (as the old model search did). */
const otherModels = computed(() => (step.value || !q.value
  ? []
  : agentIds.value.filter(id => id !== props.agent).flatMap(id => models.list(id, where.value).map(m => ({ id, option: modelOption(id, m) })))))
watch(q, (now, before) => {
  // The first search of an opening asks each other agent for its models, once.
  if (now && !before && !step.value) for (const id of agentIds.value) if (id !== props.agent) void models.refresh(id, where.value)
})

const rows = computed<Row[]>(() => {
  const list = settings.value
  if (q.value) {
    if (current.value) {
      const s = current.value
      return s.options.filter(o => matches(o.label) || matches(o.also)).map(o => ({ key: o.key, kind: 'option' as const, setting: s, option: o }))
    }
    const out: Row[] = []
    for (const s of list) {
      if (s.id === 'context') {
        if (matches(s.name)) out.push({ key: `s:${s.id}`, kind: 'setting', setting: s })
        continue
      }
      const byName = matches(s.name)
      for (const o of s.options) if (byName || matches(o.label) || matches(o.also)) out.push({ key: o.key, kind: 'option', setting: s, option: o, withSetting: true })
      if (s.id === 'model') {
        for (const m of otherModels.value) {
          if (byName || matches(m.option.label) || matches(m.option.also) || matches(AGENTS[m.id].name)) {
            out.push({ key: m.option.key, kind: 'option', setting: s, option: { ...m.option, aside: t('chat.run.modelOf', { agent: AGENTS[m.id].name }) }, withSetting: true })
          }
        }
      }
    }
    return out
  }
  if (current.value?.id === 'context') return props.context ? [{ key: 'compact', kind: 'compact', setting: current.value }] : []
  if (current.value) {
    const s = current.value
    const out: Row[] = s.options.map(o => ({ key: o.key, kind: 'option' as const, setting: s, option: o }))
    if (s.id === 'agent') out.push({ key: 'settings', kind: 'settings', setting: s })
    return out
  }
  return list.map(s => ({ key: `s:${s.id}`, kind: 'setting', setting: s }))
})

/** Model, effort and permissions are read when a run starts: while one runs, a change waits for the next message. */
const nextMessageNote = computed(() => !!props.busy && !q.value && !!current.value && !['agent', 'context', 'ask'].includes(current.value.id))

const menu = ref<HTMLElement | null>(null)
const GAP = 6
const MARGIN = 8
const WIDTH = 280
const pos = ref<{ left?: number; right?: number; top?: number; bottom?: number; maxHeight: number; up: boolean }>({ left: 0, bottom: 0, maxHeight: 480, up: true })

const anchor = () => (from.value === 'context' ? props.contextEl : props.runEl)

/** Over its button (the composer sits low), held by the edge next to it so a step of another size grows away from it. */
function place() {
  const r = anchor()?.getBoundingClientRect()
  if (!r) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  const up = above >= 240 || above >= below
  const vertical = up ? { bottom: vh - r.top + GAP, maxHeight: Math.min(560, above) } : { top: r.bottom + GAP, maxHeight: Math.min(560, below) }
  const horizontal = from.value === 'context'
    ? { right: Math.max(MARGIN, Math.min(vw - r.right, vw - WIDTH - MARGIN)) }
    : { left: Math.max(MARGIN, Math.min(r.left, vw - WIDTH - MARGIN)) }
  pos.value = { ...vertical, ...horizontal, up }
}

/* ---------- focus: the rows are buttons, and the one with the keyboard has real focus ---------- */

function items(): HTMLElement[] {
  return [...(menu.value?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
}
/** A step change is under way: it says where focus goes, so the search's own "first result" stays out of it. */
let moving = false
async function focusRow(at: number | string = 0) {
  await nextTick()
  moving = false
  const all = items()
  const el = typeof at === 'string' ? all.find(x => x.dataset.row === at) : all[at]
  ;(el ?? all[0] ?? menu.value)?.focus()
}
/** In a step, start on the current option. */
const checkedKey = () => rows.value.find(r => r.option?.checked)?.key

function show(at: RunMenuFrom) {
  from.value = at
  step.value = at === 'context' ? 'context' : null
  moving = true
  query.value = ''
  back.value = false
  stepKey.value++
  place()
  open.value = true
  emit('open', at)
  void focusRow(at === 'context' ? 0 : `s:agent`)
  // Placed again once it has its size (a step below the room above opens downward).
  void nextTick(place)
}
function close(refocus = false) {
  if (!open.value) return
  open.value = false
  emit('open', null)
  if (refocus) anchor()?.focus()
}
/**
 * The button that opened the menu closes it; the other one moves it over itself (the ring opens it on
 * Context, the run button on the first step).
 */
function toggle(at: RunMenuFrom) {
  if (open.value && from.value === at) close()
  else show(at)
}

function enter(id: StepId) {
  // Who can be asked depends on sign-ins, which may have changed.
  if (id === 'ask') void calls.refresh()
  moving = true
  query.value = ''
  step.value = id
  back.value = false
  stepKey.value++
  void focusRow(checkedKey() ?? 0)
}
function goBack() {
  const was = step.value
  moving = true
  query.value = ''
  step.value = null
  back.value = true
  stepKey.value++
  void focusRow(was ? `s:${was}` : 0)
}

function activate(row: Row) {
  if (row.kind === 'setting') return enter(row.setting.id)
  if (row.kind === 'settings') { close(); ws.openSettings('agents'); return }
  if (row.kind === 'compact') {
    if (props.busy) return
    emit('compact')
    close(true)
    return
  }
  const o = row.option!
  if (o.disabled) return
  o.pick()
  // The composer takes it from here, with the focus.
  if (row.setting.id === 'ask') { close(); return }
  // Back to the first step, on the setting just changed, with the menu still open.
  moving = true
  query.value = ''
  step.value = null
  back.value = true
  stepKey.value++
  void focusRow(`s:${row.setting.id}`)
}

// A search starts on its first result.
watch(query, () => { if (open.value && !moving) void focusRow(0) })

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const all = items()
  const i = all.indexOf(document.activeElement as HTMLElement)
  const move = (to: number) => all[(to + all.length) % all.length]?.focus()
  if (e.key === 'ArrowDown') move(i + 1)
  else if (e.key === 'ArrowUp') move(i < 0 ? -1 : i - 1)
  else if (e.key === 'Home') move(0)
  else if (e.key === 'End') move(-1)
  else if (e.key === 'ArrowRight' && !step.value && !query.value) { if (i >= 0) all[i]!.click() }
  else if (e.key === 'ArrowLeft' && step.value && !query.value) goBack()
  else if (e.key === 'Escape') {
    // Escape here is the menu's; it must not reach the pane, which would stop the agent.
    e.stopPropagation()
    if (query.value) query.value = ''
    else if (step.value) goBack()
    else close(true)
  }
  else if (e.key === 'Backspace' && query.value) query.value = query.value.slice(0, -1)
  else if (e.key === 'Tab') close(true)
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key !== ' ' || query.value)) query.value += e.key
  else return
  e.preventDefault()
}

/* ---------- outside the menu ---------- */

function onDocDown(e: PointerEvent) {
  const at = e.target as Node
  if (!open.value || menu.value?.contains(at) || props.runEl?.contains(at) || props.contextEl?.contains(at)) return
  close()
}
/** Scrolling or resizing moves the button: keep it simple and close. */
function onViewportChange(e: Event) {
  if (!open.value || (e.type === 'scroll' && menu.value?.contains(e.target as Node))) return
  close()
}
onMounted(() => {
  document.addEventListener('pointerdown', onDocDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})

defineExpose({ toggle, close })
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menu"
      class="pop rm"
      :class="{ 'is-up': pos.up, 'is-right': from === 'context' }"
      role="menu"
      :aria-label="current ? current.name : t('chat.run.label')"
      tabindex="-1"
      :style="{
        width: `${WIDTH}px`,
        left: pos.left != null ? `${pos.left}px` : undefined,
        right: pos.right != null ? `${pos.right}px` : undefined,
        top: pos.top != null ? `${pos.top}px` : undefined,
        bottom: pos.bottom != null ? `${pos.bottom}px` : undefined,
        maxHeight: `${pos.maxHeight}px`,
      }"
      @keydown="onKey"
    >
      <div :key="stepKey" class="rm__step" :class="{ 'rm__step--back': back }">
        <!-- What was typed: shown only once something is. -->
        <div v-if="query" class="rm__find" aria-live="polite">
          <Search aria-hidden="true" /><span class="rm__typed">{{ query }}</span>
        </div>
        <div v-else-if="current" class="rm__head">
          <UiIconButton size="sm" :label="t('chat.run.back')" tabindex="-1" @click="goBack"><ArrowLeft /></UiIconButton>
          <span class="rm__title">{{ current.name }}</span>
        </div>

        <div class="rm__body">
          <!-- Context: the reading, what takes the room, and Compact. -->
          <div v-if="current?.id === 'context' && !query" class="cx">
            <div v-if="context" class="cx__top tabular">
              <b :class="level !== 'ok' && `is-${level}`">{{ pct !== null ? `${pct}%` : formatTokens(context.used) }}</b>
              <span>{{ contextTotal }}</span>
            </div>
            <div v-if="context && usage.max" class="cx__bar" :class="level !== 'ok' && `is-${level}`" aria-hidden="true">
              <i :style="{ width: `${Math.max(pct ?? 0, 1)}%` }" />
            </div>
            <dl v-if="contextRows.length" class="cx__rows tabular">
              <template v-for="r in contextRows" :key="r.id">
                <dt :class="{ 'is-buffer': r.buffer }">{{ r.label }}</dt>
                <dd>{{ r.tokens }}</dd>
              </template>
            </dl>
            <p class="cx__note" :class="{ 'is-pending': contextPending && !context }">{{ contextNote }}</p>
          </div>
          <div v-if="current?.id === 'context' && !query && context" class="rm__sep" role="separator" />

          <template v-for="row in rows" :key="row.key">
            <div v-if="row.option?.sepBefore && !query" class="rm__sep" role="separator" />
            <div v-if="row.kind === 'settings'" class="rm__sep" role="separator" />
            <!-- A row of the first step: the setting, its value, a way in. -->
            <button
              v-if="row.kind === 'setting'"
              type="button"
              class="rm__item"
              role="menuitem"
              aria-haspopup="menu"
              tabindex="-1"
              :data-row="row.key"
              @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
              @click="activate(row)"
            >
              <AgentIcon v-if="row.setting.id === 'agent'" :agent="agent" class="rm__icon" />
              <ChatContextRing v-else-if="row.setting.id === 'context'" :pct="pct" :level="level" :pending="contextPending && !context" />
              <component :is="SETTING_ICONS[row.setting.id]" v-else class="rm__icon" aria-hidden="true" />
              <span class="rm__name">{{ row.setting.name }}</span>
              <span class="rm__val">{{ row.setting.value }}</span>
              <ChevronRight class="rm__go" aria-hidden="true" />
            </button>
            <!-- Compact, the context step's one action. -->
            <button
              v-else-if="row.kind === 'compact'"
              type="button"
              class="rm__item"
              role="menuitem"
              tabindex="-1"
              :aria-disabled="busy || undefined"
              :class="{ 'is-disabled': busy }"
              :data-row="row.key"
              @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
              @click="activate(row)"
            >
              <Minimize2 class="rm__icon" aria-hidden="true" />
              <span class="rm__text">
                <span class="rm__name">{{ t('chat.context.compactName') }}</span>
                <span class="rm__hint">{{ busy ? t('chat.context.compactWait') : t('chat.context.compactHint') }}</span>
              </span>
            </button>
            <!-- Install agents, sign in, add a provider's key. -->
            <button
              v-else-if="row.kind === 'settings'"
              type="button"
              class="rm__item"
              role="menuitem"
              tabindex="-1"
              :data-row="row.key"
              @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
              @click="activate(row)"
            >
              <Settings2 class="rm__icon" aria-hidden="true" />
              <span class="rm__text">
                <span class="rm__name">{{ t('chat.run.settings') }}</span>
                <span class="rm__hint">{{ t('chat.run.settingsHint') }}</span>
              </span>
            </button>
            <!-- An option: a tick on the current one. -->
            <button
              v-else
              type="button"
              class="rm__item"
              :class="{ 'is-checked': row.option!.checked, 'is-disabled': row.option!.disabled, 'is-warn': row.option!.warn }"
              role="menuitemradio"
              :aria-checked="!!row.option!.checked"
              :aria-disabled="row.option!.disabled || undefined"
              tabindex="-1"
              :data-row="row.key"
              @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
              @click="activate(row)"
            >
              <AgentIcon v-if="row.option!.agent" :agent="row.option!.agent" class="rm__icon" />
              <component :is="row.option!.icon" v-else-if="row.option!.icon" class="rm__icon" aria-hidden="true" />
              <span class="rm__text">
                <span class="rm__name">{{ row.option!.label }}<span v-if="row.option!.tag" class="rm__tag" :title="t('chat.run.via', { agent: row.option!.tag })">{{ row.option!.tag }}</span></span>
                <span v-if="row.option!.hint" class="rm__hint">{{ row.option!.hint }}</span>
              </span>
              <span v-if="row.withSetting || row.option!.aside" class="rm__val">{{ row.option!.aside ?? row.setting.name }}</span>
              <Check v-if="row.option!.checked" class="rm__on" :class="{ 'is-after': row.withSetting || row.option!.aside }" aria-hidden="true" />
            </button>
          </template>

          <p v-if="query && !rows.length" class="rm__none">{{ t('chat.run.noMatch') }}</p>
          <p v-if="nextMessageNote" class="rm__none">{{ t('chat.run.nextMessage') }}</p>
          <p v-if="current?.id === 'ask' && !query" class="rm__none">{{ rows.length ? t('chat.run.askHint') : t('chat.run.askNone') }}</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* A floating layer (.pop): raised ground, the one shadow, the composer's corner. */
.rm {
  position: fixed;
  z-index: 80;
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 16px);
  border-radius: var(--radius-lg);
  overflow: hidden;
  cursor: default;
}
.rm.is-up.is-right { --pop-origin: bottom right; }
.rm__step { display: flex; flex-direction: column; min-height: 0; animation: rm-in var(--dur-fast) var(--ease-out); }
.rm__step--back { animation-name: rm-back; }
@keyframes rm-in { from { opacity: 0; transform: translateX(8px); } }
@keyframes rm-back { from { opacity: 0; transform: translateX(-8px); } }
@media (prefers-reduced-motion: reduce) { .rm__step { animation: none; } }
.rm__body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; }

.rm__head, .rm__find {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  height: 30px;
  margin-bottom: var(--space-1);
  padding-bottom: var(--space-1);
  box-sizing: content-box;
  border-bottom: 1px solid var(--line-soft);
  color: var(--fg);
}
.rm__title { font-weight: 600; }
.rm__find { gap: var(--space-2); padding-left: var(--space-2); padding-right: var(--space-2); }
.rm__find svg { width: 14px; height: 14px; flex: none; color: var(--fg-subtle); }
.rm__typed { min-width: 0; overflow: hidden; white-space: pre; text-overflow: ellipsis; }
/* The caret after what was typed. */
.rm__typed::after { content: ''; display: inline-block; width: 1px; height: 1.1em; margin-left: 1px; vertical-align: -0.2em; background: var(--paint-accent); }

.rm__item {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 30px;
  padding: 5px var(--space-2);
  border-radius: var(--radius-sm);
  text-align: left;
  color: var(--fg-muted);
}
.rm__item:hover, .rm__item:focus-visible { background: var(--bg-active); color: var(--fg); outline: none; }
.rm__item.is-disabled { color: var(--fg-faint); }
.rm__item.is-disabled .rm__name, .rm__item.is-disabled .rm__icon { color: var(--fg-faint); }
.rm__icon { width: 14px; height: 14px; flex: none; color: var(--fg-subtle); stroke-width: 1.75; }
.rm__text { flex: 0 1 auto; display: flex; flex-direction: column; min-width: 0; line-height: var(--leading-tight); }
.rm__name { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font-weight: 500; color: var(--fg); }
.rm__hint { margin-top: 2px; font-size: var(--text-xs); color: var(--fg-subtle); }
.rm__val { flex: 0 0 auto; max-width: 50%; margin-left: auto; padding-left: var(--space-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-subtle); }
.rm__go { width: 13px; height: 13px; flex: none; color: var(--fg-faint); }
.rm__on { width: 14px; height: 14px; flex: none; margin-left: auto; stroke-width: 2; color: var(--accent-ink); }
.rm__on.is-after { margin-left: 0; }
.rm__item.is-warn .rm__name, .rm__item.is-warn .rm__icon { color: var(--ripe-waiting-fg); }
.rm__tag {
  flex: none;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-2xs);
  font-weight: 500;
  color: var(--fg-faint);
}
.rm__sep { flex: none; height: 1px; margin: var(--space-1) 0; background: var(--line-soft); }
.rm__none { margin: 0; padding: 6px var(--space-2); font-size: var(--text-sm); color: var(--fg-subtle); }

/* Context: the reading, a bar that fills, what takes the room. */
.cx { padding: var(--space-1) var(--space-2) var(--space-2); }
.cx__top { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); color: var(--fg-subtle); }
.cx__top b { font-size: var(--text-lg); font-weight: 620; color: var(--fg); }
.cx__top b.is-high { color: var(--ripe-running-fg); }
.cx__top b.is-full { color: var(--ripe-error-fg); }
.cx__bar { height: 4px; margin: var(--space-2) 0 var(--space-3); border-radius: var(--radius-pill); background: var(--line); overflow: hidden; }
.cx__bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg-muted); }
.cx__bar.is-high i { background: var(--ripe-running); }
.cx__bar.is-full i { background: var(--ripe-error); }
.cx__rows { display: grid; grid-template-columns: 1fr auto; gap: 5px var(--space-3); margin: 0; }
.cx__rows dt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); }
.cx__rows dt.is-buffer { color: var(--fg-subtle); }
.cx__rows dd { margin: 0; color: var(--fg-subtle); text-align: right; }
.cx__note { margin: var(--space-3) 0 0; font-size: var(--text-xs); line-height: var(--leading-tight); color: var(--fg-subtle); }
.cx__top + .cx__note, .cx__note:first-child { margin-top: var(--space-1); }
</style>
