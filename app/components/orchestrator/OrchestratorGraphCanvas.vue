<script setup lang="ts">
import type { Component } from 'vue'
import {
  BadgeCheck, Bandage, Bug, ChevronDown, ChevronRight, ClipboardList, Eye, FileText, FlaskConical, Flag, GitCommitHorizontal,
  GitMerge, Hammer, Layers, ListChecks, ListTodo, MessageCircleQuestion, Navigation, RotateCw, ShieldCheck, Split, Target,
  Upload, Workflow, Wrench,
} from 'lucide-vue-next'
import type { Persona } from '~/types/orchestration'
import type {
  GraphLayout, GraphLiveState, GraphNode, GraphNodeKind, GraphNodeState, GraphRect, GraphStatus, GraphViewport, RunGraph,
} from '~/types/runGraph'
import { focusNodes, graphIndex, searchGraph } from '~/utils/runGraphTraversal'
import {
  READABLE_ZOOM, canZoomIn, canZoomOut, clockText, cycle, drawSet, edgePath, edgeStyle, elapsedMs, ensureVisible, followStep,
  highlightOf, isActiveStatus, isPlaced, placeViewport, neighbours, panViewport, readingOrder, resetViewport, revealNode, setAllPhases, shownAs,
  statusTone, togglePhase, worldWindow, zoomPercent, zoomViewport,
} from '~/utils/runGraphViewport'
import type { DrawSet } from '~/utils/runGraphViewport'
import {
  REGION_ZOOM, attemptLabels, fitOrRegion, followFocus, frameOf, keyboardNeighbor, keyboardRect, reasonWords, stableDraw, stableWindow,
} from '~/utils/runGraphCanvas'
import { GRAPH_PHASE } from '~/utils/runGraphLayout'
import { ZOOM } from '~/utils/runGraphTraversal'
import { scrubText } from '~/utils/runGraph'
import { formatLocale } from '~/i18n'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/*
 * The run-level graph, drawn: SVG routes with arrowheads under HTML node buttons, both from `GraphLayout`.
 * Controlled and read-only: it takes the graph, its live state, the layout and the viewport, and emits only
 * viewport changes (pan, zoom, selection, expansion, search, highlight, follow). Nothing here can approve,
 * retry, reorder, rewire or schedule; nodes cannot be dragged. Live updates restyle nodes in place: the layout
 * is never computed here, and the view moves only when the person asks (or follow mode's target leaves view).
 */

const props = defineProps<{
  graph: RunGraph
  live: GraphLiveState | null
  layout: GraphLayout
  viewport: GraphViewport
  personas?: readonly Pick<Persona, 'id' | 'name' | 'template'>[]
}>()

const emit = defineEmits<{
  'update:viewport': [GraphViewport]
  inspect: []
}>()

const { t, locale } = useI18n()
const { personaName } = useOrchestratorWords()
const uid = useId()

// ---------------------------------------------------------------------------------------------------------
// Words

const kindText = (kind: NonNullable<GraphNode['label']>) => t('graphUI.kind.' + kind)
const statusText = (status: GraphStatus) => t('graphUI.status.' + status)
/** The goal never signals success (its state stays unknown): its card names what it is instead of "Unknown". */
const stateText = (node: GraphNode, status: GraphStatus) => node.kind === 'goal' && status === 'unknown' ? kindText('goal') : statusText(status)

const index = computed(() => graphIndex(props.graph))
const titleOf = (node: GraphNode | undefined) => (node ? node.title?.trim() || kindText(node.label ?? node.kind) : t('graphUI.unknownStep'))
/** A node named in a reason or an input: its title, with its attempt when it has one, so tries never read the same. */
function nodeTitle(id: string | null) {
  const node = id ? index.value.nodes.get(id) : undefined
  const attempt = node ? attemptText(node) : ''
  return attempt ? t('graphUI.withAttempt', { node: titleOf(node), attempt }) : titleOf(node)
}

/** The reason as the inspector says it: a pending step waits for a node, a closed one names the node that decided it. */
function reasonText(state: GraphNodeState | undefined): string {
  const words = reasonWords(state?.reason, state?.status, id => index.value.nodes.has(id))
  if (!words) return ''
  return t('graphUI.' + words.key, { node: words.nodeId ? nodeTitle(words.nodeId) : '', label: words.label })
}

const personaMap = computed(() => new Map((props.personas ?? []).map(p => [p.id, scrubText(personaName(p), 120)])))
const ownerText = (state: GraphNodeState | undefined) => {
  if (!state?.personaId) return ''
  return personaMap.value.get(state.personaId) ?? ''
}

const attempts = computed(() => attemptLabels(props.graph))
/** Round and attempt: each saved try is "Attempt n", the logical step after them "Retry · attempt n". */
/** `short` is for the card's corner, where "Retry · attempt 2" would push the title out: the label keeps the long form. */
function attemptText(node: GraphNode, short = false): string {
  const a = attempts.value.get(node.id)
  if (!a) return ''
  const parts: string[] = []
  if (a.round !== null) parts.push(t('graphUI.round', { n: a.round }))
  if (a.attempt !== null) parts.push(t(a.retry && !short ? 'graphUI.retryAttempt' : 'graphUI.attempt', { n: a.attempt }))
  return parts.join(' · ')
}

const ICONS: Record<GraphNodeKind, Component> = {
  goal: Target, plan: ClipboardList, approval: BadgeCheck, phase: Layers, assign: Split, task: ListTodo,
  decision: MessageCircleQuestion, steer: Navigation, build: Hammer, integration: GitMerge, verification: FlaskConical,
  earlyReview: Eye, review: ShieldCheck, finding: Bug, fix: Wrench, recheck: RotateCw, repair: Bandage,
  commit: GitCommitHorizontal, ci: Workflow, publication: Upload, completion: ListChecks, summary: FileText, outcome: Flag,
}

// ---------------------------------------------------------------------------------------------------------
// Size, clock

const frame = ref<HTMLElement>()
const view = reactive({ width: 0, height: 0 })
let resize: ResizeObserver | null = null
onMounted(() => {
  resize = new ResizeObserver(([entry]) => {
    if (!entry) return
    view.width = entry.contentRect.width
    view.height = entry.contentRect.height
  })
  if (!frame.value) return
  // Measure once now: the observer reports only on the next frame, which a hidden window may not draw yet.
  view.width = frame.value.clientWidth
  view.height = frame.value.clientHeight
  resize.observe(frame.value)
})
onBeforeUnmount(() => { resize?.disconnect(); stopTick(); cancelAnimationFrame(panFrame); if (glideTimer) clearTimeout(glideTimer) })

const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | null = null
const stopTick = () => { if (tick) clearInterval(tick); tick = null }

// ---------------------------------------------------------------------------------------------------------
// Viewport

function commit(next: GraphViewport) {
  if (next === props.viewport) return
  emit('update:viewport', next)
}

/** A move the person made by hand: it ends follow mode, so the view stays where they put it. */
function manual(next: GraphViewport) {
  commit(next.follow && next !== props.viewport ? { ...next, follow: false } : next)
}

// Place the graph once, when the canvas first knows its size: never again by itself.
watch(() => [view.width, view.height, props.viewport, props.layout] as const, () => {
  if (isPlaced(props.viewport) || view.width <= 0 || view.height <= 0) return
  const first = props.live ? focusNodes(props.graph, props.live, 'active')[0] : undefined
  const shown = first ? shownAs(props.graph, props.viewport.expandedPhaseIds, first) : null
  commit(placeViewport(props.viewport, props.layout, view, shown ? props.layout.nodes.get(shown) : null))
}, { immediate: true })

// A resized window keeps what was at its centre at its centre: the graph does not slide out of view.
watch(() => [view.width, view.height] as const, ([w, h], [ow, oh]) => {
  if (!isPlaced(props.viewport) || !ow || !oh || !w || !h) return
  const next = panViewport(props.viewport, (w - ow) / 2, (h - oh) / 2)
  const id = selectedShown.value
  commit(id && (w < ow || h < oh) && !next.follow ? ensureVisible(next, targetRect(id), view) : next)
})

const placed = computed(() => isPlaced(props.viewport))
const zoom = computed(() => (placed.value ? props.viewport.zoom : 1))
const gliding = ref(false)
let glideTimer: ReturnType<typeof setTimeout> | null = null
/** A programmatic move (fit, focus, follow) glides briefly; reduced motion turns that off in CSS. */
function glide(next: GraphViewport) {
  if (next.offset !== props.viewport.offset || next.zoom !== props.viewport.zoom) {
    gliding.value = true
    if (glideTimer) clearTimeout(glideTimer)
    glideTimer = setTimeout(() => { gliding.value = false }, 220)
  }
  return next
}

/** Centre a node once the layout has it (after an expansion that reveals it), and only when it is out of view. */
const pendingReveal = ref<string | null>(null)
watch([() => props.layout, pendingReveal, () => view.width], () => {
  const id = pendingReveal.value
  if (!id || !view.width) return
  const shown = shownAs(props.graph, props.viewport.expandedPhaseIds, id)
  const rect = shown ? targetRect(shown) : null
  if (!rect) return
  pendingReveal.value = null
  commit(glide(ensureVisible(props.viewport, rect, view)))
})

function reveal(id: string) {
  const base = props.viewport.zoom < READABLE_ZOOM ? { ...props.viewport, zoom: 1 } : props.viewport
  const next = revealNode(props.graph, base, id)
  const shown = shownAs(props.graph, next.expandedPhaseIds, id)
  focusId.value = shown ?? id
  region.value = null
  manual(next)
  pendingReveal.value = id
  if (outline.value) nextTick(() => outlineList.value?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }))
}

// ---------------------------------------------------------------------------------------------------------
// Pointer: pan with a drag on the background, wheel pans, Ctrl or Cmd + wheel (and pinch) zooms

let drag: { id: number; x: number; y: number; moved: boolean } | null = null
const dragging = ref(false)
let pending = { dx: 0, dy: 0 }
let panFrame = 0
function flushPan() {
  region.value = null
  panFrame = 0
  const { dx, dy } = pending
  pending = { dx: 0, dy: 0 }
  manual(panViewport(props.viewport, dx, dy))
}
function queuePan(dx: number, dy: number) {
  pending.dx += dx; pending.dy += dy
  if (!panFrame) panFrame = requestAnimationFrame(flushPan)
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input, select')) return
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 3) return
  drag.moved = true
  dragging.value = true
  drag.x = e.clientX; drag.y = e.clientY
  queuePan(dx, dy)
}
function onPointerUp(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  const click = !drag.moved
  drag = null
  dragging.value = false
  // A plain click on the background clears the selection, as in any list.
  if (click && props.viewport.selectedNodeId) commit({ ...props.viewport, selectedNodeId: null })
}

function onWheel(e: WheelEvent) {
  const box = frame.value?.getBoundingClientRect()
  if (!box) return
  if (e.ctrlKey || e.metaKey) {
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025))
    manual(zoomViewport(props.viewport, factor, view, { x: e.clientX - box.left, y: e.clientY - box.top }))
    return
  }
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.height : 1
  queuePan(-(e.shiftKey ? e.deltaY : e.deltaX) * unit, -(e.shiftKey ? 0 : e.deltaY) * unit)
}

// ---------------------------------------------------------------------------------------------------------
// What to draw

// Both keep their previous value while equal: a pan inside a tile, or across tiles that draw the same nodes,
// changes only the world transform; routes and nodes are not rebuilt.
const viewWindow = computed<GraphRect>(prev => stableWindow(prev, worldWindow(props.viewport, view)))
const focusId = ref<string | null>(null)
const selected = computed(() => props.viewport.selectedNodeId)
const expanded = computed(() => props.viewport.expandedPhaseIds)
const query = computed(() => props.viewport.query)
const mode = computed(() => props.viewport.highlight)
const draw = computed<DrawSet>(prev => stableDraw(prev, drawSet(props.graph, props.layout, viewWindow.value, zoom.value,
  [selected.value, focusId.value].filter((id): id is string => !!id))))
const highlight = computed(() => highlightOf(props.graph, props.layout, {
  expandedPhaseIds: expanded.value, selectedNodeId: selected.value, highlight: mode.value,
}, mode.value === 'critical-path' ? props.live : null))
const dimming = computed(() => highlight.value.nodes.size > 0)
const selectedShown = computed(() => selected.value ? shownAs(props.graph, expanded.value, selected.value) : null)

const stateOf = (id: string) => props.live?.nodes.get(id)
const members = computed(() => {
  const count = new Map<string, number>()
  for (const n of props.graph.nodes) if (n.kind !== 'phase' && n.phaseId) count.set(n.phaseId, (count.get(n.phaseId) ?? 0) + 1)
  return count
})
const isOpen = (node: GraphNode) => node.kind === 'phase' && !!node.phaseId && expanded.value.includes(node.phaseId)

// Search: localized kind and status, owner and title all match.
const hits = computed(() => searchGraph(props.graph, query.value, node => {
  const s = stateOf(node.id)
  return [node.title, kindText(node.label ?? node.kind), attemptText(node), s ? statusText(s.status) : '',
    s?.operation && t('graphUI.operation.' + s.operation), ownerText(s)].filter(Boolean).join(' ')
}))
const hitSet = computed(() => {
  const shown = new Set<string>()
  for (const id of hits.value) { const s = shownAs(props.graph, expanded.value, id); if (s) shown.add(s) }
  return shown
})
const hitIndex = computed(() => (props.viewport.selectedNodeId ? hits.value.indexOf(props.viewport.selectedNodeId) : -1))

const active = computed(() => (props.live ? focusNodes(props.graph, props.live, 'active') : []))
const blocked = computed(() => (props.live ? focusNodes(props.graph, props.live, 'blocked') : []))

// The clock ticks only while observed work is drawn, and only that work's elapsed time changes.
const ticking = computed(() => draw.value.nodes.some(id => isActiveStatus(stateOf(id)?.status)))
watch(ticking, (on) => {
  stopTick()
  if (on) { now.value = Date.now(); tick = setInterval(() => { now.value = Date.now() }, 1000) }
}, { immediate: true })

interface Shown {
  id: string
  node: GraphNode
  rect: GraphRect
  state: GraphNodeState | undefined
  open: boolean
}
// Keep the phase title and collapse control reachable even in a long horizontal group.
function phaseHead(rect: GraphRect) {
  const available = view.width / zoom.value
  const start = -props.viewport.offset.x / zoom.value - rect.x
  const left = Math.max(0, Math.min(rect.width - GRAPH_PHASE.width, start))
  const width = Math.max(GRAPH_PHASE.width, Math.min(rect.width, start + available) - left)
  return { width: width + 'px', transform: 'translateX(' + snap(left) + 'px)' }
}
const shown = computed<Shown[]>(() => draw.value.nodes.map(id => ({
  id,
  node: index.value.nodes.get(id)!,
  rect: props.layout.nodes.get(id)!,
  state: stateOf(id),
  open: isOpen(index.value.nodes.get(id)!),
})).filter(s => s.node && s.rect))
/** Open phases draw as frames (their header follows the pan), everything else as memoized cards. */
const frames = computed(() => shown.value.filter(s => s.open))
const cards = computed(() => shown.value.filter(s => !s.open))

const edgeLookup = computed(() => new Map(props.graph.edges.map(e => [e.id, e])))
const drawnRoutes = computed(() => draw.value.edges.map((id) => {
  const edge = edgeLookup.value.get(id)
  return { id, d: edgePath(props.layout.edges.get(id) ?? []), style: edge ? edgeStyle(edge, props.live) : 'dependency' as const }
}).filter(r => r.d))

/** A drawn node's words, built once per node and reused until its node, state, owner, match or language changes. */
interface Words {
  title: string
  attempt: string
  status: string
  owner: string
  steps: string
  /** Measured time of finished work; active work's clock comes from `clocks`. */
  time: string
  label: string
  /** What made these words: reused while all of it is the same. */
  key: readonly unknown[]
}
const wordCache = new Map<string, Words>()
const sameKey = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

function wordsOf(s: Shown, hit: boolean, lang: string): Words {
  const steps = s.node.kind === 'phase' ? members.value.get(s.node.phaseId ?? '') ?? 0 : -1
  const key = [s.node, s.state, hit, lang, personaMap.value, attempts.value, index.value, steps] as const
  const had = wordCache.get(s.id)
  if (had && sameKey(had.key, key)) return had
  const title = s.state?.operation ? t('graphUI.operation.' + s.state.operation) : titleOf(s.node)
  const attempt = attemptText(s.node)
  const status = s.state ? stateText(s.node, s.state.status) : t('graphUI.unavailable')
  const owner = ownerText(s.state)
  const stepsText = steps >= 0 ? t('graphUI.steps', { n: steps }, steps) : ''
  const time = isActiveStatus(s.state?.status) ? '' : clockText(elapsedMs(s.state, 0))
  const parts = [s.node.title ? kindText(s.node.label ?? s.node.kind) + ' · ' + s.node.title : kindText(s.node.label ?? s.node.kind)]
  if (s.state?.operation) parts.push(t('graphUI.operation.' + s.state.operation))
  if (attempt) parts.push(attempt)
  parts.push(status)
  const reason = reasonText(s.state)
  if (reason) parts.push(reason)
  if (owner) parts.push(owner)
  if (time) parts.push(t('graphUI.elapsed', { time }))
  if (stepsText) parts.push(stepsText)
  if (hit) parts.push(t('graphUI.match'))
  const words = { title, attempt: attemptText(s.node, true), status, owner, steps: stepsText, time, label: parts.join('. '), key }
  wordCache.set(s.id, words)
  return words
}

/** Words of every drawn node: a pan or a clock tick does not rebuild them. */
const words = computed(() => {
  const lang = locale.value
  const out = new Map<string, Words>()
  for (const s of shown.value) out.set(s.id, wordsOf(s, hitSet.value.has(s.id), lang))
  if (wordCache.size > out.size * 4 + 256) for (const id of wordCache.keys()) if (!out.has(id)) wordCache.delete(id)
  return out
})

/** The clock of drawn active work: the only thing a tick changes. */
const clocks = computed(() => {
  const out = new Map<string, { time: string; label: string }>()
  for (const s of shown.value) {
    if (!isActiveStatus(s.state?.status)) continue
    const time = clockText(elapsedMs(s.state, now.value))
    const w = words.value.get(s.id)
    if (time && w) out.set(s.id, { time, label: w.label + '. ' + t('graphUI.elapsed', { time }) })
  }
  return out
})
const labelOf = (id: string) => clocks.value.get(id)?.label ?? words.value.get(id)?.label ?? ''

// ---------------------------------------------------------------------------------------------------------
// Actions from the toolbar and the keyboard: all only change what is seen

function select(id: string | null) {
  focusId.value = id ?? focusId.value
  commit({ ...props.viewport, selectedNodeId: id })
  if (id) { pendingReveal.value = id; emit('inspect') }
}
function toggle(node: GraphNode, open?: boolean) {
  if (node.kind !== 'phase' || !node.phaseId) return
  focusId.value = node.id
  // Collapsing moves focus to the group; expanding it again keeps focus on its header, and Down returns to the
  // member last focused inside.
  const keyboard = document.activeElement?.hasAttribute('data-node')
  commit(togglePhase(props.graph, props.viewport, node.phaseId, open))
  pendingReveal.value = node.id
  if (keyboard) nextTick(() => moveFocus(node.id))
}
function expandAll(open: boolean) {
  // A collapsed run may be far shorter. Keep a meaningful anchor on screen.
  const anchor = props.viewport.selectedNodeId ?? active.value[0] ?? focusId.value
  commit(setAllPhases(props.graph, props.viewport, open))
  pendingReveal.value = anchor ?? null
}
const zoomBy = (factor: number) => manual(zoomViewport(props.viewport, factor, view))
/**
 * Fit. A run too large to read whole shows a readable region around the selection, active or blocked work or the
 * keyboard focus, and says so with a way to fit it whole and the outline; Fit again while that shows (or "Fit whole
 * run") fits all.
 */
const region = ref<{ nodeId: string | null } | null>(null)
function fit(whole = !!region.value) {
  const first = (ids: readonly string[]) => ids.map(id => shownAs(props.graph, props.viewport.expandedPhaseIds, id)).find(id => id && props.layout.nodes.has(id))
  const anchor = selectedShown.value ?? first(active.value) ?? first(blocked.value) ?? (focusId.value && props.layout.nodes.has(focusId.value) ? focusId.value : null)
  const next = fitOrRegion(props.viewport, props.layout, view, anchor ? targetRect(anchor) : null, whole)
  region.value = next.region ? { nodeId: anchor ?? null } : null
  manual(glide(next.viewport))
}
const reset = () => { region.value = null; manual(glide(resetViewport(props.viewport, props.layout))) }
// The region notice stays while the region's zoom does: zooming or another fit ends it.
watch(() => props.viewport.zoom, (z) => { if (region.value && Math.abs(z - REGION_ZOOM) > 1e-6) region.value = null })
const regionText = computed(() => {
  if (!region.value) return ''
  return region.value.nodeId ? t('graphUI.region', { node: nodeTitle(region.value.nodeId) }) : t('graphUI.regionStart')
})
function goHit(step: 1 | -1) {
  const id = cycle(hits.value, props.viewport.selectedNodeId, step)
  if (id) reveal(id)
}
function focusOn(which: 'active' | 'blocked') {
  const list = which === 'active' ? active.value : blocked.value
  const id = cycle(list, props.viewport.selectedNodeId, 1)
  if (id) reveal(id)
}
function setFollow(on: boolean) {
  followed = null
  commit({ ...props.viewport, follow: on })
}
const allExpanded = computed(() => {
  const phases = props.graph.nodes.filter(n => n.kind === 'phase' && n.phaseId)
  return phases.length > 0 && phases.every(n => props.viewport.expandedPhaseIds.includes(n.phaseId!))
})
const phaseCount = computed(() => props.graph.nodes.filter(n => n.kind === 'phase' && n.phaseId).length)

// Follow: after a live or structural update, keep the followed work in view; it moves only when it left the view.
// Keyboard focus never stays on a step the move left out of view: it goes to the followed step instead.
let followed: string | null = null
watch([() => props.live, () => props.layout, () => props.viewport.follow, () => view.width], () => {
  if (!props.viewport.follow || !props.live || !placed.value || !view.width) return
  const before = props.viewport
  const step = followStep(props.graph, props.live, props.layout, before, view, followed)
  followed = step.target
  if (step.viewport === before) return
  const el = document.activeElement as HTMLElement | null
  const inside = !!el && !!frame.value?.contains(el) ? el.getAttribute('data-node') : null
  const current = inside ?? focusId.value
  const target = step.target ? shownAs(props.graph, step.viewport.expandedPhaseIds, step.target) : null
  const to = current ? followFocus(targetRect(current), before, step.viewport, view, target && props.layout.nodes.has(target) ? target : null) : null
  commit(glide(step.viewport))
  if (!to) return
  focusId.value = to
  if (inside) nextTick(() => frame.value?.querySelector<HTMLElement>(`[data-node="${CSS.escape(to)}"]`)?.focus({ preventScroll: true }))
})

// Keyboard: arrows move between steps by position, Home and End go to the first and last.
const order = computed(() => readingOrder(props.graph, props.layout))
watch(order, (ids) => {
  if (focusId.value && props.layout.nodes.has(focusId.value)) return
  // A collapsed member hands focus to its group, so focus is not lost to the start.
  const group = focusId.value ? shownAs(props.graph, props.viewport.expandedPhaseIds, focusId.value) : null
  if (group && props.layout.nodes.has(group)) { focusId.value = group; return }
  const first = active.value[0]
  focusId.value = selectedShown.value ?? (first && shownAs(props.graph, props.viewport.expandedPhaseIds, first)) ?? ids[0] ?? null
}, { immediate: true })

defineExpose({ reveal, focusSelected: () => moveFocus(selectedShown.value ?? focusId.value) })

const toolbar = ref<{ focusSearch: () => void }>()

// An open phase can span many screens. Its keyboard target is the header.
const targetRect = (id: string) => keyboardRect(props.graph, props.layout, props.viewport.expandedPhaseIds, id)
/** The member last focused in each open phase, so Down from its header goes back there. */
const lastMember = new Map<string, string>()
function onFocus(event: FocusEvent, id: string) {
  focusId.value = id
  const frameId = frameOf(props.graph, props.layout, props.viewport.expandedPhaseIds, id)
  if (frameId) lastMember.set(frameId, id)
  if ((event.target as HTMLElement).matches(':focus-visible')) pendingReveal.value = id
}
function moveFocus(id: string | null) {
  if (!id) return
  if (outline.value) {
    outlineList.value?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus()
    return
  }
  focusId.value = id
  region.value = null
  manual(ensureVisible(props.viewport, targetRect(id), view))
  nextTick(() => frame.value?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }))
}

const ARROWS: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

function onNodeKey(e: KeyboardEvent, s: Shown) {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select(s.id); return }
  const dir = ARROWS[e.key]
  if (dir) {
    e.preventDefault(); e.stopPropagation()
    moveFocus(keyboardNeighbor(props.graph, props.layout, props.viewport.expandedPhaseIds, s.id, dir, lastMember.get(s.id)))
    return
  }
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault(); e.stopPropagation()
    moveFocus(e.key === 'Home' ? order.value[0] ?? null : order.value[order.value.length - 1] ?? null)
    return
  }
  if (s.node.kind === 'phase' && (e.key === '+' || e.key === '-')) { e.preventDefault(); e.stopPropagation(); toggle(s.node, e.key === '+') }
}

function onCanvasKey(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, select')) return
  if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(ZOOM.step) }
  else if (e.key === '-') { e.preventDefault(); zoomBy(1 / ZOOM.step) }
  else if (e.key === '0') { e.preventDefault(); fit() }
  else if (e.key === '/') { e.preventDefault(); toolbar.value?.focusSearch() }
  else if (e.key === 'Escape') {
    if (props.viewport.highlight !== 'none') { e.preventDefault(); commit({ ...props.viewport, highlight: 'none' }) }
    else if (props.viewport.selectedNodeId) { e.preventDefault(); select(null) }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The accessible alternative: every visible step in order, with its inputs, as a list

const outline = ref(false)
const outlineList = ref<HTMLElement>()
const outlineRows = computed(() => order.value.map((id) => {
  const node = index.value.nodes.get(id)!
  const state = stateOf(id)
  const { inputs } = neighbours(props.graph, id)
  const from = [...new Set(inputs.map(i => shownAs(props.graph, props.viewport.expandedPhaseIds, i)).filter((x): x is string => !!x && x !== id))]
  return {
    id, node, state,
    depth: node.kind !== 'phase' && node.phaseId && props.layout.nodes.has(id) && props.viewport.expandedPhaseIds.includes(node.phaseId) ? 1 : 0,
    inputs: from.slice(0, 4).map(i => nodeTitle(i)).join(', ') + (from.length > 4 ? ` +${from.length - 4}` : ''),
  }
}))

// ---------------------------------------------------------------------------------------------------------
// Notices: stale remote state and missing history are said, never hidden

const notices = computed(() => {
  const list: string[] = []
  const live = props.live
  if (!live) list.push(t('graphUI.noLive'))
  else {
    if (live.freshness === 'remote-stale')
      list.push(live.observedAt ? t('graphUI.inspect.stale', { at: new Date(live.observedAt).toLocaleString(formatLocale()) }) : t('graphUI.freshness.remote-stale'))
    else if (live.freshness === 'unknown') list.push(t('graphUI.freshness.unknown'))
    if (live.history === 'partial') list.push(t('graphUI.inspect.partial'))
    else if (live.history === 'unknown') list.push(t('graphUI.history.unknown'))
  }
  if (draw.value.capped) list.push(t('graphUI.capped'))
  return list
})

const critical = computed(() => {
  const c = props.live?.criticalPath
  if (!c || props.viewport.highlight !== 'critical-path') return ''
  return c.basis === 'durations' && c.durationMs !== null
    ? t('graphUI.estimateDurations', { time: clockText(c.durationMs) })
    : t('graphUI.estimateDependencies')
})

const markers = { dependency: `${uid}-dep`, history: `${uid}-his`, planned: `${uid}-pln`, lit: `${uid}-lit` }
// Keep 100% text on physical pixel boundaries without rounding the camera.
function snap(value: number) {
  const ratio = window.devicePixelRatio || 1
  return Math.round(value * ratio) / ratio
}
const worldStyle = computed(() => ({
  transform: `translate(${snap(props.viewport.offset.x)}px, ${snap(props.viewport.offset.y)}px) scale(${zoom.value})`,
}))
</script>

<template>
  <section class="graph" @keydown="onCanvasKey" :aria-label="t('graphUI.title')">
    <OrchestratorGraphToolbar
      ref="toolbar"
      :viewport="viewport"
      :zoom="zoomPercent(viewport)"
      :can-zoom-in="canZoomIn(viewport)"
      :can-zoom-out="canZoomOut(viewport)"
      :hits="hits.length"
      :hit-index="hitIndex"
      :active="active.length"
      :blocked="blocked.length"
      :critical="!!live?.criticalPath"
      :phases="phaseCount"
      :all-expanded="allExpanded"
      :outline="outline"
      @zoom-in="zoomBy(ZOOM.step)"
      @zoom-out="zoomBy(1 / ZOOM.step)"
      @fit="fit()"
      @reset="reset"
      @query="commit({ ...viewport, query: $event })"
      @hit="goHit"
      @highlight="commit({ ...viewport, highlight: $event })"
      @focus="focusOn"
      @follow="setFollow"
      @phases="expandAll"
      @outline="outline = $event"
    />

    <div v-if="notices.length || critical" class="graph__notices" role="status">
      <span v-for="n in notices" :key="n">{{ n }}</span>
      <span v-if="critical" class="graph__critical">{{ critical }}</span>
    </div>
    <div v-if="regionText && !outline" class="graph__region">
      <span role="status">{{ regionText }}</span>
      <UiButton size="sm" variant="ghost" @click="fit(true)">{{ t('graphUI.fitWhole') }}</UiButton>
      <UiButton size="sm" variant="ghost" @click="outline = true">{{ t('graphUI.openOutline') }}</UiButton>
    </div>

    <ol v-if="outline" ref="outlineList" class="graph__outline" :aria-label="t('graphUI.list')">
      <li v-for="row in outlineRows" :key="row.id" :class="{ 'is-member': row.depth }">
        <button
          type="button"
          class="graph__row" :data-row="row.id"
          :aria-current="row.id === viewport.selectedNodeId || undefined"
          @click="select(row.id)"
        >
          <component :is="ICONS[row.node.kind]" class="graph__icon" aria-hidden="true" />
          <span class="graph__row-title">{{ titleOf(row.node) }}</span>
          <span class="graph__row-kind">{{ kindText(row.node.label ?? row.node.kind) }}<template v-if="attemptText(row.node)"> · {{ attemptText(row.node) }}</template></span>
          <span class="graph__status" :class="`tone-${statusTone(row.state?.status)}`">
            <UiRipenessDot :status="statusTone(row.state?.status)" :size="10" />
            {{ row.state ? stateText(row.node, row.state.status) : t('graphUI.unavailable') }}
          </span>
          <span v-if="reasonText(row.state)" class="graph__row-meta">{{ reasonText(row.state) }}</span>
          <span v-if="ownerText(row.state)" class="graph__row-meta">{{ ownerText(row.state) }}</span>
          <span v-if="clockText(elapsedMs(row.state, now))" class="graph__row-meta graph__time">{{ clockText(elapsedMs(row.state, now)) }}</span>
          <span v-if="row.inputs" class="graph__row-meta">{{ t('graphUI.after', { list: row.inputs }) }}</span>
        </button>
        <UiIconButton
          v-if="row.node.kind === 'phase' && row.node.phaseId"
          size="sm"
          :label="isOpen(row.node) ? t('graphUI.collapse') : t('graphUI.expand')"
          :aria-expanded="isOpen(row.node)"
          @click="toggle(row.node)"
        >
          <ChevronDown v-if="isOpen(row.node)" /><ChevronRight v-else />
        </UiIconButton>
      </li>
      <li v-if="!outlineRows.length" class="graph__empty">{{ t('graphUI.empty') }}</li>
    </ol>

    <div
      v-show="!outline"
      ref="frame"
      class="graph__frame"
      :class="{ 'is-dragging': dragging }"
      role="group"
      :aria-roledescription="t('graphUI.graph')"
      :aria-label="t('graphUI.title')"
      :aria-describedby="`${uid}-hint`"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel.prevent="onWheel"
    >
      <p :id="`${uid}-hint`" class="sr-only">{{ t('graphUI.hint') }}</p>
      <p v-if="!layout.nodes.size" class="graph__empty">{{ t('graphUI.empty') }}</p>
      <div class="graph__world" :class="{ 'is-gliding': gliding, 'is-compact': draw.compact, 'is-dimming': dimming }" :style="worldStyle">
        <svg class="graph__edges" aria-hidden="true" focusable="false">
          <defs>
            <marker v-for="(id, kind) in markers" :id="id" :key="id" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0.5 8 4 0 7.5Z" :class="`arrow arrow--${kind}`" />
            </marker>
          </defs>
          <path
            v-for="r in drawnRoutes"
            :key="r.id"
            v-memo="[r.d, r.style, highlight.edges.has(r.id)]"
            :d="r.d"
            class="edge"
            :class="[`edge--${r.style}`, { 'is-lit': highlight.edges.has(r.id) }]"
            :marker-end="`url(#${highlight.edges.has(r.id) ? markers.lit : markers[r.style]})`"
          />
        </svg>

        <div
          v-for="s in frames"
          :key="s.id"
          class="graph__phase-frame"
          :class="{ 'is-lit': highlight.nodes.has(s.id), 'is-hit': hitSet.has(s.id) }"
          :style="{ left: `${s.rect.x}px`, top: `${s.rect.y}px`, width: `${s.rect.width}px`, height: `${s.rect.height}px` }"
        >
          <div class="graph__phase-head" :style="phaseHead(s.rect)">
            <UiIconButton size="sm" tabindex="-1" :label="t('graphUI.collapse')" :aria-expanded="true" @click="toggle(s.node, false)"><ChevronDown /></UiIconButton>
            <button
              type="button"
              class="graph__phase-title"
              :data-node="s.id"
              :tabindex="focusId === s.id ? 0 : -1"
              :aria-label="labelOf(s.id)"
              :aria-current="s.id === selectedShown || undefined"
              :aria-expanded="true"
              :class="{ 'is-selected': s.id === selectedShown }"
              @click="select(s.id)"
              @focus="onFocus($event, s.id)"
              @keydown="onNodeKey($event, s)"
            >
              <Layers class="graph__icon" aria-hidden="true" />
              <span class="graph__title">{{ titleOf(s.node) }}</span>
              <span class="graph__status" :class="`tone-${statusTone(s.state?.status)}`" aria-hidden="true">
                <UiRipenessDot :status="statusTone(s.state?.status)" :size="10" />{{ s.state ? statusText(s.state.status) : '' }}
              </span>
            </button>
          </div>
        </div>
        <!-- A card re-renders only when its own words, state, clock, selection, highlight, match, focus or density change. -->
        <div
          v-for="s in cards"
          :key="s.id"
          v-memo="[words.get(s.id), clocks.get(s.id), s.rect, s.state, s.id === selectedShown, highlight.nodes.has(s.id), hitSet.has(s.id), focusId === s.id, draw.compact]"
          class="graph__node"
          :class="[
            `kind-${s.node.kind}`,
            `tone-${statusTone(s.state?.status)}`,
            {
              'is-selected': s.id === selectedShown,
              'is-lit': highlight.nodes.has(s.id),
              'is-hit': hitSet.has(s.id),
              'is-planned': s.state?.status === 'planned',
              'is-phase': s.node.kind === 'phase',
            },
          ]"
          :style="{ left: `${s.rect.x}px`, top: `${s.rect.y}px`, width: `${s.rect.width}px`, height: `${s.rect.height}px` }"
        >
          <button
            type="button"
            class="graph__button"
            :data-node="s.id"
            :tabindex="focusId === s.id ? 0 : -1"
            :aria-label="labelOf(s.id)"
            :aria-current="s.id === selectedShown || undefined"
            :aria-expanded="s.node.kind === 'phase' ? false : undefined"
            :title="labelOf(s.id)"
            @click="select(s.id)"
            @focus="onFocus($event, s.id)"
            @keydown="onNodeKey($event, s)"
          >
            <span class="graph__line">
              <UiRipenessDot v-if="draw.compact" :status="statusTone(s.state?.status)" :size="14" />
              <component :is="ICONS[s.node.kind]" class="graph__icon" aria-hidden="true" />
              <span class="graph__title">{{ words.get(s.id)?.title }}</span>
            </span>
            <span class="graph__line graph__meta" aria-hidden="true">
              <span class="graph__status"><UiRipenessDot :status="statusTone(s.state?.status)" :size="10" />{{ words.get(s.id)?.status }}</span>
              <!-- The attempt sits with the status, so the title keeps the card's whole width. -->
              <span v-if="words.get(s.id)?.attempt" class="graph__attempt">{{ words.get(s.id)?.attempt }}</span>
              <span v-if="s.node.kind === 'phase'">{{ words.get(s.id)?.steps }}</span>
              <span v-else-if="words.get(s.id)?.owner" class="graph__owner">{{ words.get(s.id)?.owner }}</span>
              <span v-if="clocks.get(s.id)?.time || words.get(s.id)?.time" class="graph__time">{{ clocks.get(s.id)?.time || words.get(s.id)?.time }}</span>
            </span>
          </button>
          <UiIconButton
            v-if="s.node.kind === 'phase' && s.node.phaseId"
            size="sm"
            tabindex="-1"
            class="graph__toggle"
            :label="t('graphUI.expand')"
            :aria-expanded="false"
            @click="toggle(s.node, true)"
          >
            <ChevronRight />
          </UiIconButton>
        </div>
      </div>

    </div>

    <ul v-if="!outline" class="graph__legend" :aria-label="t('graphUI.legend')">
      <li><svg width="22" height="8" aria-hidden="true"><path d="M1 4H21" class="edge edge--dependency" /></svg>{{ t('graphUI.edge.dependency') }}</li>
      <li><svg width="22" height="8" aria-hidden="true"><path d="M1 4H21" class="edge edge--history" /></svg>{{ t('graphUI.edge.history') }}</li>
      <li><svg width="22" height="8" aria-hidden="true"><path d="M1 4H21" class="edge edge--planned" /></svg>{{ t('graphUI.edge.planned') }}</li>
    </ul>
  </section>
</template>

<style scoped>
.graph { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--bg-canvas); }
.graph__notices {
  display: flex; flex: none; flex-wrap: wrap; gap: var(--space-1) var(--space-3);
  padding: var(--space-1) var(--space-3);
  font-size: var(--text-xs); color: var(--ripe-waiting-fg);
  border-bottom: 1px solid var(--line-soft);
}
.graph__critical { color: var(--accent-ink); }
.graph__region {
  display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2);
  padding: var(--space-1) var(--space-3);
  font-size: var(--text-xs); color: var(--fg-muted);
  border-bottom: 1px solid var(--line-soft);
}
.graph__region > span { flex: 1 1 220px; min-width: 0; }
.graph__region > :deep(.btn) { flex: none; }

.graph__frame {
  position: relative; flex: 1; min-height: 118px; overflow: clip;
  cursor: grab; touch-action: none; user-select: none;
  background-image: radial-gradient(circle, var(--line-soft) 1px, transparent 1px);
  background-size: 16px 16px;
}
.graph__frame.is-dragging { cursor: grabbing; }
.graph__world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
.graph__world.is-gliding { transition: transform var(--dur-med) var(--ease-out); }
@media (prefers-reduced-motion: reduce) {
  .graph__world.is-gliding { transition: none; }
}

.graph__edges { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
.edge { fill: none; stroke: var(--fg-subtle); stroke-width: 1.25; stroke-linejoin: round; }
.edge--history { stroke: var(--line-strong); stroke-dasharray: 5 4; }
.edge--planned { stroke: var(--fg-faint); stroke-dasharray: 1 4; stroke-linecap: round; stroke-width: 1.5; }
.edge.is-lit { stroke: var(--accent-ink); stroke-width: 2; stroke-dasharray: none; }
.is-dimming .edge:not(.is-lit) { opacity: .3; }
.arrow { stroke: none; fill: var(--fg-subtle); }
.arrow--history { fill: var(--line-strong); }
.arrow--planned { fill: var(--fg-faint); }
.arrow--lit { fill: var(--accent-ink); }

.graph__node { position: absolute; display: flex; }
.graph__button {
  flex: 1; min-width: 0;
  display: flex; flex-direction: column; justify-content: center; gap: 2px;
  padding: 0 var(--space-2);
  text-align: left; font-size: var(--text-xs); line-height: var(--leading-tight);
  color: var(--fg);
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
.graph__button:hover { background: var(--bg-hover); }
.graph__node.is-phase .graph__button { padding-inline-end: 28px; background: var(--bg-raised); border-color: var(--line-strong); }
.graph__node.tone-running .graph__button { border-color: var(--ripe-running); }
.graph__node.tone-error .graph__button { border-color: var(--ripe-error); }
.graph__node.is-planned .graph__button { border-style: dashed; background: transparent; color: var(--fg-muted); }
.graph__node.tone-archived .graph__button { color: var(--fg-muted); }
.graph__node.is-selected .graph__button, .graph__phase-title.is-selected { border-color: var(--accent-line); background: var(--accent-soft); }
.graph__node.is-hit .graph__button, .graph__phase-frame.is-hit { outline: 1px dashed var(--accent-line); outline-offset: 2px; }
.graph__node.is-lit .graph__button { border-color: var(--accent-ink); }
.is-dimming .graph__node:not(.is-lit) .graph__button { border-color: var(--line-soft); }
.graph__button:focus-visible, .graph__phase-title:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.graph__toggle { position: absolute; right: 4px; top: 50%; translate: 0 -50%; }

.graph__line { width: 100%; overflow: hidden; display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.graph__title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 560; }
.graph__icon { flex: none; width: 13px; height: 13px; color: var(--fg-subtle); }
.graph__attempt { flex: none; white-space: nowrap; }
.graph__meta { color: var(--fg-muted); font-size: var(--text-2xs); }
.graph__status { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.graph__owner { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.graph__time { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
.tone-running .graph__status, .graph__status.tone-running { color: var(--ripe-running-fg); }
.tone-waiting .graph__status, .graph__status.tone-waiting { color: var(--ripe-waiting-fg); }
.tone-error .graph__status, .graph__status.tone-error { color: var(--ripe-error-fg); }
.tone-done .graph__status, .graph__status.tone-done { color: var(--ripe-done-fg); }

/* Far out, a node keeps its mark and kind icon; its words stay in its label and tooltip. */
.is-compact .graph__meta { display: none; }
.is-compact .graph__title { font-size: var(--text-sm); }

.graph__phase-frame {
  position: absolute;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: color-mix(in oklab, var(--bg-panel) 45%, transparent);
}
.graph__phase-frame.is-lit { border-color: var(--accent-ink); }
.graph__phase-head { display: flex; align-items: center; gap: var(--space-1); height: 32px; padding: 0 var(--space-1); }
.graph__phase-title {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-2);
  height: 24px; padding: 0 var(--space-2);
  font-size: var(--text-xs); text-align: left; color: var(--fg);
  border: 1px solid transparent; border-radius: var(--radius-sm);
}
.graph__phase-title:hover { background: var(--bg-hover); }

.graph__legend {
  flex: none;
  display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3);
  margin: 0; padding: var(--space-1) var(--space-2);
  list-style: none; font-size: var(--text-2xs); color: var(--fg-muted);
  background: var(--bg-panel); border: 1px solid var(--line-soft); border-radius: var(--radius-sm);
  pointer-events: none;
}
.graph__legend li { display: flex; align-items: center; gap: var(--space-1); }

.graph__empty { margin: 0; padding: var(--space-6); text-align: center; color: var(--fg-muted); font-size: var(--text-sm); }

.graph__outline { flex: 1; min-height: 0; overflow: auto; margin: 0; padding: var(--space-2); list-style: none; }
.graph__outline li { display: flex; align-items: center; gap: var(--space-1); }
.graph__outline li.is-member { padding-inline-start: var(--space-6); }
.graph__row {
  flex: 1; min-width: 0;
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-3);
  padding: var(--space-1) var(--space-2);
  text-align: left; font-size: var(--text-xs); color: var(--fg-muted);
  border-radius: var(--radius-sm);
}
.graph__row:focus-visible { outline: 2px solid var(--focus-ring); }
.graph__row:hover { background: var(--bg-hover); }
.graph__row[aria-current] { background: var(--accent-soft); }
.graph__row-title, .graph__row-meta { overflow-wrap: anywhere; }
.graph__row-title { color: var(--fg); font-weight: 560; font-size: var(--text-sm); }
.graph__row-kind { color: var(--fg-subtle); }
</style>
