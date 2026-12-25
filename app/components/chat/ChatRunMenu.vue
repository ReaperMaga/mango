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
export type RunMenuFrom = 'model' | 'effort' | 'mode' | 'context'
</script>

<script setup lang="ts">
import { ArrowLeft, Check, ChevronRight, Search } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useAgentCalls } from '~/stores/agentCalls'
import { useOverlay } from '~/composables/useOverlay'
import { isEnvPath } from '~/utils/envPath'
import { contextPart } from '~/utils/chatTexts'
import { listedModels, manyModels, type ListedModel } from '~/utils/modelGroups'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId, type AgentModel, type ContextUsage } from '~/types/chat'

/**
 * How the chat runs: one small menu for each of the composer's buttons. Model lists the agent's models, the other
 * agents (each a step to its own models) and "Ask another agent"; Effort is a slider; Permissions four choices;
 * Context the reading, what takes the room, and Compact.
 *
 * Typing in the model menu searches every agent's models (a long list shows the field for it from the start);
 * Backspace edits the search. Escape clears it, then goes back a step, then closes. Arrows move, Right or Enter steps in, Left steps back.
 *
 * Teleported to <body> with fixed coordinates, over the button that asked for it: left edges together (right
 * edges for Context, which sits at the composer's right).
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
  /** The context window at its last reading (null: none yet). */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
  /** Buttons a narrow composer has no room for: the model menu leads to them. */
  hidden?: RunMenuFrom[]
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
const others = computed(() => providers.offered(where.value, props.agent).filter(id => id !== props.agent))
/** A remote project runs the CLI in its instance: whether it is installed here does not matter. A provider runs Claude Code. */
function missing(id: AgentId) {
  const info = ws.agents.find(a => a.id === cliOf(id))
  return !!info && !info.installed && !isEnvPath(where.value)
}
/** What picking another agent means for this chat, when that needs saying. */
function switchNotes(id: AgentId): string[] {
  const other = AGENTS[id].name
  return [
    missing(id) ? t('chat.run.notInstalled') : '',
    isProvider(id) ? t('chat.run.via', { agent: AGENTS.claude.name }) : '',
    props.busy ? t('chat.run.stopToSwitch', { agent: AGENTS[props.agent].name, other }) : props.started ? t('chat.run.newConversation') : '',
  ].filter(Boolean)
}

/* ---------- where the menu is ---------- */

const from = ref<RunMenuFrom | null>(null)
useOverlay(() => !!from.value)
/** The model menu's step: an agent's models, whom to ask, or the first list (null). */
const step = ref<AgentId | 'ask' | null>(null)
const query = ref('')
const q = computed(() => query.value.trim().toLowerCase())

/* ---------- rows ---------- */

interface Row {
  key: string
  label: string
  hint?: string
  /** A quiet word at the end. */
  aside?: string
  title?: string
  /** One of a set; undefined: an action. */
  checked?: boolean
  disabled?: boolean
  /** Opens a step. */
  into?: boolean
  /** A divider, and maybe a heading, before it. */
  sep?: boolean
  head?: string
  run: () => void
}

function modelRow(id: AgentId, { model: m, name, provider, head }: ListedModel, sep = false): Row {
  const hint = m.hint ?? (m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[id].name }) : undefined)
  return {
    key: `m:${id}:${m.id}`,
    label: name,
    title: hint ?? (provider ? m.id : undefined),
    checked: id === props.agent && props.model === m.id,
    // Another agent can't be picked while this chat's agent runs.
    disabled: id !== props.agent && !!props.busy,
    sep,
    head,
    run: () => { if (id !== props.agent || m.id !== props.model) emit('pick', id, m.id); close(true) },
  }
}
/** An agent's models; Claude Code's pinned versions are set apart, OpenCode's stand under their providers. */
function modelRows(id: AgentId): Row[] {
  const list = listedModels(id, models.list(id, where.value))
  const firstApart = id === 'claude' ? list.findIndex(m => m.model.id.startsWith('claude-')) : -1
  return list.map((m, i) => modelRow(id, m, i > 0 && i === firstApart))
}
/** Whose model a search result is, where the row does not say it: another agent, and OpenCode's provider. */
function ownerOf(id: AgentId, provider?: string): string | undefined {
  const agent = id === props.agent ? '' : AGENTS[id].name
  return provider?.startsWith(agent) ? provider : [agent, provider].filter(Boolean).join(' · ') || undefined
}
const levelName = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)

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
  if (from.value === 'effort') {
    const agent = AGENTS[props.agent].name
    return [{
      key: 'e:default',
      label: t('chat.effort.useDefault'),
      aside: props.fallbackEffort ? levelName(props.fallbackEffort) : undefined,
      title: t('chat.effort.configured', { agent }),
      checked: !props.effort,
      sep: true,
      run: () => { if (props.effort) emit('update:effort', null) },
    }]
  }
  if (from.value === 'context') {
    return props.context
      ? [{ key: 'compact', label: t('chat.context.compactName'), hint: props.busy ? t('chat.context.compactWait') : t('chat.context.compactHint'), disabled: props.busy, sep: true, run: () => { emit('compact'); close(true) } }]
      : []
  }
  // The model menu.
  if (q.value) {
    return [props.agent, ...others.value].flatMap(id => listedModels(id, models.list(id, where.value))
      .filter(m => [m.name, m.model.id, m.provider, AGENTS[id].name].some(s => s?.toLowerCase().includes(q.value)))
      .map(m => ({ ...modelRow(id, m), aside: ownerOf(id, m.provider) })))
  }
  if (step.value === 'ask') {
    return calls.callable(where.value).map(a => ({
      key: `k:${a.id}`,
      label: a.name,
      title: isProvider(a.id) ? t('chat.run.via', { agent: AGENTS.claude.name }) : undefined,
      run: () => { close(); emit('ask', a.id) },
    }))
  }
  if (step.value) return modelRows(step.value)
  return [
    ...modelRows(props.agent),
    ...others.value.map((id, i) => ({
      key: `a:${id}`,
      label: AGENTS[id].name,
      aside: missing(id) ? t('chat.run.notInstalled') : undefined,
      title: switchNotes(id).join('\n') || undefined,
      into: true,
      sep: i === 0,
      head: i === 0 ? t('chat.run.others') : undefined,
      run: () => enter(id),
    })),
    ...(props.hidden ?? []).map((id, i) => ({
      key: `f:${id}`,
      label: id === 'effort' ? t('chat.effort.title') : t('chat.context.name'),
      aside: id === 'effort' ? levelText.value : contextTotal.value,
      into: true,
      sep: i === 0,
      run: () => { from.value = id; place(); go(null, id === 'effort' ? 'level' : undefined) },
    })),
    { key: 'ask', label: t('chat.run.ask'), title: t('chat.run.askHint'), sep: true, run: () => enter('ask') },
    { key: 'settings', label: t('chat.run.settings'), title: t('chat.run.settingsHint'), run: () => { close(); ws.openSettings('agents') } },
  ]
})

/** The search field shows once something is typed, and from the start over a list too long to read through. */
const searching = computed(() => !!query.value
  || (from.value === 'model' && step.value !== 'ask' && manyModels(models.list(step.value ?? props.agent, where.value).length)))

const title = computed(() => ({
  model: !step.value ? AGENTS[props.agent].name : step.value === 'ask' ? t('chat.run.askWhom') : AGENTS[step.value].name,
  effort: t('chat.effort.title'),
  mode: t('chat.run.permissions'),
  context: t('chat.context.name'),
}[from.value ?? 'model']))

/** What is said under the rows: what a pick means, or that it waits for the next message. */
const notes = computed<string[]>(() => {
  if (from.value === 'context') return []
  if (q.value) return rows.value.length ? [] : [t('chat.run.noMatch')]
  if (step.value === 'ask') return [rows.value.length ? t('chat.run.askHint') : t('chat.run.askNone')]
  if (from.value === 'model' && step.value) return switchNotes(step.value)
  return props.busy ? [t('chat.run.nextMessage')] : []
})

/* ---------- the effort slider ---------- */

/** The level the chat runs at: the chosen one, else the CLI's default; "Default" until the CLI says. */
const level = computed(() => props.effort ?? props.fallbackEffort)
const levelAt = computed(() => (level.value ? props.efforts.indexOf(level.value) : -1))
const levelText = computed(() => (level.value ? levelName(level.value) : t('chat.effort.default')))
function setLevel(i: number) {
  const next = props.efforts[Math.max(0, Math.min(props.efforts.length - 1, i))]
  if (next && next !== props.effort) emit('update:effort', next)
}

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
/** Taller than this a list is searched, not looked through. */
const MAX_HEIGHT = 420
const WIDTHS: Record<RunMenuFrom, number> = { model: 304, effort: 264, mode: 304, context: 304 }
const pos = ref<Record<string, string>>({})
const up = ref(true)
/** While a search leaves fewer rows, a menu that opens upwards keeps its height, so the field stays where it is. */
const held = ref(0)

/** Over its button (the composer sits low), held by the edge next to it, so a step of another size grows away from it. */
function place() {
  const r = anchor?.getBoundingClientRect()
  if (!r || !from.value) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = WIDTHS[from.value]
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  up.value = above >= 240 || above >= below
  const left = from.value === 'context' ? r.right - width : r.left
  pos.value = {
    width: `${width}px`,
    left: `${Math.max(MARGIN, Math.min(left, vw - width - MARGIN))}px`,
    maxHeight: `${Math.min(MAX_HEIGHT, up.value ? above : below)}px`,
    ...(up.value ? { bottom: `${vh - r.top + GAP}px` } : { top: `${r.bottom + GAP}px` }),
  }
}

/* ---------- focus: the rows are buttons, and the one with the keyboard has real focus ---------- */

const items = (): HTMLElement[] => [...(menu.value?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
/** A step change is under way: it says where focus goes, so the search's own "first result" stays out of it. */
let moving = false
async function focusRow(key?: string) {
  await nextTick()
  moving = false
  const all = items()
  ;(all.find(x => x.dataset.row === (key ?? rows.value.find(r => r.checked)?.key)) ?? all[0] ?? menu.value)?.focus({ preventScroll: !key && !rows.value.some(r => r.checked) })
}

function go(to: AgentId | 'ask' | null, focus?: string) {
  moving = true
  query.value = ''
  step.value = to
  void focusRow(focus)
}
function enter(id: AgentId | 'ask') {
  // Who can be asked depends on sign-ins, which may have changed.
  if (id === 'ask') void calls.refresh()
  else void models.refresh(id, where.value)
  go(id)
}
const goBack = () => go(null, step.value === 'ask' ? 'ask' : `a:${step.value}`)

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
  go(null, at === 'effort' ? 'level' : undefined)
}

watch(query, (now, before) => {
  // Read before the rows change.
  if (!now) held.value = 0
  else if (!before && up.value) held.value = menu.value?.offsetHeight ?? 0
  if (!from.value || moving) return
  // The first search of an opening asks each other agent for its models, once.
  if (now && !before) for (const id of others.value) void models.refresh(id, where.value)
  // A search starts on its first result.
  void nextTick(() => (items()[0] ?? menu.value)?.focus())
})

function activate(row: Row) {
  if (!row.disabled) row.run()
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const all = items()
  const here = document.activeElement as HTMLElement
  const i = all.indexOf(here)
  const move = (to: number) => all[(to + all.length) % all.length]?.focus()
  const slider = here?.dataset.row === 'level'
  if (slider && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) setLevel(levelAt.value + (e.key === 'ArrowRight' ? 1 : -1))
  else if (slider && e.key === 'Home') setLevel(0)
  else if (slider && e.key === 'End') setLevel(props.efforts.length - 1)
  else if (slider && e.key === 'Enter') close(true)
  else if (e.key === 'ArrowDown') move(i + 1)
  else if (e.key === 'ArrowUp') move(i < 0 ? -1 : i - 1)
  else if (e.key === 'Home') move(0)
  else if (e.key === 'End') move(-1)
  else if (e.key === 'ArrowRight' && !query.value && here?.dataset.into) here.click()
  else if (e.key === 'ArrowLeft' && step.value && !query.value) goBack()
  else if (e.key === 'Escape') {
    // Escape here is the menu's; it must not reach the pane, which would stop the agent.
    e.stopPropagation()
    if (query.value) query.value = ''
    else if (step.value) goBack()
    else close(true)
  }
  else if (e.key === 'Tab') close(true)
  else if (from.value === 'model' && e.key === 'Backspace' && query.value) query.value = query.value.slice(0, -1)
  else if (from.value === 'model' && step.value !== 'ask' && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key !== ' ' || query.value)) query.value += e.key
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
      :role="from === 'effort' || from === 'context' ? 'dialog' : 'menu'"
      :aria-label="title"
      tabindex="-1"
      :style="{ ...pos, minHeight: held ? `${held}px` : undefined }"
      @keydown="onKey"
    >
      <button v-if="step && !query" type="button" class="pop-head pop-head--fold" tabindex="-1" :title="t('chat.run.back')" @click="goBack"><ArrowLeft aria-hidden="true" />{{ title }}</button>
      <div v-else-if="from !== 'mode' && !query" class="pop-head">
        <span class="m-grow">{{ title }}</span>
        <span v-if="from === 'effort'" class="rm__now">{{ levelText }}</span>
        <span v-else-if="from === 'context'" class="rm__now tabular" :class="tone">{{ contextTotal }}</span>
      </div>

      <!-- What is typed: the rows have the keyboard, and every letter goes here. -->
      <div v-if="searching" class="m-box pop-search" aria-live="polite">
        <Search aria-hidden="true" /><span class="m-box__v" :class="query ? 'rm__typed' : 'is-empty'">{{ query || t('chat.run.search') }}</span>
      </div>

      <div class="rm__body">
        <template v-if="from === 'effort'">
          <div
            class="rm__levels"
            role="slider"
            tabindex="-1"
            data-row="level"
            :aria-label="title"
            aria-valuemin="0"
            :aria-valuemax="efforts.length - 1"
            :aria-valuenow="Math.max(0, levelAt)"
            :aria-valuetext="levelText"
          >
            <button
              v-for="(l, i) in efforts"
              :key="l"
              type="button"
              tabindex="-1"
              :class="{ 'is-now': i === levelAt }"
              :aria-label="levelName(l)"
              :title="EFFORT_LABELS[l] ? `${levelName(l)}: ${t(`chat.effort.hints.${l}`)}` : l"
              @click="setLevel(i)"
            />
          </div>
          <p class="rm__ends"><span>{{ t('chat.effort.faster') }}</span><span>{{ t('chat.effort.longer') }}</span></p>
        </template>

        <template v-if="from === 'context'">
          <div v-if="context?.max" class="rm__bar" :class="tone" aria-hidden="true"><i :style="{ width: `${Math.max(pct ?? 0, 1)}%` }" /></div>
          <div v-for="r in contextRows" :key="r.id" class="m-kv tabular"><span>{{ r.label }}</span><span>{{ r.tokens }}</span></div>
          <p class="rm__note">{{ contextNote }}</p>
        </template>

        <template v-for="(row, i) in rows" :key="row.key">
          <div v-if="row.sep && !query" class="pop-sep" role="separator" />
          <div v-if="row.head && !query" class="pop-head" role="presentation">{{ row.head }}</div>
          <button
            type="button"
            class="pop-row"
            :class="{ 'is-two': row.hint, 'is-disabled': row.disabled }"
            :role="from === 'effort' || from === 'context' ? undefined : row.checked === undefined ? 'menuitem' : 'menuitemradio'"
            :aria-checked="row.checked === undefined || from === 'effort' ? undefined : row.checked"
            :aria-pressed="from === 'effort' ? row.checked : undefined"
            :aria-haspopup="row.into ? 'menu' : undefined"
            :aria-disabled="row.disabled || undefined"
            :title="row.title"
            tabindex="-1"
            :data-row="row.key"
            :data-into="row.into || undefined"
            @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
            @click="activate(row)"
          >
            <span class="pop-label">{{ row.label }}<span v-if="row.hint" class="rm__hint">{{ row.hint }}</span></span>
            <span v-if="row.aside" class="pop-aside">{{ row.aside }}</span>
            <span v-if="row.checked" class="pop-check"><Check aria-hidden="true" /></span>
            <span v-else-if="row.into" class="pop-ic"><ChevronRight aria-hidden="true" /></span>
          </button>
        </template>

        <p v-for="n in notes" :key="n" class="rm__note">{{ n }}</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.rm { position: fixed; z-index: 80; display: flex; flex-direction: column; max-width: calc(100vw - 16px); overflow: hidden; cursor: default; }
/* The heading and the search keep their height; only the rows scroll. */
.rm > :is(.pop-head, .pop-search) { flex: none; }
.rm__body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.rm .pop-row:focus { background: var(--bg-active); outline: 0; }
.rm .pop-row:focus :is(.rm__hint, .pop-aside, .pop-ic) { color: var(--fg-muted); }
.pop-row.is-two { min-height: var(--h-two); padding: 6px 8px; align-items: flex-start; }
.pop-row.is-two .pop-check { height: 20px; }
.rm__hint { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: normal; }
.rm__now { font-weight: 400; color: var(--fg); }
.rm__now.is-run { color: var(--ripe-running-fg); }
.rm__now.is-fail { color: var(--ripe-error-fg); }
.rm__note { margin: 0; padding: 8px 8px 4px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
/* The caret after what was typed. */
.rm__typed::after { content: ''; display: inline-block; width: 1px; height: 16px; margin-left: 1px; vertical-align: -3px; background: var(--focus-ring); }

/* Effort: a dot for each level on one line, the current one larger. */
.rm__levels { position: relative; display: flex; justify-content: space-between; margin: 4px 23px; border-radius: var(--radius-sm); outline-offset: 2px; }
.rm__levels:not(:focus-visible) { outline: 0; }
.rm__levels::before { content: ''; position: absolute; left: 14px; right: 14px; top: 13px; height: 2px; background: var(--line-strong); }
.rm__levels button { position: relative; display: grid; place-items: center; width: 28px; height: 28px; }
.rm__levels button::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--line-strong); }
.rm__levels button:hover::before { background: var(--fg-muted); }
.rm__levels button.is-now::before { width: 16px; height: 16px; background: var(--paint-accent); }
.rm__ends { display: flex; justify-content: space-between; margin: 0; padding: 4px 8px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }

.rm__bar { height: 4px; margin: 4px 8px 12px; border-radius: var(--radius-xs); background: var(--line); overflow: hidden; }
.rm__bar i { display: block; height: 100%; background: var(--fg-muted); }
.rm__bar.is-run i { background: var(--ripe-running); }
.rm__bar.is-fail i { background: var(--ripe-error); }
</style>
