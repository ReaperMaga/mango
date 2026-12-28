<script setup lang="ts">
import { ArrowLeft, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw, Scan, Tags, UsersRound } from 'lucide-vue-next'
import type { RunData } from '~/composables/runWorkspace'
import { useRunPeople } from '~/composables/runPeople'
import { useStepWords } from '~/composables/runStepWords'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestrator } from '~/stores/orchestrator'
import { officeAgents, type OfficeLabels } from '~/utils/officeLayout'
import { officeHandoff } from '~/utils/officeActivity'
import { runBrief } from '~/utils/runBrief'
import { runHeader } from '~/utils/orchestratorView'
import { graphTitle } from '~/utils/runGraph'

const props = defineProps<{ data: RunData; active: boolean }>()
const ws = useWorkspace()
const orch = useOrchestrator()
const ui = runView(props.data.run)
const run = computed(() => props.data.run)
const { t, who, doer, stateText, phaseName } = useStepWords(() => props.data)
const title = computed(() => graphTitle(runHeader(run.value).title))
const stats = computed(() => orch.statsOf(run.value.id))
const brief = computed(() => stats.value && runBrief(run.value, stats.value, !!orch.pausing[run.value.id]))
const progress = computed(() => {
  const phase = stats.value?.phase
  const label = phase == null ? '' : phaseName(run.value.phases[phase])
  return [brief.value && stateText(brief.value.state), label].filter(Boolean).join(' · ')
})
const people = useRunPeople(() => props.data, () => stats.value)
const names = computed(() => people.value.map(p => who(p.id)))
const member = computed(() => people.value.findIndex(p => p.id === ui.desk))
const working = computed(() => people.value.map(p => p.dot === 'running'))
const paused = computed(() => !props.active || run.value.status !== 'running' || !!run.value.archived ||
  ['remote-stale', 'unknown'].includes(props.data.projection.live.freshness))
const labels = computed<OfficeLabels>(() => ({
  workers: t('teamUI.office.workers'), reviewers: t('teamUI.office.reviewers'),
  plan: t('teamUI.office.plan'), build: t('teamUI.office.build'), review: t('teamUI.office.review'),
}))
// Remote snapshots replace the record. Only rebuild the scene if the seating changes.
const crew = computed<ReturnType<typeof officeAgents>>(previous => {
  const team = run.value.personas
  if (previous && previous.length === team.length && team.every((p, i) => previous[i]?.id === p.id && previous[i]?.role === p.role)) return previous
  return officeAgents(team)
})
const visible = ref(true)
const canvas = ref<HTMLCanvasElement>()
const pins = ref<HTMLElement>()
const tags = ref(true)
const zoom = ref(100)
const status = ref<'loading' | 'ready' | 'failed'>('loading')
let room: ReturnType<typeof import('~/office/view').createOffice> | undefined

function select(index: number) {
  const desk = people.value[index]?.id ?? null
  ui.desk = desk
  ui.selected = null
  if (desk) ws.openTool('run')
}
function reset() {
  if (ui.desk) select(-1)
  else room?.reset()
}
function key(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || !props.active) return
  switch (e.key) {
    case 'Escape': case '0': reset(); break
    case '+': case '=': room?.zoom(1.2); break
    case '-': room?.zoom(1 / 1.2); break
    case 'ArrowLeft': room?.rotate(-.25); break
    case 'ArrowRight': room?.rotate(.25); break
    default: return
  }
  e.preventDefault()
  e.stopPropagation()
}

function failed() {
  status.value = 'failed'
  room?.dispose()
  room = undefined
}
function retry() {
  status.value = 'loading'
}
// Loading the workbench, or a run's default graph, never imports Three.js.
watch([canvas, pins], async ([surface, markers], _, onCleanup) => {
  if (!surface || !markers) return
  // In a split the inactive pane can still be on screen. Draw it once on
  // changes, and suspend the scene entirely when it is covered or hidden.
  const observer = new IntersectionObserver(([entry]) => { visible.value = !!entry?.isIntersecting })
  observer.observe(surface)
  let alive = true
  onCleanup(() => {
    alive = false
    observer.disconnect()
    room?.dispose()
    room = undefined
  })
  try {
    const [{ createOffice }] = await Promise.all([import('~/office/view'), document.fonts.ready])
    if (!alive) return
    const view = createOffice(surface, markers, crew.value, labels.value, {
      get paused() { return paused.value },
      get visible() { return visible.value },
      get member() { return member.value },
      get working() { return working.value },
    }, select, value => { zoom.value = value }, failed)
    if (status.value === 'failed') return
    room = view
    if (member.value >= 0) room.focus(member.value)
    status.value = 'ready'
  } catch {
    if (alive) failed()
  }
}, { flush: 'post' })
watch([crew, labels], () => {
  room?.populate(crew.value, labels.value)
  if (member.value >= 0) room?.focus(member.value)
  else ui.desk = null
}, { flush: 'post' })
watch(member, i => room?.focus(i), { flush: 'post' })
watch([visible, paused, tags, names, working], () => room?.refresh(), { flush: 'post' })
watch(() => new Set([...props.data.steps.all.values()].filter(s => s.state === 'run').map(s => s.id)), (active, previous) => {
  if (!room || !props.active || paused.value || !active.size) return
  const transfer = officeHandoff(props.data.steps, previous, doer)
  if (!transfer) return
  const index = (id: string) => crew.value.findIndex(p => p.id === id)
  room.handoff(index(transfer.from), index(transfer.to))
}, { flush: 'post' })
</script>

<template>
  <section class="office" :aria-label="t('teamUI.look.office')" @keydown="key">
    <div v-if="status === 'failed'" class="office__fallback">
      <p class="m-note" role="status">{{ t('teamUI.office.unavailable') }}</p>
      <div class="m-acts">
        <UiButton @click="retry">{{ t('teamUI.office.retry') }}</UiButton>
        <UiButton @click="ui.look = 'graph'">{{ t('teamUI.look.graph') }}</UiButton>
      </div>
      <button v-for="(p, i) in people" :key="p.id" type="button" class="m-row is-two" @click="select(i)">
        <UiRipenessDot :status="p.dot" />
        <span class="m-row__m"><span class="m-row__t">{{ names[i] }}</span><span class="m-row__s">{{ p.activity }}</span></span>
      </button>
    </div>
    <template v-else>
      <canvas ref="canvas" class="office__canvas" tabindex="0" :aria-label="t('teamUI.office.hint')" />
      <div v-if="status === 'loading'" class="office__loading m-quiet" role="status">{{ t('teamUI.office.loading') }}</div>
      <div ref="pins" class="office__pins">
        <button
          v-for="(p, i) in people" v-show="tags && (member === -1 || member === i)" :key="p.id" type="button"
          class="office__pin" :class="{ chosen: member === i }"
          :aria-label="[names[i], p.activity].join(' · ')" :title="[names[i], p.activity].join(' · ')" @click="select(i)"
        >
          <UiRipenessDot :size="14" :status="p.dot" /><span class="m-cut">{{ names[i] }}</span>
        </button>
      </div>
      <div class="office__heading" :class="{ closer: zoom > 110 }">
        <UiButton v-if="member >= 0" size="sm" @click="reset"><ArrowLeft />{{ t('teamUI.office.desks') }}</UiButton>
        <div v-else class="office__info">
          <h1 class="m-h1 m-cut" :title="title">{{ title }}</h1>
          <div class="m-small m-second m-cut" :title="progress">{{ progress }}</div>
          <div v-if="brief?.percent != null" class="office__track" role="progressbar" :aria-label="t('orchestrator.brief.title')" :aria-valuenow="brief.percent">
            <div :style="{ width: brief.percent + '%' }" />
          </div>
        </div>
      </div>
      <div class="office__tools office__options">
        <UiIconButton :label="t(tags ? 'teamUI.office.hideTags' : 'teamUI.office.tags')" :active="tags" @click="tags = !tags"><Tags /></UiIconButton>
        <UiIconButton :label="t(ws.toolPanel === 'run' && !ws.focusMode ? 'teamUI.office.hideTeam' : 'teamUI.office.showTeam')" @click="ws.toggleTool('run')"><UsersRound /></UiIconButton>
        <UiIconButton :label="t(ws.focusMode ? 'teamUI.office.unfocus' : 'teamUI.office.focus')" @click="ws.toggleFocusMode()"><Minimize v-if="ws.focusMode" /><Maximize v-else /></UiIconButton>
      </div>
      <div class="office__tools office__camera" :title="t('teamUI.office.hint')">
        <UiIconButton :label="t('teamUI.office.left')" shortcut="←" @click="room?.rotate(-.25)"><RotateCcw /></UiIconButton>
        <UiIconButton :label="t('teamUI.office.right')" shortcut="→" @click="room?.rotate(.25)"><RotateCw /></UiIconButton>
        <span class="office__rule" />
        <UiIconButton :label="t('teamUI.office.out')" shortcut="−" :disabled="zoom <= 68" @click="room?.zoom(1 / 1.2)"><Minus /></UiIconButton>
        <button type="button" class="office__zoom m-small tabular" :title="t('teamUI.office.reset')" @click="reset">{{ zoom }}%</button>
        <UiIconButton :label="t('teamUI.office.in')" shortcut="+" :disabled="zoom >= 525" @click="room?.zoom(1.2)"><Plus /></UiIconButton>
        <span class="office__rule" />
        <UiIconButton :label="t('teamUI.office.reset')" shortcut="0" @click="reset"><Scan /></UiIconButton>
      </div>
    </template>
  </section>
</template>

<style scoped>
.office {
  --edge: var(--space-4);
  position: relative; flex: 1; min-height: 0; overflow: hidden; container: office / size;
  background: radial-gradient(ellipse at 50% 48%, color-mix(in oklab, var(--bg-raised), var(--file-purple) 14%), color-mix(in oklab, var(--bg-app), var(--file-blue) 3%) 80%);
}
.office::before {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(circle, var(--bg-active) 1px, transparent 1.2px) center / 24px 24px;
  mask-image: radial-gradient(ellipse, var(--fg) 28%, transparent 98%);
}
.office__canvas, .office__pins, .office__loading { position: absolute; inset: 0; width: 100%; height: 100%; }
.office__canvas { cursor: grab; touch-action: none; outline-offset: -2px; }
.office__pins, .office__loading { pointer-events: none; }
.office__loading { display: grid; place-items: center; }
.office__fallback { position: relative; height: 100%; overflow: auto; padding: 16px; }
.office__fallback .m-acts { margin: 8px; }
.office__pin {
  position: absolute; visibility: hidden; transform: translate(-50%, -100%); pointer-events: auto;
  display: flex; align-items: center; gap: 4px; padding: 0 8px 0 6px; height: var(--h-row); width: max-content;
  max-width: min(150px, 30%); font-weight: var(--strong); font-size: var(--text-sm);
  background: var(--bg-canvas); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); box-shadow: var(--shadow-soft);
}
.office__pin::after {
  content: ''; position: absolute; bottom: -5px; left: calc(50% - 4px); transform: rotate(45deg);
  width: 7px; height: 7px; border: solid var(--line-strong); border-width: 0 1px 1px 0; background: inherit;
}
.office__pin:is(:hover, .chosen), .office__pin:is(:hover, .chosen)::after { border-color: var(--accent); background: var(--bg-raised); }
.tight .office__pin { height: 22px; max-width: min(100px, 26%); font-size: var(--text-xs); gap: 2px; padding: 0 5px; }
.tiny .office__pin { padding: 0 2px; height: 18px; }
.tiny .office__pin:not(:hover, :focus-visible) .m-cut, .tiny .office__pin::after { display: none; }
.tiny .office__pin:is(:hover, :focus-visible) { z-index: 1; padding-inline: 5px; }
.office__heading { position: absolute; top: var(--edge); left: var(--edge); max-width: min(46%, 340px); }
.office__heading .m-h1 { margin: 0 0 4px; }
.office__heading.closer .office__info { background: var(--bg-canvas); padding: 8px; border-radius: var(--radius-sm); }
.office__track { margin-top: 8px; height: 3px; border-radius: var(--radius-xs); background: var(--line); max-width: 164px; overflow: hidden; }
.office__track div { height: 100%; background: var(--accent); }
.office__tools { position: absolute; display: flex; align-items: center; padding: 4px; gap: 2px; border-radius: var(--radius-lg); box-shadow: var(--shadow-soft); border: 1px solid var(--line); background: var(--bg-canvas); }
.office__tools .icon-btn { color: var(--fg-muted); }
.office__options { top: var(--edge); right: var(--edge); }
.office__camera { bottom: var(--edge); left: var(--edge); }
.office__zoom { min-width: 42px; height: var(--h-row); color: var(--fg-muted); }
.office__zoom:hover { color: var(--fg); }
.office__rule { width: 1px; height: 16px; margin: 0 6px; background: var(--line); }
@container office (max-width: 660px) or (max-height: 500px) {
  .office__heading, .office__tools { --edge: var(--space-2); }
  .office__heading .m-h1 { font-size: var(--text-lg); line-height: var(--lh-lg); }
  .office__tools { padding: 2px; gap: 0; }
}
@container office (max-height: 390px) {
  .office__track, .office__heading .m-small { display: none; }
}
@container office (max-width: 280px) {
  .office__heading .m-h1, .office__rule { display: none; }
}
</style>
