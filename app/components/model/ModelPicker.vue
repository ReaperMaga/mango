<script setup lang="ts">
import { CornerUpLeft } from 'lucide-vue-next'
import ModelMenu from './ModelMenu.vue'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useOverlay } from '~/composables/useOverlay'
import { isEnvPath } from '~/utils/envPath'
import { atControl, atRow, besideMenu, opensUp, roomAt, type Box, type MenuGroup, type MenuRow } from '~/utils/menuLayout'
import { pointerPath } from '~/utils/menuPointer'
import { typeAhead } from '~/utils/menuTyping'
import { manyModels, modelGroups, modelMatches, type ListedModel } from '~/utils/modelGroups'
import { effortName } from '~/utils/effort'
import { AGENTS, cliOf, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import type { ModelPickerProps } from '~/types/modelPicker'

/**
 * The one place a model is chosen: the composer, the defaults for new chats (Settings, a project, an environment), the
 * Orchestrator and Ask Mango all open this. It is a plain menu of agents, and beside it the menu of one agent's models:
 * of the agent in use at first, then of whichever is pointed at. Looking at an agent picks nothing.
 *
 * One of the two menus is in front: it has the marked row and takes the keys. Up and Down move, Right goes into the models
 * and Left back, Enter chooses, letters go to the search field (or to the row that begins with them), Escape clears the
 * search, then closes.
 *
 * Both are teleported to <body> with fixed coordinates. They grow away from the control and never change sides while open.
 */
const props = defineProps<ModelPickerProps>()
const emit = defineEmits<{
  pick: [agent: AgentId, model: string]
  /** Leave it all to the defaults (`follow`). */
  follow: []
  /** A row was chosen, also the one in use already; `keys`: with the keys (as UiMenu's). The focus is back by then. */
  chosen: [keys: boolean]
  /** Settings were opened from here: what stands over them should go. */
  leave: []
  open: [open: boolean]
}>()

const { t } = useI18n()
const ws = useWorkspace()
const models = useModels()
const providers = useProviders()

const open = ref(false)
useOverlay(() => open.value)

/* ---------- the agents ---------- */

const FOLLOW = 'follow'
/** Why nothing of this agent can run here: its CLI is not on this computer, or no key is saved. */
function missing(id: AgentId): 'install' | 'key' | null {
  const info = ws.agents.find(a => a.id === cliOf(id))
  if (info && !info.installed && !isEnvPath(props.where)) return 'install'
  return isProvider(id) && providers.loaded && !providers.ready(id) ? 'key' : null
}

function agentRow(id: AgentId): MenuRow {
  const current = !props.follow?.on && id === props.agent
  const row = { id, name: AGENTS[id].name, agent: id, current, title: isProvider(id) ? t('chat.run.via', { agent: AGENTS.claude.name }) : undefined }
  const why = missing(id)
  if (!why) return { ...row, aside: current ? models.name(id, props.model, props.where) : undefined, opens: true }
  if (props.noSettings) return { ...row, aside: t(why === 'install' ? 'chat.run.notInstalled' : 'agents.providers.noKey'), disabled: true }
  return { ...row, aside: t(`chat.picker.${why}`), run: () => openSettings(id, why) }
}
const agentRows = computed<MenuRow[]>(() => {
  if (!open.value) return []
  const { follow } = props
  return [
    ...(follow ? [{
      id: FOLLOW, icon: CornerUpLeft, name: follow.name ?? t('settings.projects.default'), hint: t('chat.picker.now', { value: follow.now }),
      checked: follow.on, run: () => { if (!follow.on) emit('follow') },
    }] : []),
    ...props.agents.map(agentRow),
  ]
})
const agentGroups = computed<MenuGroup[]>(() => [{ rows: agentRows.value }])
function openSettings(id: AgentId, why: 'install' | 'key') {
  ws.openSettings('agents', why === 'install' ? cliOf(id) : id)
  emit('leave')
}

/* ---------- the models of one agent ---------- */

/** `byItself`: the model the agent runs when none is chosen, whose row says "Default" where that has no row of its own. */
interface ModelRow extends MenuRow { listed: ListedModel; byItself: boolean }

/** The agent whose models are open. */
const shown = ref<AgentId | null>(null)
const query = ref('')

function listOf(id: AgentId): AgentModel[] {
  const list = props.list?.(id) ?? models.list(id, props.where)
  // A model chosen earlier that the CLI no longer lists still shows as what it is.
  return id === props.agent && props.model && !list.some(m => m.id === props.model)
    ? [...list, { id: props.model, label: models.label(id, props.model, props.where) }]
    : list
}
/** What the agent's "Default" is now: as a setting further up decides it, else what the CLI runs by itself, when it said so. */
function defaultHint(id: AgentId, m: AgentModel): string {
  const set = props.defaults?.(id)
  const model = set && set.model !== 'default' ? set.model : m.runs
  if (!model) return m.hint ?? t('chat.models.configured', { agent: AGENTS[id].name })
  return t('chat.picker.now', { value: [models.label(id, model, props.where), set?.effort && effortName(set.effort)].filter(Boolean).join(' · ') })
}
function modelRows(id: AgentId): Array<{ head?: string; rows: ModelRow[] }> {
  const list = listOf(id)
  const own = list.find(m => m.id === 'default')
  // Known: "Default" is no row of its own, the model it runs says so.
  const runs = !props.ownDefault && list.some(m => m.id === own?.runs) ? own?.runs : undefined
  const disabled = !!props.blocked?.(id)
  const inUse = (model: string) => !props.follow?.on && id === props.agent && props.model === model
  const row = (listed: ListedModel, older?: boolean): ModelRow => {
    const { model: m, name, provider, vendor, free } = listed
    const byItself = m.id === runs
    const hint = m.id === 'default' ? defaultHint(id, m) : m.hint
    const chosen = inUse(m.id)
    const checked = chosen || (byItself && inUse('default'))
    return {
      id: m.id, name, listed, byItself, checked, disabled,
      // Its provider's heading stands over the others only. That row has a second line, so "Free" leaves the first to the name.
      hint: provider ? (byItself ? [provider, free && t('chat.picker.free')].filter(Boolean).join(' · ') : undefined) : older ? undefined : hint,
      aside: [vendor, free && !byItself && t('chat.picker.free'), props.kept?.(id) === m.id && !checked && t('chat.picker.kept'), byItself && t('chat.models.default')].filter(Boolean).join(' · '),
      // Only what the row does not say, and the whole name of a model that has nothing but its id: a long one is cut.
      title: provider || !hint ? m.id : older ? hint : undefined,
      // Chosen already: nothing to say, and whoever listens would start the effort over.
      run: () => { if (!chosen) emit('pick', id, m.id) },
    }
  }
  return modelGroups(id, runs ? list.filter(m => m !== own) : list, runs)
    .map(g => ({ head: g.older ? t('chat.picker.older') : g.head, rows: g.models.map(m => row(m, g.older)) }))
}
const groups = computed(() => (open.value && shown.value ? modelRows(shown.value) : []))
const found = computed(() => groups.value.map(g => ({ ...g, rows: g.rows.filter(r => modelMatches(r.listed, query.value)) })).filter(g => g.rows.length))
const modelsFound = computed(() => found.value.flatMap(g => g.rows))
const count = computed(() => groups.value.reduce((n, g) => n + g.rows.filter(r => r.id !== 'default').length, 0))
const search = computed(() => (manyModels(count.value) ? t('chat.picker.search', { n: count.value }) : undefined))

/** Agents whose CLI is being asked for its models. */
const reading = reactive(new Set<AgentId>())
function refresh(id: AgentId) {
  const job = props.refresh ? props.refresh(id) : models.refresh(id, props.where, true)
  if (!job) return
  reading.add(id)
  void job.finally(() => reading.delete(id))
}
const note = computed(() => {
  const id = shown.value
  if (!id) return undefined
  return props.blocked?.(id) ?? (reading.has(id) && !count.value ? t('chat.picker.reading') : props.note?.(id))
})

/* ---------- which menus are open, and which is in front ---------- */

const AGENTS_WIDTH = 264
const MODELS_WIDTH = 304

const agentMenu = ref<InstanceType<typeof ModelMenu> | null>(null)
const modelMenu = ref<InstanceType<typeof ModelMenu> | null>(null)
const front = ref<'agents' | 'models'>('agents')
const agentMark = ref<string | null>(null)
const modelMark = ref<string | null>(null)
/** The models came in with the agents. */
const isFirst = ref(false)
let anchor: HTMLElement | null = null
/** What gets the focus back. */
let origin: HTMLElement | null = null

/** The row that opened the models stays marked, quieter while they are in front. */
function bringFront(menu: 'agents' | 'models') {
  front.value = menu
  if (menu === 'agents') modelMark.value = null
  else agentMark.value = shown.value
}
/** The one in use, or the first. */
const chosen = (rows: MenuRow[]) => (rows.find(r => r.checked || r.current) ?? rows[0])?.id ?? null

/** The control that opened it closes it. */
async function toggle(control: HTMLElement) {
  if (open.value) { leave(document.activeElement === control ? control : origin); return }
  void providers.load()
  anchor = control
  const here = document.activeElement
  origin = here instanceof HTMLElement && here !== document.body ? here : control
  open.value = true
  emit('open', true)
  front.value = 'agents'
  agentMark.value = chosen(agentRows.value)
  await nextTick()
  if (!open.value) return
  place()
  agentMenu.value?.focus()
  // Another model of the same agent is what is wanted most: its models are there from the start.
  const current = agentRows.value.find(r => r.current)
  isFirst.value = !!current?.opens && hasRoom()
  if (isFirst.value) await enterModels(current!.id as AgentId)
}
function close() {
  if (!open.value) return
  rest()
  open.value = false
  shown.value = drawn = wanted = null
  query.value = ''
  agentsAt.value = modelsAt.value = up.value = null
  emit('open', false)
}
function leave(to = origin) {
  close()
  ;(to?.isConnected ? to : anchor)?.focus({ preventScroll: true })
}
defineExpose({ toggle, close })
onBeforeUnmount(close)

/** The agent whose models are drawn and in their place. */
let drawn: AgentId | null = null
async function showModels(id: AgentId) {
  if (shown.value === id) return
  closeModels()
  shown.value = id
  refresh(id)
  await nextTick()
  if (shown.value !== id) return
  place()
  await nextTick()
  if (shown.value !== id) return
  modelMenu.value?.show(modelsFound.value.find(r => r.checked)?.id)
  drawn = id
}
function closeModels() {
  if (!shown.value) return
  const hadFocus = modelMenu.value?.hasFocus()
  shown.value = drawn = modelsAt.value = null
  query.value = ''
  isFirst.value = false
  bringFront('agents')
  if (hadFocus) agentMenu.value?.focus()
}
/** Into the models: they take the keys. */
async function enterModels(id: AgentId) {
  rest()
  wanted = id
  await showModels(id)
  if (shown.value !== id || wanted !== id) return
  modelMark.value = chosen(modelsFound.value)
  bringFront('models')
  modelMenu.value?.focus()
}
/** Back to the agent. Its models stay, unless they lie over the agents. */
function leaveModels() {
  if (isOver) closeModels()
  bringFront('agents')
  agentMenu.value?.focus()
}

/* ---------- where they stand ---------- */

/** Decided once for each opening. */
const up = ref<boolean | null>(null)
const agentsAt = ref<Box | null>(null)
const modelsAt = ref<Box | null>(null)
let isOver = false
/** The control's place when the menus were last put to it. */
let anchorAt = ''
const win = () => ({ width: window.innerWidth, height: window.innerHeight })
const hasRoom = () => !!agentsAt.value && besideMenu(agentsAt.value, MODELS_WIDTH, win()) !== null

function place() {
  const menu = agentMenu.value
  if (!anchor || !menu) return
  const control = anchor.getBoundingClientRect()
  anchorAt = `${control.left} ${control.top}`
  up.value ??= opensUp(control, menu.fit(Infinity), win())
  const size = { width: AGENTS_WIDTH, height: menu.fit(roomAt(control, up.value, win())) }
  const at = agentsAt.value = atControl(control, size, up.value, win())
  const row = shown.value && menu.edges(shown.value)
  if (!row || !modelMenu.value) return
  const { over, ...box } = atRow(at, { top: at.top + row.top, bottom: at.top + row.bottom }, up.value, MODELS_WIDTH, win(), modelMenu.value.fit)
  isOver = over
  modelsAt.value = box
}
/** The edge next to the control is the one that is held. The width is there before the place: how high the rows are depends on it. */
const styleOf = (box: Box | null, width: number) => (box ? {
  left: `${box.left}px`,
  width: `${box.right - box.left}px`,
  ...(up.value ? { bottom: `${window.innerHeight - box.bottom}px` } : { top: `${box.top}px` }),
} : { width: `min(${width}px, calc(100vw - 16px))` })

/** Where the marked model stands in the window. */
const markTop = () => {
  const edges = modelMark.value !== null && modelsAt.value ? modelMenu.value?.edges(modelMark.value) : null
  return edges ? modelsAt.value!.top + edges.top : null
}
/** Models (or agents) arrived while it is open: the marked row stays marked, and where it was as far as the list allows. */
watch([agentRows, groups], async () => {
  if (up.value === null) return
  if (!agentRows.value.some(r => r.id === agentMark.value)) agentMark.value = chosen(agentRows.value)
  if (shown.value && !agentRows.value.some(r => r.id === shown.value && r.opens)) closeModels()
  const id = drawn === shown.value ? drawn : null
  const was = id && markTop()
  if (id && modelMark.value !== null) {
    const rows = modelsFound.value
    // "Default" may have become the row of the model it runs.
    modelMark.value = (rows.find(r => r.id === modelMark.value) ?? rows.find(r => r.byItself && modelMark.value === 'default'))?.id ?? chosen(rows)
  }
  await nextTick()
  if (!open.value) return
  place()
  await nextTick()
  if (!id || shown.value !== id) return
  const now = markTop()
  if (typeof was === 'number' && now !== null) modelMenu.value?.scrollBy(now - was)
  // The search field may have come, or gone, with them.
  if (modelMenu.value?.hasFocus() || document.activeElement === document.body) modelMenu.value?.focus()
})

function onAgentsScroll() {
  if (shown.value) place()
}
/** The chat may scroll under it while its agent writes: it stays by its control, and goes only with it. */
function onViewport(e: Event) {
  if (e.type === 'blur') {
    // Fields inside lose focus too; only the window's own blur counts.
    if (e.target === window) leave()
    return
  }
  const at = anchor?.getBoundingClientRect()
  if (!anchor?.isConnected || !at || at.bottom < 0 || at.top > window.innerHeight) { close(); return }
  if (e.type === 'scroll' && anchorAt === `${at.left} ${at.top}`) return
  place()
  if (e.type === 'resize' && shown.value && isOver) closeModels()
}
const isInside = (to: EventTarget | null) => to instanceof Node && [agentMenu.value?.el, modelMenu.value?.el, anchor].some(x => x?.contains(to))
const onDocDown = (e: Event) => { if (!isInside(e.target)) close() }
/** The keys go where the focus is: once that is somewhere else, this is over. */
const onFocus = (e: FocusEvent) => { if (!isInside(e.target)) close() }
watch(open, (now) => {
  const set = now ? 'addEventListener' : 'removeEventListener'
  document[set]('pointerdown', onDocDown, true)
  document[set]('focusin', onFocus as EventListener, true)
  document[set]('pointermove', onMove as EventListener, true)
  window[set]('keydown', onKey as EventListener, true)
  for (const type of ['scroll', 'resize', 'blur']) window[set](type, onViewport, true)
  path = pointerPath()
}, { flush: 'sync' })

/* ---------- pointer ---------- */

/** How long the pointer rests on an agent before its models open. */
const REST = 100
/** How long it may stand still on its way to open ones. */
const PAUSE = 200
let timer: ReturnType<typeof setTimeout> | undefined
/** The row whose models show, or will after the rest. */
let wanted: string | null = null
let path = pointerPath()
const rest = () => clearTimeout(timer)
const onMove = (e: PointerEvent) => path.moved({ x: e.clientX, y: e.clientY, t: e.timeStamp }, !!(e.movementX || e.movementY))
/** The models of the agent on a row; a row without any has none beside it. */
const showOf = (row: MenuRow) => { row.opens ? void showModels(row.id as AgentId) : closeModels() }

function point(row: MenuRow) {
  agentMark.value = row.id
  bringFront('agents')
  if (wanted === row.id) return
  wanted = row.id
  rest()
  timer = setTimeout(() => showOf(row), REST)
}
function overAgents(row: MenuRow | null, e: PointerEvent) {
  if (!row || path.still || e.pointerType === 'touch') return
  const box = modelMenu.value?.el?.getBoundingClientRect()
  if (!box || row.id === shown.value || !path.leadsTo(box)) { point(row); return }
  // On the way to the models: the agents that are crossed do nothing, unless the pointer stops on one.
  rest()
  wanted = null
  timer = setTimeout(() => { point(row); rest(); showOf(row) }, PAUSE)
}
/** Off the agents on the way to the models: the one crossed last is not what was meant. */
function offAgents() {
  if (shown.value && !wanted) rest()
}
function overModels(row: MenuRow | null, e: PointerEvent) {
  if (path.still || e.pointerType === 'touch') return
  rest()
  wanted = shown.value
  if (row) modelMark.value = row.disabled ? null : row.id
  bringFront('models')
}
function press(row: MenuRow, byKeys: boolean) {
  if (row.disabled) return
  if (row.opens) {
    if (byKeys) { void enterModels(row.id as AgentId); return }
    rest()
    wanted = agentMark.value = row.id
    showOf(row)
    return
  }
  // The focus is back first: whoever hears of the choice may move it on.
  leave()
  row.run?.()
  if (row.checked !== undefined) emit('chosen', byKeys)
}

/* ---------- keyboard ---------- */

const PAGE = 9
const typed = typeAhead()

/** Marks a row by the keys. An agent's models stand beside it, as when it is pointed at; where they would cover the agents they wait for Enter. */
function go(row?: MenuRow) {
  if (!row) return
  if (front.value === 'models') {
    modelMark.value = row.id
    modelMenu.value?.reveal(row.id)
    modelMenu.value?.focus()
    return
  }
  rest()
  wanted = agentMark.value = row.id
  agentMenu.value?.reveal(row.id)
  hasRoom() ? showOf(row) : closeModels()
  agentMenu.value?.focus()
}
/** The first match is marked; with nothing typed, the chosen row. */
async function onQuery(text: string) {
  query.value = text
  const rows = modelsFound.value
  modelMark.value = text.trim() ? rows[0]?.id ?? null : chosen(rows)
  bringFront('models')
  await nextTick()
  modelMenu.value?.show(text.trim() ? undefined : modelMark.value ?? undefined)
}

/** Heard before anyone else: Escape here must not reach the pane, which would stop the agent. */
function onKey(e: KeyboardEvent) {
  if (!useKey(e)) return
  e.preventDefault()
  e.stopPropagation()
}
/** True when the key was used here; the others go on to the field that has the focus, or to the app. */
function useKey(e: KeyboardEvent): boolean {
  if (e.isComposing) return false
  if (e.key === 'Tab') { leave(); return false }
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  const inModels = front.value === 'models'
  const rows: MenuRow[] = inModels ? modelsFound.value : agentRows.value
  const at = rows.findIndex(r => r.id === (inModels ? modelMark : agentMark).value)
  const row = rows[at]
  const searched = inModels && !!query.value
  const enter = () => { if (!e.repeat && row) press(row, true) }
  switch (e.key) {
    case 'ArrowDown': go(rows[(at + 1) % rows.length]); return true
    case 'ArrowUp': go(rows.at(at < 0 ? -1 : at - 1)); return true
    case 'PageDown': go(rows[Math.min(rows.length - 1, at + PAGE)]); return true
    case 'PageUp': go(rows[Math.max(0, at - PAGE)]); return true
    case 'Home': case 'End':
      if (searched) return false
      go(rows.at(e.key === 'Home' ? 0 : -1))
      return true
    case 'ArrowRight':
      if (!inModels && row?.opens) { void enterModels(row.id as AgentId); return true }
      return !searched
    case 'ArrowLeft':
      if (searched) return false
      if (inModels) leaveModels()
      return true
    case 'Escape':
      if (searched) void onQuery('')
      else if (shown.value && isOver) leaveModels()
      else leave()
      return true
    case 'Enter': enter(); return true
  }
  if (e.key.length > 1 && e.key !== 'Backspace') return false
  // Typing goes to the search field that is there.
  if (search.value) {
    if (!modelMenu.value?.hasFocus()) modelMenu.value?.focus()
    return false
  }
  if (e.key === ' ' && !typed.typing(e.timeStamp)) enter()
  else if (e.key.length === 1) go(rows[typed.find(e.key, e.timeStamp, rows.map(r => r.name), at)])
  return true
}
</script>

<template>
  <Teleport to="body">
    <template v-if="open">
      <ModelMenu
        ref="agentMenu"
        :label="t('chat.picker.title')"
        :groups="agentGroups"
        :mark="agentMark"
        :opened="shown"
        :behind="front === 'models' && modelMark !== null"
        :up="!!up"
        :style="styleOf(agentsAt, AGENTS_WIDTH)"
        @over="overAgents"
        @pointerleave="offAgents"
        @press="press"
        @scroll="onAgentsScroll"
      />
      <ModelMenu
        v-if="shown"
        ref="modelMenu"
        :key="shown"
        :class="{ 'mp-later': !isFirst }"
        :label="t('chat.picker.models', { agent: AGENTS[shown].name })"
        :groups="groups"
        :found="found"
        :search="search"
        :query="query"
        :note="note"
        :mark="modelMark"
        :up="!!up"
        :style="styleOf(modelsAt, MODELS_WIDTH)"
        @update:query="onQuery"
        @over="overModels"
        @press="press"
        @field="bringFront('models')"
      />
    </template>
  </Teleport>
</template>

<style scoped>
/* Models that open later are simply there; the first ones come in together with the agents. */
.mp-later { animation: none; }
</style>
