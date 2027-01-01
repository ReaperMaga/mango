<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { GitBranch, Network, ChartGantt, Inbox, Sun, Moon, Pause, Play, RotateCcw, Clock3, SlidersHorizontal, Keyboard, ChevronRight, MessageSquare, ArrowLeft, Check } from 'lucide-vue-next'
import { branch, current, goal, run, slices, state, status, select, togglePause, reset, send } from './run.js'
import Flow from './Flow.vue'
import Timeline from './Timeline.vue'
import InboxView from './Inbox.vue'
import Detail from './Detail.vue'
import Composer from './Composer.vue'

const views = [
  { value: 'map', icon: Network, label: 'Map', title: 'Follow dependencies · 1' },
  { value: 'timeline', icon: ChartGantt, label: 'Timeline', title: 'Compare parallel work · 2' },
  { value: 'inbox', icon: Inbox, label: 'Inbox', title: 'Focus on decisions · 3' }
]
const locationView = () => views.find(v => '#' + v.value === location.hash)?.value || 'map'
const view = ref(locationView())
const light = ref(new URLSearchParams(location.search).get('theme') === 'light')
const revision = ref(0)
const dialogTitles = { details: 'Run details', planner: 'Message the planner', help: 'Keyboard shortcuts', reset: 'Reset this sample run?' }
const shortcuts = [['Change mockup', '1 / 2 / 3'], ['Previous or next slice', 'K / J'], ['Jump to the question', 'Q'], ['Pause or resume', 'P'], ['Show run details', 'D'], ['Switch theme', 'T'], ['Show keyboard shortcuts', '?']]
function changeView() { view.value = locationView() }
watch(view, val => {
  if (location.hash !== '#' + val) location.hash = val
  document.title = views.find(v => v.value === val).label + ' · Mango Orchestrator'
  run.detailOpen = false
  run.expanded = false
  run.tab = 'Overview'
}, { immediate: true })
watch(light, v => { document.documentElement.dataset.theme = v ? 'light' : 'dark' }, { immediate: true })
function key(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || run.dialog) return
  if (event.target.matches('input:not([type=radio]), textarea, [contenteditable]')) return
  const key = event.key.toLowerCase()
  if (['1','2','3'].includes(key)) view.value = views[Number(key) - 1].value
  else if (key === 't') light.value = !light.value
  else if (key === 'p') togglePause()
  else if (key === 'd') run.dialog = 'details'
  else if (key === '?') run.dialog = 'help'
  else if (key === 'q') select(5, run.answer ? 'Chat' : 'Overview')
  else if (key === 'escape') { run.expanded = false; run.detailOpen = false }
  else if (key === 'j' || key === 'k') select(1 + (run.selected - 1 + slices.length + (key === 'j' ? 1 : -1)) % slices.length)
  else return
  event.preventDefault()
}
function restore() {
  reset()
  revision.value++
}
onMounted(() => {
  window.addEventListener('keydown', key)
  window.addEventListener('hashchange', changeView)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key)
  window.removeEventListener('hashchange', changeView)
})
</script>

<template>
  <div class="workspace" :inert="!!run.dialog">
    <header class="titlebar">
      <div class="brand row"><MangoMark :size="22" /><strong>Mango</strong><ChevronRight class="m-quiet" /><span>Orchestrator</span></div>
      <UiSegmented v-model="view" :options="views" label="Orchestrator mockups" />
      <div class="demo-tools row">
        <span class="m-quiet m-small">Simulated run</span>
        <IconButton label="Reset sample run" @click="run.dialog = 'reset'"><RotateCcw /></IconButton>
        <IconButton label="Keyboard shortcuts" shortcut="?" @click="run.dialog = 'help'"><Keyboard /></IconButton>
        <IconButton :label="light ? 'Use dark theme' : 'Use light theme'" shortcut="T" @click="light = !light"><Moon v-if="light" /><Sun v-else /></IconButton>
      </div>
    </header>

    <main class="m-sheet">
      <div class="run-head row">
        <div class="run-title">
          <h1>Card payments</h1>
          <span class="mobile-progress m-small">Demo · 2/7 landed</span>
          <div class="row m-small m-second"><span>storefront</span><span class="m-quiet">/</span><GitBranch /><code>{{ branch }}</code></div>
        </div>
        <div class="run-stats row">
          <div class="progress row">
            <div class="segments" aria-hidden="true"><i v-for="s in slices" :key="s.id" :class="state(s)" :title="s.name + ' · ' + status(s)" /></div>
            <span>2 of 7 landed</span>
          </div>
          <span class="row"><Clock3 />20m</span>
        </div>
        <div class="run-actions row">
          <UiButton v-if="!run.answer" variant="ghost" class="jump" aria-label="1 needs you" kbd="Q" @click="select(5)"><RipenessDot status="waiting" />1 needs you</UiButton>
          <span v-else class="row m-second answered"><Check />Answered</span>
          <UiButton :variant="run.paused ? 'primary' : 'secondary'" :aria-label="run.paused ? 'Resume' : 'Pause'" kbd="P" @click="togglePause">
            <Play v-if="run.paused" /><Pause v-else />{{ run.paused ? 'Resume' : 'Pause' }}
          </UiButton>
          <IconButton label="Message the planner" @click="run.dialog = 'planner'"><MessageSquare /></IconButton>
          <IconButton label="Run details" shortcut="D" @click="run.dialog = 'details'"><SlidersHorizontal /></IconButton>
        </div>
      </div>

      <div :key="view + revision" class="surface" :class="[view, { 'show-detail': run.detailOpen, expanded: run.expanded }]">
        <Flow v-if="view === 'map'" />
        <Timeline v-else-if="view === 'timeline'" />
        <InboxView v-else />
        <div v-if="!run.answer && !run.detailOpen && view !== 'inbox'" class="compact-question row">
          <RipenessDot status="waiting" />Show expired cards at checkout?
          <UiButton variant="primary" @click="select(5)">Review</UiButton>
        </div>
        <section class="pane" aria-label="Selected slice">
          <UiButton class="mobile-back" variant="ghost" @click="run.detailOpen = false"><ArrowLeft />{{ views.find(v => v.value === view).label }}</UiButton>
          <Detail :key="current.id + '-' + run.detailOpen" :view="view" />
        </section>
      </div>
    </main>
  </div>

  <UiDialog :open="!!run.dialog" :width="run.dialog === 'details' ? 544 : 448" :title="dialogTitles[run.dialog] || ''" @close="run.dialog = ''">
    <div v-if="run.dialog === 'details'" class="info">
      <p class="selectable">{{ goal }}</p>
      <dl>
        <dt>Target branch</dt><dd class="row"><GitBranch /><code>{{ branch }}</code></dd>
        <dt>Planner and builder</dt><dd class="row"><AgentIcon agent="codex" />Codex</dd>
        <dt>Reviewer</dt><dd class="row"><AgentIcon agent="claude" />Claude Code</dd>
        <dt>Parallel work</dt><dd>Up to 3 slices at once</dd>
      </dl>
      <h3>Plan</h3>
      <button v-for="s in slices" :key="s.id" class="m-row" @click="select(s.id)"><RipenessDot :status="state(s)" />{{ s.name }}<span :class="'status-' + state(s)">{{ status(s) }}</span></button>
    </div>
    <div v-else-if="run.dialog === 'planner'" class="info">
      <p>Send guidance for the whole run. The planner can update slices that haven’t started yet.</p>
      <div v-for="(entry, i) in run.messages.filter(m => !m.id)" :key="i" class="message selectable">{{ entry.message }}</div>
      <Composer :id="0" @submit="send(0, $event)" />
    </div>
    <div v-else-if="run.dialog === 'help'" class="info">
      <div v-for="[name, keys] in shortcuts" :key="keys" class="row key"><span>{{ name }}</span><kbd>{{ keys }}</kbd></div>
      <p class="m-second">The three mockups share a simulated run. Messages and decisions stay in this page.</p>
    </div>
    <p v-else-if="run.dialog === 'reset'">Clear your answers, drafts and messages in all three views and return to the original question.</p>
    <template v-if="run.dialog === 'reset'" #footer>
      <UiButton @click="run.dialog = ''">Cancel</UiButton>
      <UiButton variant="primary" @click="restore">Reset sample</UiButton>
    </template>
  </UiDialog>
  <div role="status" class="toast" v-if="run.notice">{{ run.notice }}</div>
</template>
