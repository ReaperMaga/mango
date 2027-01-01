<script setup>
import { ref } from 'vue'
import { CodeXml, FlaskConical, ScanEye, MessageCircleQuestion, GitFork } from 'lucide-vue-next'
import { slices, run, select, state, status, duration } from './run.js'

// Each boundary is measured from the beginning of the same simulated run.
const now = 1200
const stages = [
  { name: 'Build', icon: CodeXml },
  { name: 'Test', icon: FlaskConical },
  { name: 'Review', icon: ScanEye },
  { name: 'Waiting for you', icon: MessageCircleQuestion },
]
const history = {
  1: [[0, 180], [1, 240], [2, 300]],
  2: [[0, 600], [1, 720], [2, 840]],
  3: [[0, 840], [1, 1020], [2, now]],
  4: [[0, 960], [1, now]],
  5: [[0, 1080], [3, now]],
}
const tracks = slices.map(slice => {
  let start = slice.start
  const spans = (history[slice.id] ?? []).map(([index, end]) => {
    const span = {
      ...stages[index], end,
      width: (end - start) / now * 100 + '%',
      minutes: (end - start) / 60,
      label: `${stages[index].name} · ${start / 60}m–${end / 60}m`,
    }
    start = end
    return span
  })
  const after = slice.deps.map(id => slices.find(s => s.id === id).name).join(', ')
  return { slice, spans, after }
})

const plot = ref(null)
function move(event, step) {
  const rows = [...plot.value.querySelectorAll('button')]
  rows[(rows.indexOf(event.currentTarget) + step + rows.length) % rows.length].focus()
}
</script>

<template>
  <section ref="plot" aria-label="Slice timeline" class="timeline-plot">
    <div class="tracks heading" aria-hidden="true">
      <span>Slice</span>
      <div class="ruler">
        <span v-for="minute in [0,5,10,15,20]" :key="minute" :style="{ left: minute * 5 + '%' }">
          {{ minute }}m
        </span>
      </div>
      <span>Status</span>
      <span class="time">Elapsed</span>
    </div>
    <button
      v-for="({ slice, spans, after }) in tracks" :key="slice.id"
      type="button" class="tracks lane"
      :aria-current="run.selected === slice.id"
      :title="[slice.name, ...spans.map(s => s.label), ...(!spans.length ? ['After ' + after] : [])].join('\n')"
      @click="select(slice.id)"
      @keydown.up.stop.prevent="move($event, -1)"
      @keydown.down.stop.prevent="move($event, 1)"
    >
      <span class="row task">
        <component :is="slice.icon" aria-hidden="true" />
        <span class="m-cut">{{ slice.name }}</span>
      </span>
      <span class="bar" :class="'bar-' + state(slice)">
        <template v-if="spans.length">
          <span
            v-for="span in spans" :key="span.end"
            class="segment"
            :class="{ current: span.end === now && !(slice.id === 5 && run.answer) }"
            :title="span.label"
            :style="{ width: span.width, marginLeft: span === spans[0] ? slice.start / now * 100 + '%' : null }"
          >
            <span class="sr-only">{{ span.label }}</span>
            <span class="inside" aria-hidden="true">
              <component :is="span.icon" />
              <span>{{ span.minutes }}m</span>
            </span>
          </span>
        </template>
        <span v-else class="row after">
          <GitFork aria-hidden="true" /><span class="m-cut description">After {{ after }}</span>
          <span class="compact">After {{ slice.deps.length > 1 ? slice.deps.length + ' slices' : after }}</span>
        </span>
      </span>
      <span class="row condition" :class="'status-' + state(slice)">
        <RipenessDot :status="state(slice)" />
        <span>{{ status(slice) }}</span>
      </span>
      <span class="time">{{ duration(slice) || '—' }}</span>
    </button>
    <div class="legend">
      <span v-for="stage in stages" :key="stage.name" class="row">
        <component :is="stage.icon" aria-hidden="true" />{{ stage.name }}
      </span>
    </div>
  </section>
</template>

<style scoped>
.timeline-plot {
  --gutter: var(--space-6);
  --track-gap: var(--space-8);
  --columns: clamp(144px, 16vw, 232px) minmax(0, 1fr) 100px 48px;
  --row-size: clamp(32px, 5.55vh, 52px);
  --bar-size: clamp(22px, 3.2vh, 28px);
  flex: none;
  font-size: var(--text-xs);
  line-height: var(--lh-xs);
}
.tracks {
  display: grid;
  grid-template-columns: var(--columns);
  align-items: center;
  column-gap: var(--track-gap);
  padding: 0 var(--gutter);
  border-bottom: 1px solid var(--line-soft);
  text-align: left;
  width: 100%;
}
.heading, .legend {
  height: var(--h-bar);
  color: var(--fg-muted);
}
.time { text-align: right; }
.ruler { position: relative; height: 100%; }
.ruler span {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
}
.ruler::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: var(--space-1);
  background: repeating-linear-gradient(to right, var(--line-strong) 0 1px, transparent 1px 5%);
  border-inline-end: 1px solid var(--line-strong);
}
.lane {
  height: var(--row-size);
  transition: background-color var(--dur-fast) var(--ease-out);
}
.lane:focus-visible { outline-offset: -2px; }
.lane:hover { background: var(--bg-hover); }
.lane[aria-current="true"] { background: var(--bg-active); }
.task { min-width: 0; font-size: var(--text-sm); }
.lane[aria-current="true"] .task { font-weight: var(--strong); }
.task svg, .lane .time { color: var(--fg-muted); }
.bar {
  --tone: var(--fg-subtle);
  display: flex;
  position: relative;
  align-items: center;
  min-width: 0;
  height: 100%;
}
.bar::before {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px 25%);
  border-inline-end: 1px solid var(--line-strong);
}
.segment { position: relative;
  container-type: inline-size;
  flex: none;
  display: grid;
  align-items: center;
  height: var(--bar-size);
  padding-inline-end: 2px;
}
.segment:last-child { padding: 0; }
.bar-done .segment { --tone: var(--ripe-done); }
.bar-running .current { --tone: var(--ripe-running); }
.bar-waiting .current { --tone: var(--ripe-waiting); }
.inside {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  color: var(--fg);
  background: color-mix(in oklab, var(--tone) 18%, var(--bg-canvas));
  border: 1px solid color-mix(in oklab, var(--tone) 35%, var(--bg-canvas));
  border-radius: var(--radius-xs);
}
.segment:hover .inside { border-color: var(--tone); }
.inside svg { color: color-mix(in oklab, var(--tone) 68%, var(--fg)); }
.bar-waiting .current .inside {
  background-image: repeating-linear-gradient(120deg, transparent 0 5px, color-mix(in oklab, var(--tone) 10%, transparent) 5px 7px);
}
.after {
  position: relative;
  margin-left: var(--space-4);
  min-width: 0;
  color: var(--fg-muted);
  padding: var(--space-1);
  background: var(--bg-canvas);
}
.after svg { transform: rotate(90deg); }
.compact { display: none; }
.legend {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-6);
}
.legend svg, .inside svg, .after svg { width: 14px; height: 14px; }
@container (max-width: 58px) {
  .inside span { display: none; }
}
@container (max-width: 18px) {
  .inside svg { display: none; }
}
@media (max-height: 700px) {
  .heading, .legend { height: var(--h-ctl); }
}
@media (max-width: 1000px) {
  .timeline-plot { --gutter: var(--space-4); --track-gap: var(--space-5); }
}
@media (min-width: 761px) and (max-width: 900px) {
  .timeline-plot { --columns: 136px minmax(0,1fr) 92px 48px; }
  .task, .condition { gap: var(--space-1); }
}
@media (max-width: 720px) {
  .timeline-plot {
    --track-gap: var(--space-4);
    --columns: 136px minmax(0, 1fr) 100px;
  }
  .time { display: none; }
}
@media (max-width: 520px) {
  .timeline-plot {
    --gutter: var(--space-3);
    --columns: 96px minmax(0, 1fr) 84px;
  }
  .task { font-size: var(--text-xs); }
  .ruler span:last-child { transform: translate(-80%, -50%); }
  .task svg, .after svg, .ruler span:nth-child(even) { display: none; }
  .description { display: none; }
  .compact { display: inline; }
  .condition, .legend .row { gap: var(--space-1); }
  .legend { gap: var(--space-3); }
  .after { margin-left: var(--space-1); }
}
</style>
