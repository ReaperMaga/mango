<script setup lang="ts">
import { Minus, Plus, Scan } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { rowsOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { sliceBeside, sliceMap } from '~/utils/sliceMap'

const props = defineProps<{ run: SliceRun; asking: string[]; now: number; selected: string | null }>()
defineEmits<{ select: [id: string] }>()
const { t, span, row } = useSliceWords(() => props.run.projectPath)
const { icon, status } = useSliceMapWords(() => props.run)
const viewport = ref<HTMLElement>()
const room = ref({ width: 0, height: 0 })
const layout = computed(() => sliceMap(props.run.slices, room.value.width, room.value.height))
const rows = computed(() => new Map(rowsOf(props.run, props.asking).map((r, i) => {
  const s = props.run.slices[i]!
  const start = s.startedAt ?? s.now?.at
  const stop = s.endedAt ?? (props.run.status === 'running' ? props.now : props.run.rest?.at ?? props.run.updatedAt)
  const time = start === undefined ? '' : span(stop - start)
  const titles = s.after.map(id => props.run.slices.find(p => p.id === id)?.title).filter(Boolean)
  const after = titles.length && r.does.code !== 'after' ? t('slices.doing.after', { titles: titles.join(', ') }) : ''
  const label = [r.title, plain(row(r, props.now)), after].filter(Boolean).join(', ')
  return [r.id, { ...r, label, time, status: status(r), icon: icon(r) }]
})))
const nodes = computed(() => layout.value.nodes.map(n => ({ ...n, r: rows.value.get(n.id)! })))
const hovered = ref<string>()
const focused = ref<string>()
const lit = computed(() => hovered.value ?? focused.value)

let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (!entry?.contentRect.width || !entry.contentRect.height) return
    const { width, height } = entry.contentRect
    room.value = { width: Math.floor(width), height: Math.floor(height) }
  })
  // Measure outside the scrollbars. Otherwise fitting the drawing can change its own bounds.
  observer.observe(viewport.value!.parentElement!)
})
onBeforeUnmount(() => observer.disconnect())

const element = (id: string) => viewport.value?.querySelector<HTMLElement>(`[data-slice="${CSS.escape(id)}"]`)
function show(id: string) {
  element(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function focus(id: string | null) {
  const node = id && element(id)
  if (node) node.focus()
  else viewport.value?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()
}
defineExpose({ show, focus })
watch([() => props.selected, room], ([id]) => { if (id) show(id) }, { flush: 'post' })

const zoom = ref<number | 'fit'>(1)
const fit = computed(() => Math.min(1, room.value.width / layout.value.w, room.value.height / layout.value.h) || 1)
const scale = computed(() => zoom.value === 'fit' ? fit.value : zoom.value)
const controls = computed(() => layout.value.zoomBar || fit.value < 1 || scale.value !== 1)
const minimum = computed(() => Math.min(.75, fit.value))
const tabbed = computed(() => props.selected && rows.value.has(props.selected) ? props.selected : nodes.value[0]?.id)

/** Keep the same point in the middle when changing scale. A fitted map is centred with auto margins. */
function resize(value: number | 'fit') {
  const el = viewport.value!
  const x = el.scrollWidth <= el.clientWidth ? layout.value.w / 2 : (el.scrollLeft + el.clientWidth / 2) / scale.value
  const y = el.scrollHeight <= el.clientHeight ? layout.value.h / 2 : (el.scrollTop + el.clientHeight / 2) / scale.value
  zoom.value = value === 'fit' ? value : Math.min(2, Math.max(minimum.value, value))
  void nextTick(() => el.scrollTo(x * scale.value - el.clientWidth / 2, y * scale.value - el.clientHeight / 2))
}
function wheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  resize(scale.value * Math.exp(-e.deltaY * .002))
}
function keys(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  const id = (e.target as HTMLElement).dataset.slice
  if (e.key === '+' || e.key === '=') resize(scale.value + .25)
  else if (e.key === '-') resize(scale.value - .25)
  else if (e.key === '0') resize('fit')
  else if (e.key === '1') resize(1)
  else if (id && (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')) {
    const next = e.key === 'Home' ? nodes.value[0]?.id : e.key === 'End' ? nodes.value.at(-1)?.id : sliceBeside(layout.value, id, e.key)
    if (next) element(next)?.focus()
  } else return
  e.preventDefault()
}

let drag: { x: number; y: number } | null = null
function grab(e: PointerEvent) {
  if (e.button || e.pointerType !== 'mouse' || (e.target as Element).closest('button')) return
  const el = viewport.value!
  el.setPointerCapture(e.pointerId)
  drag = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
}
function pan(e: PointerEvent) {
  if (drag) viewport.value!.scrollTo(drag.x - e.clientX, drag.y - e.clientY)
}
function release() { drag = null }
</script>

<template>
  <div class="canvas" @keydown="keys">
    <div ref="viewport" class="viewport" :class="{ controls }" :aria-label="t('slices.map.dependencies')" role="region"
      @pointerdown="grab" @pointermove="pan" @lostpointercapture="release" @pointerup="release" @wheel="wheel">
      <div class="stage" :style="{ width: layout.w * scale + 'px', height: layout.h * scale + 'px' }">
        <div class="drawing" :class="{ narrow: layout.boxW < 172, short: layout.boxH === 58, vertical: layout.vertical }"
          :style="{ width: layout.w + 'px', height: layout.h + 'px', transform: 'scale(' + scale + ')', '--bw': layout.boxW + 'px', '--bh': layout.boxH + 'px' }">
          <svg class="wires" width="100%" height="100%" aria-hidden="true">
            <path v-for="p in layout.paths" :key="p.from + ':' + p.to" :d="p.d"
              :class="[rows.get(p.to)?.dot, { lit: lit === p.to || lit === p.from }]" />
          </svg>
          <button v-for="{ id, x, y, entry, exit, r } in nodes" :key="id" type="button" class="node" :class="r.dot"
            :data-slice="id" :style="{ left: x + 'px', top: y + 'px' }" :tabindex="id === tabbed ? 0 : -1"
            :aria-current="id === selected" :aria-label="r.label" :title="r.label"
            @click="$emit('select', id)" @mouseenter="hovered = id" @mouseleave="hovered = undefined"
            @focus="focused = id" @blur="focused = undefined">
            <span v-if="entry" class="port entry" />
            <span class="m-acts m-name node-title"><component :is="r.icon" aria-hidden="true" /><span>{{ r.title }}</span></span>
            <span class="m-acts m-small node-state">
              <UiRipenessDot :status="r.dot" aria-hidden="true" /><span class="m-cut">{{ r.status }}</span>
              <span v-if="r.time" class="m-quiet time">{{ r.time }}</span>
            </span>
            <span v-if="exit" class="port exit" />
          </button>
        </div>
      </div>
    </div>
    <div v-if="controls" class="zoom m-acts">
      <UiIconButton :label="t('files.image.zoomOut')" shortcut="-" :disabled="scale <= minimum" @click="resize(scale - .25)"><Minus /></UiIconButton>
      <UiButton variant="ghost" size="sm" class="percent" :title="t('files.image.actualTitle')" @click="resize(1)">{{ Math.round(scale * 100) }}%</UiButton>
      <UiIconButton :label="t('files.image.zoomIn')" shortcut="+" :disabled="scale >= 2" @click="resize(scale + .25)"><Plus /></UiIconButton>
      <UiIconButton :label="t('slices.map.fit')" shortcut="0" @click="resize('fit')"><Scan /></UiIconButton>
    </div>
  </div>
</template>

<style scoped>
.canvas {
  position: relative; flex: 1; min-height: 0; min-width: 0; overflow: hidden;
  background-color: var(--bg-inset);
  background-image: radial-gradient(circle, color-mix(in oklab, var(--line-strong) 58%, transparent) 1px, transparent 1px);
  background-size: 20px 20px;
}
.viewport { position: absolute; inset: 0; display: grid; overflow: auto; cursor: grab; scroll-padding: 12px; }
.viewport.controls { scroll-padding-bottom: 56px; }
.viewport:active { cursor: grabbing; }
.stage { position: relative; margin: auto; overflow: clip; }
.drawing { position: absolute; transform-origin: 0 0; }
.wires path { stroke: var(--line-strong); stroke-width: 1.6; fill: none; }
.wires .idle { stroke-dasharray: 5 5; }
.wires .done { stroke: color-mix(in oklab, var(--ripe-done) 65%, var(--line)); }
.wires .running { stroke: color-mix(in oklab, var(--ripe-running) 72%, var(--line)); }
.wires .waiting { stroke: var(--ripe-waiting); }
.wires .lit { stroke: var(--fg-muted); stroke-width: 2; }
.node {
  position: absolute; width: var(--bw); height: var(--bh); transform: translate(-50%,-50%);
  display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; gap: var(--space-2); padding: 0 var(--space-4);
  border-radius: var(--radius-lg); border: 1px solid var(--line-strong); text-align: left;
  background: var(--bg-canvas); transition: border-color var(--dur-fast), background var(--dur-fast);
  --color: var(--line-strong); --ink: var(--fg-muted);
}
.node.running { --color: var(--ripe-running); --ink: var(--ripe-running-fg); }
.node.waiting { --color: var(--ripe-waiting); --ink: var(--ripe-waiting-fg); }
.node.done { --color: var(--ripe-done); --ink: var(--ripe-done-fg); }
.node.idle { color: var(--fg-muted); border-style: dashed; }
.node:hover { border-color: var(--fg-subtle); background: var(--bg-raised); }
.node[aria-current="true"] { border-color: var(--color); outline: 1px solid var(--color); background: color-mix(in oklab, var(--color) 7%, var(--bg-canvas)); }
.node.idle[aria-current="true"] { --color: var(--fg-muted); border-style: solid; }
.node:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; }
.node-title { font-size: var(--text-lg); line-height: var(--lh-sm); }
.node-title span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.node-title svg { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-muted); }
.node-state { color: var(--ink); }
.time { margin-left: auto; white-space: nowrap; }
.port { width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--line-strong); background: var(--bg-canvas); position: absolute; }
.entry { top: calc(50% - 4px); left: -5px; border-color: var(--color); }
.exit { top: calc(50% - 4px); right: -5px; }
.node.done .exit { border-color: var(--color); }
.vertical .entry { left: calc(50% - 4px); top: -5px; }
.vertical .exit { top: auto; left: calc(50% - 4px); bottom: -5px; }
:is(.narrow, .short) .node { padding-inline: var(--space-2); gap: var(--space-1); }
:is(.narrow, .short) .m-acts { gap: var(--space-1); }
.narrow .node-title { font-size: var(--text-sm); line-height: var(--lh-xs); }
.short .node-title, .vertical.narrow .node-title { font-size: var(--text-xs); line-height: var(--lh-xs); }
.narrow .time { display: none; }
.zoom { position: absolute; right: 16px; bottom: 16px; background: var(--bg-canvas); border: 1px solid var(--line); padding: 2px; gap: 2px; border-radius: var(--radius-sm); }
.percent { width: 44px; font-size: var(--text-xs); }
@media (max-width: 1150px), (max-height: 720px) {
  .zoom { right: 8px; bottom: 8px; }
}
</style>
