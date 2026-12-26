<script setup lang="ts">
import { Check, CornerUpLeft, Download, Gauge, KeyRound, MessageSquareShare, Search, Settings2 } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useAgentCalls } from '~/stores/agentCalls'
import { useOverlay } from '~/composables/useOverlay'
import { isEnvPath } from '~/utils/envPath'
import { findModels, manyModels, markWords, modelGroups, type ListedModel } from '~/utils/modelGroups'
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import type { ModelPickerProps } from '~/types/modelPicker'

/**
 * The one place a model is chosen: the composer, the defaults for new chats (Settings, a project, an environment), the
 * Orchestrator's team and Ask Mango all open this. The agents stand on the left, the models of the one in view on the
 * right with what they are for, and under them the effort of the chosen model. Looking at an agent (the pointer rests on
 * it, or the arrows do) picks nothing; a model picked stays open for its effort, and picking it again closes.
 *
 * Typing searches every agent's models. Up and Down move, Left and Right change sides, Escape clears the search, then closes.
 *
 * Teleported to <body> with fixed coordinates over (or under) the control that asked for it. Its size never depends on
 * what it shows, so nothing moves while the agents are compared.
 */
const props = withDefaults(defineProps<ModelPickerProps>(), { effort: null })
const emit = defineEmits<{
  pick: [agent: AgentId, model: string]
  effort: [effort: string | null]
  /** Leave it all to the defaults (`follow`). */
  follow: []
  /** "Ask another agent": write `/ask <agent> ` into the message. */
  ask: [agent: AgentId]
  /** Show the context reading. */
  context: []
  /** Settings were opened from here: what stands over them should go. */
  leave: []
  open: [open: boolean]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const models = useModels()
const providers = useProviders()
const calls = useAgentCalls()

/** What the right side shows: an agent's models, the way back to the defaults, or whom to ask. */
type View = AgentId | 'follow' | 'ask'
const open = ref(false)
const view = ref<View>('claude')
const query = ref('')
/** The search field was asked for; a long list has it from the start. */
const finding = ref(false)
useOverlay(() => open.value)

const searching = computed(() => !!query.value.trim())
const viewed = computed(() => (view.value === 'follow' || view.value === 'ask' ? null : view.value))

/* ---------- the agents ---------- */

/** Why nothing of this agent can run here: its CLI is not on this computer, or no key is saved. */
function missing(id: AgentId): 'install' | 'key' | null {
  const info = ws.agents.find(a => a.id === cliOf(id))
  if (info && !info.installed && !isEnvPath(props.where)) return 'install'
  return isProvider(id) && providers.loaded && !providers.ready(id) ? 'key' : null
}
const missingText = (id: AgentId) => ({ install: t('chat.run.notInstalled'), key: t('chat.picker.noKey') }[missing(id)!])
const cantPick = (id: AgentId) => !!missing(id) || !!props.blocked?.(id)

function listOf(id: AgentId): AgentModel[] {
  const list = props.list?.(id) ?? models.list(id, props.where)
  // A model chosen earlier that the CLI no longer lists still shows as what it is.
  return id === props.agent && props.model && !list.some(m => m.id === props.model)
    ? [...list, { id: props.model, label: models.label(id, props.model, props.where) }]
    : list
}
const groupsOf = (id: AgentId) => modelGroups(id, listOf(id))
const isChosen = (id: AgentId, model: string) => !props.follow?.on && id === props.agent && model === props.model
const levelName = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)

/** Agents whose CLI is being asked for its models. */
const reading = reactive(new Set<AgentId>())
function refresh(id: AgentId) {
  if (missing(id)) return
  const job = props.refresh ? props.refresh(id) : models.refresh(id, props.where)
  if (!job) return
  reading.add(id)
  void job.finally(() => reading.delete(id))
}

/* ---------- the rows ---------- */

interface Row {
  key: string
  name: string
  hint?: string
  /** Quiet words at the end. */
  end?: string
  title?: string
  checked: boolean
  off?: boolean
  mark?: AgentId
  run: () => void
}
interface Section { key: string; head?: string; mark?: AgentId; end?: string; rows: Row[] }

function modelRow(id: AgentId, { model: m, name, provider, vendor, free }: ListedModel, found = false): Row {
  const stands = m.id === 'default' ? props.defaults?.(id) : null
  const hint = stands && stands.model !== 'default'
    ? t('chat.picker.now', { value: [models.label(id, stands.model, props.where), stands.effort && levelName(stands.effort)].filter(Boolean).join(' · ') })
    : m.hint ?? (m.id === 'default' ? t('chat.models.configured', { agent: AGENTS[id].name }) : undefined)
  const checked = isChosen(id, m.id)
  return {
    key: `${id} ${m.id}`,
    name,
    hint,
    end: [vendor, found && provider, free && t('chat.picker.free'), !checked && props.kept?.(id) === m.id && t('chat.picker.kept')].filter(Boolean).join(' · '),
    title: provider ? m.id : hint,
    checked,
    off: cantPick(id),
    run: () => {
      // Its row (and the search field) goes: what it needs has the focus next.
      if (missing(id)) { show(id); void nextTick(toList); return }
      if (checked) close(true)
      else emit('pick', id, m.id)
    },
  }
}

const sections = computed<Section[]>(() => {
  if (searching.value) {
    // The agent in view first: that is where the search began.
    const order = [...new Set([viewed.value ?? props.agent, ...props.agents])].filter(id => props.agents.includes(id))
    return order.map(id => ({
      key: id,
      head: AGENTS[id].name,
      mark: id,
      end: missing(id) ? missingText(id) : props.note?.(id),
      rows: findModels(AGENTS[id].name, groupsOf(id), query.value).map(m => modelRow(id, m, true)),
    })).filter(s => s.rows.length)
  }
  if (view.value === 'follow') {
    return [{ key: 'follow', rows: [{
      key: 'follow', name: t('chat.picker.follow'), hint: props.follow ? t('chat.picker.now', { value: props.follow.now }) : undefined, checked: !!props.follow?.on,
      run: () => { props.follow?.on ? close(true) : emit('follow') },
    }] }]
  }
  if (view.value === 'ask') {
    return [{ key: 'ask', rows: calls.callable(props.where).map(a => ({
      key: `ask ${a.id}`, name: a.name, mark: a.id, checked: false, title: isProvider(a.id) ? t('chat.run.via', { agent: AGENTS.claude.name }) : undefined,
      run: () => { close(); emit('ask', a.id) },
    })) }]
  }
  const id = view.value
  return groupsOf(id).map((g, i) => ({ key: g.head ?? String(i), head: g.head, end: g.head && String(g.models.length), rows: g.models.map(m => modelRow(id, m)) }))
})
const rows = computed(() => sections.value.flatMap(s => s.rows))
/** OpenCode's rows and whom to ask are one line each: there is nothing more to say about them. */
const twoLines = (row: Row) => !!row.hint && !searchedOpenCode(row)
const searchedOpenCode = (row: Row) => row.key.startsWith('opencode ')
/** How many models match, by agent. */
const counts = computed(() => (searching.value ? Object.fromEntries(sections.value.map(s => [s.key, s.rows.length])) as Partial<Record<AgentId, number>> : null))

const heading = computed(() => (searching.value ? t('chat.picker.all')
  : view.value === 'follow' ? t('settings.projects.default')
    : view.value === 'ask' ? t('chat.run.askWhom') : AGENTS[view.value].name))
const under = computed(() => {
  if (searching.value) return rows.value.length ? t('chat.picker.matches', { n: rows.value.length }, rows.value.length) : t('chat.picker.noMatch')
  const id = viewed.value
  if (!id) return ''
  return [
    isProvider(id) && t('chat.run.via', { agent: AGENTS.claude.name }),
    missing(id) ? missingText(id) : props.blocked?.(id) ?? props.note?.(id),
  ].filter(Boolean).join(' · ')
})
const field = computed(() => searching.value || finding.value || (!!viewed.value && manyModels(listOf(viewed.value).length)))
const waits = computed(() => !searching.value && !!viewed.value && reading.has(viewed.value) && rows.value.length < 2)

/* ---------- the effort of the chosen model ---------- */

/** What "Default" stands for where a setting further up decides it. */
const stands = computed(() => (props.model === 'default' ? props.defaults?.(props.agent) ?? null : null))
const ran = computed(() => stands.value?.model ?? props.model)
const efforts = computed(() => models.efforts(props.agent, ran.value, props.where))
/** The level it runs at when none is chosen, when that is known. */
const preset = computed(() => stands.value?.effort ?? models.find(props.agent, ran.value, props.where)?.defaultEffort ?? null)
const level = computed(() => props.effort ?? preset.value)
const levels = computed(() => efforts.value.map(value => ({ value, label: levelName(value) })))
/** The level under the pointer says what it means before it is chosen. */
const looked = ref<string | null>(null)
const effortTitle = computed(() => (props.follow?.on ? t('chat.effort.title') : t('chat.picker.effortFor', {
  model: props.model === 'default' ? t('chat.picker.defaultOf', { agent: AGENTS[props.agent].name }) : models.label(props.agent, props.model, props.where),
})))
const effortHint = computed(() => {
  if (props.follow?.on) return t('chat.picker.effortFollows')
  if (!efforts.value.length) return t('chat.picker.noLevels')
  const l = looked.value ?? level.value
  if (!l) return t('chat.effort.configured', { agent: AGENTS[props.agent].name })
  const hint = EFFORT_LABELS[l] ? t(`chat.effort.hints.${l}`) : levelName(l)
  return l === preset.value ? t('chat.picker.isDefault', { hint }) : hint
})
function setEffort(l: string) {
  const next = l === preset.value ? null : l
  if (next !== props.effort) emit('effort', next)
}
/** The button goes once it is pressed: the levels have the focus then. */
function useDefault() {
  emit('effort', null)
  void nextTick(() => {
    const inputs = panel.value?.querySelectorAll<HTMLInputElement>('.mp__levels input')
    ;([...inputs ?? []].find(i => i.checked) ?? inputs?.[0] ?? list.value)?.focus()
  })
}
function lookAt(e: PointerEvent) {
  looked.value = (e.target as HTMLElement).closest('label')?.querySelector('input')?.value ?? null
}

/* ---------- where it is ---------- */

const uid = useId()
const panel = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const search = ref<{ focus: () => void } | null>(null)
const action = ref<{ $el: HTMLElement } | null>(null)
let anchor: HTMLElement | null = null
const GAP = 4
const MARGIN = 8
const WIDTH = 568
const HEIGHT = 508
const FOOT = 104
/** Less than this and it would be all edges: then it goes over its control instead of beside it. */
const LEAST = 380
const pos = ref<Record<string, string>>({})
const up = ref(true)

/** Over its control where there is room (the composer sits low), else under it; left edges together, or right ones at the window's edge. */
function place() {
  const r = anchor?.getBoundingClientRect()
  if (!r) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const want = Math.min(HEIGHT - (props.noEffort ? FOOT : 0), vh - MARGIN * 2)
  const above = r.top - GAP - MARGIN
  const below = vh - r.bottom - GAP - MARGIN
  up.value = above >= want || above >= below
  const height = Math.min(want, Math.max(up.value ? above : below, Math.min(LEAST, want)))
  const top = up.value ? r.top - GAP - height : r.bottom + GAP
  const width = Math.min(WIDTH, vw - MARGIN * 2)
  const left = r.left + width > vw - MARGIN ? r.right - width : r.left
  pos.value = {
    width: `${width}px`,
    height: `${height}px`,
    left: `${Math.max(MARGIN, Math.min(left, vw - width - MARGIN))}px`,
    top: `${Math.max(MARGIN, Math.min(top, vh - height - MARGIN))}px`,
  }
}

/* ---------- the row the arrows are on ---------- */

const cur = ref<string | null>(null)
const at = computed(() => rows.value.findIndex(r => r.key === cur.value))
const rowId = (i: number) => `${uid}-row-${i}`
const active = computed(() => (at.value >= 0 ? rowId(at.value) : undefined))
function setCur(i: number, scroll = false) {
  cur.value = rows.value[i]?.key ?? null
  if (!scroll) return
  void nextTick(() => {
    if (i <= 0) list.value?.scrollTo({ top: 0 })
    else document.getElementById(rowId(i))?.scrollIntoView({ block: 'nearest' })
  })
}
const home = () => Math.max(0, rows.value.findIndex(r => r.checked))

/* ---------- doing ---------- */

const tabId = (v: View) => `${uid}-tab-${v}`
const tabs = computed<View[]>(() => [...(props.follow ? ['follow' as const] : []), ...props.agents])
/** The one the Tab key reaches: the one in view, or the choice in use while whom to ask is shown. */
const railStop = computed<View>(() => (tabs.value.includes(view.value) ? view.value : props.follow?.on ? 'follow' : props.agent))

/** Puts an agent (or another side) in view; nothing is picked. */
function show(v: View, focusTab = false) {
  if (v !== view.value || query.value || finding.value) {
    view.value = v
    query.value = ''
    finding.value = false
    cur.value = null
    list.value?.scrollTo({ top: 0 })
    if (v === 'ask') void calls.refresh() // who can be asked depends on sign-ins, which may have changed
    else if (v !== 'follow') refresh(v)
  }
  if (focusTab) void nextTick(() => document.getElementById(tabId(v))?.focus())
}
function toList() {
  if (viewed.value && missing(viewed.value) && !searching.value) { action.value ? action.value.$el.focus() : toRail(); return }
  list.value?.focus({ preventScroll: true })
  if (at.value < 0) setCur(home(), true)
}
async function toSearch() {
  finding.value = true
  await nextTick()
  search.value?.focus()
}
function activate(i: number) {
  const row = rows.value[i]
  if (!row) return
  cur.value = row.key
  // An agent that only waits (this chat's own is at work) says so under its name; a missing one shows what it needs.
  if (!row.off || missing(row.key.split(' ')[0] as AgentId)) row.run()
}
/** Every agent is asked for its models at the first search of an opening. */
let asked = false
watch(query, () => {
  if (!open.value) return
  if (searching.value && !asked) { asked = true; props.agents.forEach(refresh) }
  setCur(searching.value ? 0 : -1, true)
})

function close(refocus = false) {
  if (!open.value) return
  clearTimeout(dwell)
  open.value = false
  emit('open', false)
  if (refocus) anchor?.focus()
}
/** The control that opened it closes it. */
function toggle(control: HTMLElement) {
  if (open.value) { close(); return }
  void providers.load()
  anchor = control
  view.value = props.follow?.on ? 'follow' : props.agent
  query.value = ''
  finding.value = asked = false
  looked.value = cur.value = null
  place()
  open.value = true
  emit('open', true)
  if (viewed.value) refresh(viewed.value)
  void nextTick(() => {
    list.value?.focus({ preventScroll: true })
    setCur(home(), true)
  })
}
function openSettings(id?: AgentId) {
  close()
  ws.openSettings('agents', id && (isProvider(id) && missing(id) === 'install' ? cliOf(id) : id))
  emit('leave')
}
defineExpose({ toggle, close })

/* ---------- pointer ---------- */

let dwell: ReturnType<typeof setTimeout> | undefined
let over: View | null = null
let last: { x: number; y: number } | null = null
/** Resting on an agent shows it. On the way to the right side the pointer may cross others: those wait longer. */
function onRail(e: PointerEvent, v: View) {
  const dx = last ? e.clientX - last.x : 0
  const dy = last ? Math.abs(e.clientY - last.y) : 1
  last = { x: e.clientX, y: e.clientY }
  if (v === over || e.pointerType === 'touch') return
  over = v
  clearTimeout(dwell)
  if (!searching.value) dwell = setTimeout(() => show(v, !!(document.activeElement as HTMLElement | null)?.closest('[role="tab"]')), dx > dy * 0.6 ? 280 : 60)
}
function offRail() {
  clearTimeout(dwell)
  over = last = null
}
function pressTab(v: View) {
  clearTimeout(dwell)
  show(v, true)
}

function onDocDown(e: PointerEvent) {
  const to = e.target as Node
  if (!panel.value?.contains(to) && !anchor?.contains(to)) close()
}
/** The chat may scroll under it while its agent writes: it stays by its control, and goes only with it. */
function onViewport(e: Event) {
  if (e.type === 'scroll' && panel.value?.contains(e.target as Node)) return
  // Fields inside lose focus too; only the window's own blur counts.
  if (e.type === 'blur' && e.target !== window) return
  if (e.type === 'blur' || !anchor?.isConnected) close()
  else place()
}
watch(open, (now) => {
  const set = now ? 'addEventListener' : 'removeEventListener'
  document[set]('pointerdown', onDocDown as EventListener, true)
  for (const type of ['scroll', 'resize', 'blur']) window[set](type, onViewport, true)
})
onBeforeUnmount(() => close())

/* ---------- keyboard ---------- */

/** Focus goes round inside while it is open. */
function onTab(e: KeyboardEvent) {
  const all = [...panel.value!.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')]
    .filter(x => x.tabIndex >= 0 && x.offsetParent && !(x instanceof HTMLInputElement && x.type === 'radio' && !x.checked && panel.value!.querySelector('input:checked')))
  const edge = e.shiftKey ? all[0] : all.at(-1)
  const here = document.activeElement
  // The levels are one stop, whichever of them has the focus.
  const isLevel = (x?: Element | null) => x instanceof HTMLInputElement && x.type === 'radio'
  if (here !== edge && !(isLevel(here) && isLevel(edge))) return
  e.preventDefault()
  ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  const here = document.activeElement as HTMLElement
  const k = e.key
  if (k === 'Escape') {
    // Escape here is the picker's; it must not reach the pane, which would stop the agent.
    e.stopPropagation()
    e.preventDefault()
    if (query.value) { query.value = ''; void nextTick(toList) }
    else close(true)
    return
  }
  if (k === 'Tab') { onTab(e); return }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const input = here instanceof HTMLInputElement && here.type !== 'radio'
  if (k.length === 1 && k !== ' ' && !input) {
    // A letter typed anywhere lands in the search.
    e.preventDefault()
    query.value += k
    void toSearch()
    return
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[k]
  const tab = here.closest<HTMLElement>('[role="tab"]')
  const inList = here === list.value || here === panel.value
  const n = rows.value.length
  let done = true
  if (tab) {
    const i = tabs.value.indexOf(railStop.value)
    const to = step ? (i + step + tabs.value.length) % tabs.value.length : k === 'Home' ? 0 : k === 'End' ? tabs.value.length - 1 : -1
    if (to >= 0) show(tabs.value[to]!, true)
    else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') toList()
    else done = false
  } else if (inList || input) {
    if (step && inList && step < 0 && at.value <= 0 && field.value) { setCur(-1); search.value?.focus() }
    else if (step && input && !query.value) toList()
    else if (step) { if (n) setCur(at.value < 0 ? home() : (at.value + step + n) % n, true) }
    else if (k === 'Enter' || (k === ' ' && inList)) activate(at.value)
    else if (k === 'ArrowLeft' && (inList || !query.value)) toRail()
    else if (inList && (k === 'Home' || k === 'End')) setCur(k === 'Home' ? 0 : n - 1, true)
    else if (inList && k === 'Backspace' && query.value) void toSearch()
    else done = false
  } else if (k === 'ArrowLeft' && here === action.value?.$el) toRail()
  else done = false
  if (done) e.preventDefault()
}
function toRail() {
  document.getElementById(tabId(railStop.value))?.focus()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="pop mp"
      :class="{ 'is-up': up }"
      role="dialog"
      :aria-label="t(noEffort ? 'chat.picker.titleModel' : 'chat.picker.title')"
      tabindex="-1"
      data-own-escape
      :style="pos"
      @keydown="onKey"
    >
      <div class="mp__rail">
        <div class="mp__tabs" role="tablist" aria-orientation="vertical" :aria-label="t('chat.picker.agents')" @pointerleave="offRail">
          <button
            v-if="follow"
            :id="tabId('follow')"
            type="button"
            class="m-row"
            role="tab"
            :aria-selected="!searching && view === 'follow'"
            :aria-controls="`${uid}-view`"
            :tabindex="railStop === 'follow' ? 0 : -1"
            :class="{ 'is-none': searching }"
            @pointermove="onRail($event, 'follow')"
            @click="pressTab('follow')"
          >
            <CornerUpLeft aria-hidden="true" /><span class="m-cut">{{ t('settings.projects.default') }}</span>
            <span class="m-row__e"><span v-if="follow.on && !searching" class="mp__on"><Check aria-hidden="true" /><span class="sr-only">{{ t('chat.picker.inUse') }}</span></span></span>
          </button>
          <button
            v-for="id in agents"
            :id="tabId(id)"
            :key="id"
            type="button"
            class="m-row"
            role="tab"
            :class="{ 'is-two': missing(id), 'is-off': missing(id), 'is-none': counts && !counts[id] }"
            :aria-selected="!searching && view === id"
            :aria-controls="`${uid}-view`"
            :tabindex="railStop === id ? 0 : -1"
            @pointermove="onRail($event, id)"
            @click="pressTab(id)"
          >
            <UiAgentIcon :agent="id" />
            <span class="m-row__m"><span class="m-cut mp__name">{{ AGENTS[id].name }}</span><span v-if="missing(id)" class="m-row__s">{{ missingText(id) }}</span></span>
            <span class="m-row__e tabular">
              <template v-if="counts">{{ counts[id] }}</template>
              <span v-else-if="id === agent && !follow?.on" class="mp__on"><Check aria-hidden="true" /><span class="sr-only">{{ t('chat.picker.inUse') }}</span></span>
            </span>
          </button>
        </div>
        <div v-if="asks || context || !noSettings" class="mp__more">
          <button v-if="context" type="button" class="m-row" @click="close(); emit('context')"><Gauge aria-hidden="true" /><span class="m-cut">{{ t('chat.context.name') }}</span><span class="m-row__e tabular">{{ context }}</span></button>
          <button v-if="asks" type="button" class="m-row m-row--end0" :class="{ 'is-on': view === 'ask' && !searching }" :title="t('chat.run.askHint')" @click="show('ask'); toList()"><MessageSquareShare aria-hidden="true" /><span class="m-cut">{{ t('chat.run.ask') }}</span></button>
          <button v-if="!noSettings" type="button" class="m-row m-row--end0" :title="t('chat.run.settingsHint')" @click="openSettings()"><Settings2 aria-hidden="true" /><span class="m-cut">{{ t('chat.run.settings') }}</span></button>
        </div>
      </div>

      <div class="mp__pane">
        <div :id="`${uid}-view`" class="mp__view" role="tabpanel" :aria-labelledby="`${uid}-name`">
          <div class="mp__head">
            <div>
              <h2 :id="`${uid}-name`">{{ heading }}</h2>
              <p class="m-small m-cut" aria-live="polite" :title="under || undefined">{{ under }}</p>
            </div>
            <UiIconButton v-if="!field" :label="t('chat.picker.searchTip')" @click="toSearch"><Search /></UiIconButton>
          </div>
          <UiSearch
            v-if="field"
            ref="search"
            v-model="query"
            class="mp__find"
            :label="t('chat.picker.search')"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            :aria-controls="`${uid}-list`"
            :aria-activedescendant="active"
          />
          <div v-if="viewed && !searching && missing(viewed)" class="mp__say">
            <p>{{ missing(viewed) === 'key' ? t('chat.picker.needsKey') : t('chat.picker.install', { agent: AGENTS[cliOf(viewed)].name }) }}</p>
            <UiButton v-if="!noSettings" ref="action" size="sm" @click="openSettings(viewed)"><component :is="missing(viewed) === 'key' ? KeyRound : Download" aria-hidden="true" />{{ t(missing(viewed) === 'key' ? 'chat.picker.keyGo' : 'chat.picker.installGo') }}</UiButton>
          </div>
          <div
            :id="`${uid}-list`"
            ref="list"
            class="mp__list m-scroll"
            role="listbox"
            :aria-labelledby="`${uid}-name`"
            :aria-activedescendant="active"
            :tabindex="rows.some(r => !r.off) ? 0 : -1"
          >
            <div v-for="s in sections" :key="s.key" :role="s.head ? 'group' : 'presentation'" :aria-label="s.head" class="mp__group">
              <div v-if="s.head" class="pop-head" aria-hidden="true"><UiAgentIcon v-if="s.mark" :agent="s.mark" /><span>{{ s.head }}</span><span class="pop-count">{{ s.end }}</span></div>
              <div
                v-for="row in s.rows"
                :id="rowId(rows.indexOf(row))"
                :key="row.key"
                class="m-row"
                :class="{ 'm-row--flat': !row.mark, 'is-two': twoLines(row), 'is-off': row.off, 'is-cur': row.key === cur }"
                role="option"
                :aria-selected="row.checked"
                :aria-disabled="row.off || undefined"
                :title="row.title"
                @pointermove="cur = row.key"
                @click="activate(rows.indexOf(row))"
              >
                <UiAgentIcon v-if="row.mark" :agent="row.mark" />
                <span class="m-row__m">
                  <span class="m-row__t"><span class="m-cut"><template v-for="(p, i) in markWords(row.name, query)" :key="i"><mark v-if="p.hit">{{ p.s }}</mark><template v-else>{{ p.s }}</template></template></span><span v-if="row.hint && !twoLines(row)" class="mp__side m-cut">{{ row.hint }}</span></span>
                  <span v-if="twoLines(row)" class="m-row__s">{{ row.hint }}</span>
                </span>
                <span class="m-row__e">{{ row.end }}<Check v-if="row.checked" class="mp__on" aria-hidden="true" /></span>
              </div>
            </div>
            <p v-if="waits" class="mp__note" role="status">{{ t('chat.picker.reading') }}</p>
            <p v-if="view === 'ask' && !searching" class="mp__note">{{ t(rows.length ? 'chat.run.askHint' : 'chat.run.askNone') }}</p>
            <div v-if="searching && !rows.length" class="mp__say">
              <p>{{ t('chat.picker.nothing', { query: query.trim() }) }}</p>
              <UiButton size="sm" @click="query = ''; toSearch()">{{ t('chat.picker.clear') }}</UiButton>
            </div>
          </div>
        </div>

        <div v-if="!noEffort" class="mp__foot" @pointerover="lookAt" @pointerleave="looked = null">
          <div class="mp__what">
            <span :id="`${uid}-effort`" class="m-cut">{{ effortTitle }}</span>
            <UiButton v-if="effort && efforts.length && !follow?.on" variant="ghost" size="sm" class="m-small" @click="useDefault">{{ t('chat.effort.useDefault') }}</UiButton>
          </div>
          <UiSegmented
            v-if="efforts.length && !follow?.on"
            class="mp__levels"
            :class="{ 'is-many': efforts.length > 5 }"
            :model-value="level ?? ''"
            :options="levels"
            :labelledby="`${uid}-effort`"
            :describedby="`${uid}-hint`"
            @update:model-value="setEffort"
          />
          <p :id="`${uid}-hint`" class="m-small">{{ effortHint }}</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.mp { position: fixed; z-index: 80; display: grid; grid-template-columns: 200px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); padding: 0; overflow: hidden; cursor: default; }

/* Left: the agents, and apart from them what is no choice of a model. */
.mp__rail { display: flex; flex-direction: column; min-height: 0; padding: 5px 7px 8px 8px; border-right: 1px solid var(--line-soft); }
.mp__tabs { display: grid; flex: 0 1 auto; gap: 2px; min-height: 0; overflow-y: auto; }
.mp__tabs .m-row { min-height: var(--h-ctl); }
.mp__tabs .m-row.is-two { min-height: var(--h-two); }
.mp__tabs .m-row > .agent-icon { color: var(--fg); }
.mp__tabs .m-row[aria-selected='false']:not(.is-none):hover { background: none; }
.mp__tabs .m-row[aria-selected='true']:hover { background: var(--bg-active); }
.mp__tabs .m-row:is(.is-off, .is-none), .mp__tabs .m-row:is(.is-off, .is-none) > .agent-icon { color: var(--fg-subtle); }
.mp__tabs .m-row.is-off[aria-selected='true'] { color: var(--fg-muted); }
.mp__name { display: block; }
.mp__on { display: grid; color: var(--accent-ink); }
.mp__on svg { width: 16px; height: 16px; stroke-width: 1.75; }
.mp__more { display: grid; flex: none; margin-top: auto; padding-top: 7px; border-top: 1px solid var(--line-soft); }

/* Right: the agent in view, its models, and the effort of the chosen one. */
.mp__pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.mp__view { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.mp__head { display: flex; align-items: center; gap: 8px; flex: none; height: 56px; padding: 0 16px; border-bottom: 1px solid var(--line-soft); }
.mp__head > div { flex: 1; min-width: 0; }
.mp__head h2 { margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.mp__head p { margin: 0; color: var(--fg-muted); }
.mp__head .icon-btn { margin-right: -6px; }
.mp__find { flex: none; width: auto; margin: 8px 8px 0; }
.mp__list { flex: 1; padding: 0 0 8px 8px; }
/* The space over the first row scrolls away, so a heading that stays on top has nothing over it. */
.mp__list::before { content: ''; display: block; height: 8px; }
.mp__list:focus-visible { outline: 0; }
.mp__list .m-row { color: var(--fg); scroll-margin: 28px 0 8px; }
.mp__list .m-row, .mp__list .m-row[aria-selected='true'] { background: none; }
.mp__list .m-row.is-two { align-items: center; }
.mp__list .m-row.is-cur { background: var(--bg-active); }
.mp__list:focus-visible .is-cur { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.mp__list .m-row.is-cur :is(.m-row__s, .m-row__e, .mp__side) { color: var(--fg-muted); }
.mp__list .m-row.is-off { color: var(--fg-subtle); }
.mp__list .m-row.is-off.is-cur { color: var(--fg-muted); }
.mp__list .m-row .m-row__e > .mp__on { color: var(--accent-ink); }
.mp__list mark { color: inherit; background: none; font-weight: var(--strong); }
.mp__side { color: var(--fg-subtle); font-size: var(--text-xs); }
.mp__list .pop-head { position: sticky; top: 0; z-index: 1; background: var(--bg-raised); }
.mp__list .pop-head .pop-count { margin-left: auto; }
.mp__list .pop-head .agent-icon { width: 14px; height: 14px; }
.mp__group + .mp__group { margin-top: 8px; }
.mp__group:not([aria-label]) + .mp__group:not([aria-label]) { padding-top: 7px; border-top: 1px solid var(--line-soft); }
.mp__say { padding: 12px 16px 4px; }
.mp__list .mp__say { padding: 4px 8px; }
.mp__say p { margin: 0 0 8px; color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
.mp__note { margin: 0; padding: 8px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }

.mp__foot { flex: none; height: 104px; padding: 9px 8px 0; border-top: 1px solid var(--line-soft); }
.mp__what { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 20px; margin-bottom: 4px; padding: 0 8px; }
.mp__what .btn { height: 24px; margin-right: -7px; }
.mp__foot > p { margin: 4px 0 0; padding: 0 8px; color: var(--fg-muted); }
/* As wide as their words: five levels do not fit in equal parts. */
.mp__levels :deep(.seg__opt) { flex: 1 1 auto; min-width: 0; }
.mp__levels :deep(.seg__face) { min-width: 0; padding: 0 5px; }
.mp__levels.is-many :deep(.seg__face) { padding: 0 2px; font-size: var(--text-xs); }
</style>
