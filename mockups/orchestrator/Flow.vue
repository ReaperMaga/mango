<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { Activity, ChevronDown, ChevronUp, GitCommitHorizontal, FlaskConical, MessageCircleQuestion, MessageSquare, Minus, Plus, Scan, Pause, ListFilter } from 'lucide-vue-next'
import { run, slices, byId, state, status, duration, events, select } from './run.js'

const viewport = ref()
const width = ref(0)
const height = ref(0)
const zoom = ref(1)
const hover = ref()
const collapsed = ref(false)
const filtered = ref(false)
const activity = computed(() => filtered.value ? events.value.filter(e => e[1] === run.selected) : events.value)
const icons = { commit: GitCommitHorizontal, test: FlaskConical, question: MessageCircleQuestion, answer: MessageSquare, pause: Pause }

let observer
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    width.value = Math.round(entry.contentRect.width)
    height.value = Math.round(entry.contentRect.height)
  })
  observer.observe(viewport.value)
})
onBeforeUnmount(() => observer?.disconnect())

// Logical ranks stay the same as the map turns from left-to-right to top-to-bottom.
const layout = computed(() => {
  const vertical = width.value < 736
  const w = Math.max(vertical ? 344 : 632, width.value)
  const h = Math.max(vertical ? 340 : 256, height.value)
  const narrow = vertical ? w < 490 : w < 832
  const boxW = vertical ? Math.min(172, Math.floor((w - 36) / 3)) : Math.min(208, Math.floor(w * .193))
  const boxH = (vertical ? h < 450 : h < 352) ? 58 : narrow ? 68 : 80
  const positions = [[0, 0], [1, -1], [1, 0], [1, 1], [2, -1], [2, 0], [3, 0]]
  const flow = vertical ? h : w
  const pad = (vertical ? boxH : boxW) / 2 + (vertical ? 12 : Math.min(w * .045, 120))
  const step = (flow - pad * 2) / 3
  const breadth = vertical ? (w - boxW) / 2 - 8 : Math.min(176, (h - boxH - 52) * .414)
  const nodes = positions.map(([rank, offset], i) => {
    const axis = Math.round(pad + step * rank)
    const cross = Math.round((vertical ? w : h - 12) / 2 + offset * breadth)
    return { s: byId(i+1), x: vertical ? cross : axis, y: vertical ? axis : cross }
  })
  const paths = []
  for (const n of nodes) {
    for (const dep of n.s.deps) {
      const prev = nodes[dep - 1]
      const a = vertical ? prev.y + boxH/2 : prev.x + boxW/2
      const b = vertical ? n.y - boxH/2 : n.x - boxW/2
      const u = vertical ? prev.x : prev.y
      const v = vertical ? n.x : n.y
      // A long dependency stays in its own lane until the final junction.
      const turn = dep === 4 ? a + step : a
      const bend = (b - turn) * .54
      const point = (p, q) => vertical ? q + ',' + p : p + ',' + q
      const d = 'M' + point(a,u) + ' L' + point(turn,u) + ' C' + point(turn + bend, u) + ' ' + point(b - bend,v) + ' ' + point(b,v)
      paths.push({ d, dep, id: n.s.id })
    }
  }
  return { w, h, nodes, paths, boxW, boxH, vertical, narrow, tiny: boxW < 138 }
})
function resize(value) {
  const el = viewport.value
  const x = (el.scrollLeft + el.clientWidth / 2) / zoom.value
  const y = (el.scrollTop + el.clientHeight / 2) / zoom.value
  zoom.value = Math.min(2, Math.max(.75, value))
  nextTick(() => el.scrollTo(x * zoom.value - el.clientWidth / 2, y * zoom.value - el.clientHeight / 2))
}
let drag
function grab(e) {
  if (e.target.closest('button') || e.pointerType !== 'mouse') return
  const el = viewport.value
  el.setPointerCapture(e.pointerId)
  drag = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
}
function release() { drag = null }
function pan(e) { if (drag) viewport.value.scrollTo(drag.x - e.clientX, drag.y - e.clientY) }
function openEvent(id) {
  if (id) select(id)
  else run.dialog = 'details'
}
</script>

<template>
  <div class="board">
    <div class="canvas">
      <div ref="viewport" class="viewport" aria-label="Slice dependencies" role="region"
        @pointerdown="grab" @pointermove="pan" @lostpointercapture="release" @pointerup="release">
        <div class="stage" :style="{ width: layout.w * zoom + 'px', height: layout.h * zoom + 'px' }">
          <div class="drawing" :class="{ narrow: layout.narrow, tiny: layout.tiny, vertical: layout.vertical }"
            :style="{ width: layout.w + 'px', height: layout.h + 'px', transform: 'scale(' + zoom + ')', '--bw': layout.boxW + 'px', '--bh': layout.boxH + 'px' }">
            <svg class="wires" width="100%" height="100%" aria-hidden="true">
              <path v-for="p in layout.paths" :key="p.dep + '-' + p.id" :d="p.d"
                :class="[state(byId(p.id)), { lit: hover && (hover === p.id || hover === p.dep) }]" />
            </svg>
            <button v-for="{ s, x, y } in layout.nodes" :key="s.id" class="node" :class="state(s)"
              :data-id="s.id" :style="{ left: x + 'px', top: y + 'px' }"
              :aria-current="run.selected === s.id" :title="s.name + ' · ' + s.summary"
              @click="select(s.id)" @mouseenter="hover = s.id" @mouseleave="hover = null">
              <span v-if="s.deps.length" class="port entry" />
              <span class="row node-title"><component :is="s.icon" /><span>{{ s.name }}</span></span>
              <span class="row node-state" :class="'status-' + state(s)">
                <RipenessDot :status="state(s)" />{{ status(s) }}
                <span v-if="duration(s)" class="m-quiet time">{{ duration(s) }}</span>
              </span>
              <span v-if="s.id !== 7" class="port exit" />
            </button>
          </div>
        </div>
      </div>
      <div v-if="!layout.vertical || layout.w > 540" class="zoom row">
        <IconButton label="Zoom out" :disabled="zoom <= .75" @click="resize(zoom - .25)"><Minus /></IconButton>
        <button class="percent" title="Reset zoom" @click="resize(1)">{{ Math.round(zoom * 100) }}%</button>
        <IconButton label="Zoom in" :disabled="zoom >= 2" @click="resize(zoom + .25)"><Plus /></IconButton>
        <IconButton label="Fit map" @click="resize(Math.min(width / layout.w, height / layout.h, 1))"><Scan /></IconButton>
      </div>
    </div>

    <section class="feed" :class="{ folded: collapsed }" aria-label="Activity">
      <div class="row feed-head">
        <button class="row" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
          <Activity /><strong>Activity</strong>
          <span v-if="filtered" class="m-second">{{ byId(run.selected).name }}</span>
        </button>
        <div class="m-grow" />
        <UiButton v-if="!collapsed" variant="ghost" size="sm" :aria-pressed="filtered" @click="filtered = !filtered">
          <ListFilter />{{ filtered ? 'Selected slice' : 'All slices' }}
        </UiButton>
        <IconButton :label="collapsed ? 'Show activity' : 'Collapse activity'" @click="collapsed = !collapsed">
          <ChevronUp v-if="collapsed" /><ChevronDown v-else />
        </IconButton>
      </div>
      <div v-if="!collapsed" class="events" :key="filtered + '-' + events.length">
        <button v-for="([time, id, type, text], i) in activity" :key="i" class="event" @click="openEvent(id)">
          <time class="m-small m-quiet">{{ time }}</time>
          <AgentIcon v-if="['claude','codex'].includes(type)" :agent="type" />
          <component v-else :is="icons[type]" :class="{ 'is-wait': type === 'question' && !run.answer, 'is-done': type === 'commit' }" />
          <span class="m-cut">{{ id ? byId(id).name : 'Whole run' }}</span>
          <span class="m-cut m-second" :title="text">{{ text }}</span>
        </button>
        <p v-if="!activity.length" class="m-second">This slice hasn’t started yet.</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.board { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.canvas {
  position: relative; flex: 1; min-height: 0; overflow: hidden;
  background-color: var(--bg-inset);
  background-image: radial-gradient(circle, color-mix(in oklab, var(--line-strong) 58%, transparent) 1px, transparent 1px);
  background-size: 20px 20px;
}
.viewport { position: absolute; inset: 0; display: grid; overflow: auto; cursor: grab; }
.viewport:active { cursor: grabbing; }
.stage { position: relative; margin: auto; overflow: hidden; }
.drawing { position: absolute; transform-origin: 0 0; }
.wires path { stroke: var(--line-strong); stroke-width: 1.6; fill: none; }
.wires .queued { stroke-dasharray: 5 5; }
.wires .done { stroke: color-mix(in oklab, var(--ripe-done) 65%, var(--line)); }
.wires :is(.running, .waiting) { stroke: color-mix(in oklab, var(--ripe-running) 72%, var(--line)); }
.wires .waiting { stroke: var(--ripe-waiting); }
.wires .lit { stroke: var(--fg-muted); stroke-width: 2; }
.node {
  position: absolute; width: var(--bw); height: var(--bh); transform: translate(-50%,-50%);
  display: grid; align-content: center; gap: var(--space-2); padding: 0 var(--space-4);
  border-radius: var(--radius-lg); border: 1px solid var(--line-strong);
  background: var(--bg-canvas); transition: border-color var(--dur-fast), background var(--dur-fast);
  --color: var(--line-strong);
}
.node.running { --color: var(--ripe-running); }
.node.waiting { --color: var(--ripe-waiting); }
.node.done { --color: var(--ripe-done); }
.node.queued { color: var(--fg-muted); border-style: dashed; }
.node:hover { border-color: var(--fg-subtle); background: var(--bg-raised); }
.node[aria-current="true"] { border-color: var(--color); outline: 1px solid var(--color); background: color-mix(in oklab, var(--color) 7%, var(--bg-canvas)); }
.node:is(.queued,.idle)[aria-current="true"] { --color: var(--fg-muted); border-style: solid; }
.node:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; }
.node-title { white-space: nowrap; font-weight: var(--strong); font-size: var(--text-lg); }
.node-title svg { color: var(--fg-muted); }
.node-state { font-size: var(--text-xs); line-height: var(--lh-xs); }
.node-state .time { margin-left: auto; }
.port { width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--line-strong); background: var(--bg-canvas); position: absolute; }
.entry { top: calc(50% - 4px); left: -5px; border-color: var(--color); }
.exit { top: calc(50% - 4px); right: -5px; }
.node.done .exit { border-color: var(--color); }
.vertical .entry { left: calc(50% - 4px); top: -5px; }
.vertical .exit { top: auto; left: calc(50% - 4px); bottom: -5px; }
.vertical.narrow .node-title { font-size: var(--text-xs); }
.narrow .node { padding-inline: var(--space-2); gap: var(--space-1); }
.narrow .node-title { font-size: var(--text-sm); }
.narrow .row { gap: var(--space-1); }
.narrow .time, .tiny .node-title svg { display: none; }
.tiny .node-title { font-size: var(--text-xs); }
.zoom { position: absolute; right: 16px; bottom: 16px; background: var(--bg-canvas); border: 1px solid var(--line); padding: 2px; gap: 2px; border-radius: var(--radius-sm); }
.percent { color: var(--fg-muted); width: 44px; height: var(--h-row); font-size: var(--text-xs); }
.percent:hover { color: var(--fg); }
.feed { border-top: 1px solid var(--line-soft); height: clamp(164px, 26vh, 256px); display: flex; flex-direction: column; }
.folded { height: var(--h-two); }
.feed-head { padding: 0 var(--space-4) 0 var(--space-6); height: var(--h-two); flex: none; }
.feed-head button > svg { color: var(--fg-muted); }
.events { overflow: auto; padding: 0 var(--space-4) var(--space-2); }
.events p { padding: var(--space-2); }
.event { display: grid; width: 100%; gap: var(--space-3); padding: 0 var(--space-2); align-items: center; grid-template-columns: 64px 16px 128px 1fr; height: var(--h-ctl); text-align: left; border-radius: var(--radius-sm); }
.event:hover { background: var(--bg-hover); }
@media (max-width: 1150px), (max-height: 720px) {
  .feed { height: 132px; }
  .feed-head, .folded { height: var(--h-bar); }
  .events { padding-inline: var(--space-2); }
  .feed-head { padding-inline: var(--space-4) var(--space-2); }
  .event { gap: var(--space-2); grid-template-columns: 60px 16px 106px 1fr; height: var(--h-row); }
  .zoom { right: 8px; bottom: 8px; }
}
@media (min-width: 761px) and (max-width: 880px) {
  .event { grid-template-columns: 56px 16px 98px 1fr; font-size: var(--text-xs); }
}
@media (max-width: 760px) {
  .zoom { display: none; }
  .event { grid-template-columns: 16px 98px 1fr; font-size: var(--text-xs); }
  .event time { display: none; }
}
</style>
