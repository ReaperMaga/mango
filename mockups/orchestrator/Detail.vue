<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRight, Check, Maximize2, Minimize2, ChevronDown, ChevronRight, CircleDashed, FileCode2, GitCommitHorizontal, Send, Terminal, ArrowUpRight, MessagesSquare } from 'lucide-vue-next'
import { run, current as s, byId, state, status, duration, select, send, recipient } from './run.js'
import Composer from './Composer.vue'
import Checkout from './Checkout.vue'

const props = defineProps({ view: String })
const tabs = ['Overview', 'Files', 'Chat']
const choices = [
  { value: 'show', label: 'Show as expired', reply: 'Keep expired cards visible, label them “Expired” and prevent selection.' },
  { value: 'hide', label: 'Hide expired cards', reply: 'Hide expired cards from checkout. Keep them in account settings.' }
]
const waiting = computed(() => state(s.value) === 'waiting')
const overview = computed(() => run.tab === 'Overview')
const messages = computed(() => run.messages.filter(m => m.id === s.value.id))
const author = computed(() => s.value.id === 3 ? 'claude' : 'codex')
const role = computed(() => s.value.id === 3 ? 'Reviewer' : s.value.start === null ? 'Planner' : 'Builder')
const reader = ref()
const extra = ref(false)
const inspecting = computed(() => props.view === 'inbox' && overview.value)
const timeline = computed(() => props.view === 'timeline')
const custom = computed(() => !!run.drafts[s.value.id]?.trim())
const answer = computed(() => choices.find(c => c.value === run.choice).reply)
function reply(text) {
  send(s.value.id, text)
  nextTick(() => { reader.value.scrollTop = reader.value.scrollHeight })
}
watch([() => run.tab, () => run.navigation], () => { reader.value.scrollTop = 0 })
</script>

<template>
  <div class="detail">
    <div class="detail-head">
      <div class="row heading">
        <component :is="s.icon" />
        <h3>{{ s.name }}</h3>
        <span class="row m-small" :class="'status-' + state(s)"><RipenessDot :status="state(s)" />{{ status(s) }}</span>
      </div>
      <div class="m-tabs" aria-label="Slice details">
        <button v-for="name in tabs" :key="name" class="m-tab is-short" :class="{ 'is-on': run.tab === name }" :aria-pressed="run.tab === name" @click="run.tab = name">
          {{ name }}<span v-if="name === 'Files'" class="m-n">{{ s.files.length }}</span>
        </button>
        <IconButton v-if="timeline" class="expand" :label="run.expanded ? 'Show timeline' : 'Expand details'" @click="run.expanded = !run.expanded">
          <Minimize2 v-if="run.expanded" /><Maximize2 v-else />
        </IconButton>
      </div>
    </div>

    <div ref="reader" class="reader">
      <div v-if="overview" class="overview" :class="{ decision: waiting }">
        <section v-if="waiting" class="question">
          <div class="row m-second author">
            <AgentIcon agent="codex" /><b>Codex</b><span>Builder</span><span class="m-quiet">· 2m ago</span>
          </div>
          <h2>Show expired cards at checkout?</h2>
          <p v-if="!timeline" class="m-second selectable">I can mark expired cards as unavailable or hide them from the list.</p>
          <div class="options">
            <template v-if="inspecting">
              <div v-for="c in choices" :key="c.value" class="alternative">
                <UiRadio v-model="run.choice" :value="c.value" name="expiry" :disabled="custom" :label="c.label" />
                <Checkout :expired="c.value === 'show'" />
              </div>
            </template>
            <template v-else>
              <Checkout :expired="run.choice === 'show'" />
              <div class="choices">
                <UiRadio v-for="c in choices" :key="c.value" v-model="run.choice" :value="c.value" name="expiry" :disabled="custom" :label="c.label" />
              </div>
            </template>
          </div>
          <div v-if="custom" class="row answer-actions m-second">Your written answer will go to the builder.</div>
          <div v-else class="row answer-actions">
            <UiButton variant="ghost" size="sm" @click="reply('Let the agent decide.')">Let agent decide</UiButton>
            <UiButton :variant="run.paused ? 'secondary' : 'primary'" @click="reply(answer)"><Send />Send answer</UiButton>
          </div>
        </section>

        <section v-else class="summary">
          <div class="row author m-second"><AgentIcon :agent="author" /><b>{{ author === 'claude' ? 'Claude Code' : 'Codex' }}</b>{{ role }}
            <span v-if="duration(s)" class="m-quiet">· {{ duration(s) }}</span>
          </div>
          <h2>{{ s.name }}</h2>
          <p class="selectable">{{ s.summary }}</p>
          <div v-if="s.commit" class="row is-done"><GitCommitHorizontal />Landed as <code>{{ s.commit }}</code></div>
          <template v-else-if="s.id === 5">
            <strong class="row"><Check class="is-done" />Your answer</strong>
            <p class="message selectable">{{ run.answer }}</p>
          </template>
          <p v-if="s.start === null" class="m-second">Work starts when the required slices have landed.</p>
          <p v-else-if="s.id !== 5" class="m-second selectable">{{ s.update }}</p>
          <UiButton variant="ghost" size="sm" @click="run.tab = 'Chat'"><MessagesSquare />View chat<ArrowUpRight /></UiButton>
        </section>

        <section class="evidence">
          <h3 class="row">Checks <span class="m-quiet m-small">{{ s.passed }} of {{ s.checks.length }} passed</span></h3>
          <div v-for="(label, i) in s.checks" :key="label" class="check-line">
            <Check v-if="i < s.passed" class="is-done" aria-label="Passed" />
            <CircleDashed v-else aria-label="Pending" class="m-quiet" />
            {{ label }}
          </div>
          <button class="row m-small m-second command" :aria-expanded="extra" @click="extra = !extra">
            <Terminal />Test command<ChevronDown v-if="extra" /><ChevronRight v-else />
          </button>
          <pre v-if="extra" class="m-code m-code--in selectable">pnpm test {{ s.test }}</pre>
          <template v-if="s.deps.length">
            <h3>Depends on</h3>
            <button v-for="id in s.deps" :key="id" class="m-row" @click="select(id)">
              <RipenessDot :status="state(byId(id))" />{{ byId(id).name }}
              <span class="row m-small" :class="'status-' + state(byId(id))">{{ status(byId(id)) }}<ArrowRight /></span>
            </button>
          </template>
          <Composer v-if="timeline && waiting" class="inline-answer" :id="s.id" @submit="reply" />
        </section>
      </div>

      <section v-else-if="run.tab === 'Files'" class="files">
        <h3>{{ s.end ? 'Landed changes' : 'Changed files' }}</h3>
        <p v-if="!s.files.length" class="m-second">Files will appear here when the builder makes a change.</p>
        <details v-for="([path, before, after], i) in s.files" :key="path" :open="i === 0">
          <summary class="row"><ChevronRight /><FileCode2 /><code class="m-cut">{{ path }}</code><span class="is-done">+1</span><span v-if="before" class="is-fail">−1</span></summary>
          <div class="diff selectable">
            <code v-if="before" class="minus">- {{ before }}</code>
            <code class="plus">+ {{ after }}</code>
          </div>
        </details>
      </section>
      <section v-else class="chat">
        <div class="row m-second author"><AgentIcon agent="codex" /><b>Codex</b>Planner</div>
        <p class="selectable">{{ s.summary }}</p>
        <template v-if="s.update">
          <div class="row m-second author"><AgentIcon :agent="author" /><b>{{ author === 'claude' ? 'Claude Code' : 'Codex' }}</b>{{ role }}</div>
          <p class="selectable">{{ s.update }}</p>
        </template>
        <UiButton v-if="waiting" size="sm" @click="run.tab = 'Overview'">Compare options<ArrowRight /></UiButton>
        <template v-for="(entry, i) in messages" :key="i">
          <p class="message selectable">{{ entry.message }}</p>
          <div class="m-small m-second row"><Check class="is-done" />Sent to the {{ recipient(s).toLowerCase() }}</div>
        </template>
      </section>
    </div>
    <div v-if="run.tab !== 'Files' && !(timeline && waiting && overview)" class="reply">
      <Composer :id="s.id" @submit="reply" />
    </div>
  </div>
</template>

<style scoped>
.detail { flex: 1; min-height: 0; display: flex; flex-direction: column; --pad: var(--space-6); }
.detail-head { display: flex; padding: 0 var(--pad); align-items: center; gap: var(--space-5); min-height: 56px; justify-content: space-between; border-bottom: 1px solid var(--line-soft); }
.heading .m-small { margin-left: var(--space-2); gap: var(--space-1); }
.heading > svg { color: var(--fg-muted); }
.m-tabs { flex: none; }
.reader { flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: anywhere; }
.overview, .files, .chat { padding: var(--space-6) var(--pad); }
.files, .chat { max-width: var(--col); margin-inline: auto; }
.author { font-size: var(--text-xs); }
.author b { color: var(--fg); font-size: var(--text-sm); }
.question h2, .summary h2 { margin: var(--space-3) 0 var(--space-2); text-wrap: balance; }
.summary, .question p, .chat { font-size: var(--text-lg); line-height: var(--lh-lg); }
.summary .row:not(.author), .summary p + p, .summary .message { margin-top: var(--space-4); }
.summary .btn { margin: var(--space-4) 0 0 -8px; }
.options { margin: var(--space-4) 0; }
.choices { display: grid; gap: var(--space-2); margin-top: var(--space-4); }
.answer-actions { justify-content: space-between; }
.answer-actions .btn--ghost { margin-left: -8px; }
.evidence { border-top: 1px solid var(--line-soft); margin-top: var(--space-6); padding-top: var(--space-4); }
.evidence h3 { font-size: var(--text-sm); justify-content: space-between; margin-bottom: var(--space-2); }
.evidence h3:not(:first-child) { margin-top: var(--space-4); }
.evidence .m-small { font-weight: 400; }
.evidence .m-row { margin: 0 -8px; width: calc(100% + 16px); }
.check-line { display: flex; align-items: center; gap: var(--space-2); min-height: var(--h-row); color: var(--fg-muted); }
.command { padding-block: 4px; }
.command:hover { color: var(--fg); }
.command > svg, .check-line > svg { width: 14px; height: 14px; }
.reply { padding: var(--space-3) var(--pad) var(--space-5); max-width: var(--col); margin-inline: auto; width: 100%; }
.files h3 { margin-bottom: var(--space-3); }
.files summary { cursor: pointer; min-height: var(--h-bar); }
.files details + details { border-top: 1px solid var(--line-soft); }
.files details[open] summary > svg:first-child { transform: rotate(90deg); }
.files summary code { flex: 1; }
.diff { margin-bottom: var(--space-3); overflow: hidden; border-radius: var(--radius-sm); }
.diff code { display: block; padding: var(--space-2); white-space: pre-wrap; }
.plus { color: var(--diff-add-fg); background: var(--diff-add-bg); }
.minus { color: var(--diff-del-fg); background: var(--diff-del-bg); }
.chat p { margin: var(--space-2) 0 var(--space-4); }
.chat .message, .chat .author:not(:first-child) { margin-top: var(--space-6); }
.chat .message { margin-bottom: var(--space-1); }
.map .detail { --pad: var(--space-5); }
.map .detail-head { flex-direction: column; align-items: stretch; gap: var(--space-3); padding-block: var(--space-5) var(--space-3); }
.map .heading .m-small { margin-left: auto; }
.map .m-tabs { margin-left: -8px; }
.map .question h2 { font-size: var(--text-lg); line-height: var(--lh-lg); }
.map .summary h2 { display: none; }
.map .summary .author { margin-bottom: var(--space-3); }
.map .summary, .map .question p { font-size: var(--text-sm); line-height: var(--lh-sm); }
.inbox .overview { max-width: var(--col); margin-inline: auto; padding-top: var(--space-10); }
.inbox .question p { max-width: 68ch; }
.inbox .options { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: var(--space-6); margin: var(--space-6) 0; }
.alternative { position: relative; }
.alternative .radio { position: static; margin-bottom: var(--space-3); }
.alternative :deep(.radio__input) { position: absolute; z-index: 1; inset: 0; height: 100%; }
.alternative:has(:checked) :deep(.checkout) { border-color: var(--accent-line); }
.inbox .evidence { display: grid; grid-template-columns: 1fr auto; column-gap: var(--space-6); align-items: center; }
.inbox .evidence > * { grid-column: 1; }
.inbox .evidence > h3:not(:first-child) { grid-area: 1/2; margin-top: 0; }
.inbox .evidence .m-row { grid-column: 2; width: 230px; }
.inbox .evidence .m-row:first-of-type, .inbox .evidence h3 + .m-row { grid-row: 2; }
.timeline:not(.expanded) .detail { border-top: 1px solid var(--line-soft); }
.inline-answer { margin-top: var(--space-3); }
@media (min-width: 761px) {
  .timeline .detail-head { min-height: var(--h-two); }
  .timeline .overview { display: grid; grid-template-columns: 1fr 30%; gap: var(--space-8); padding-block: var(--space-4); }
  .timeline .question { display: grid; grid-template-columns: minmax(276px, 1fr) minmax(264px, .92fr); grid-template-rows: auto auto auto auto; column-gap: var(--space-6); align-content: start; }
  .timeline .question h2 { font-size: var(--text-lg); line-height: var(--lh-lg); }
  .timeline .options { display: contents; }
  .timeline .choices { margin: var(--space-1) 0 var(--space-4); }
  .timeline .checkout { grid-area: 1 / 2 / 5 / 3; align-self: start; }
  .timeline .answer-actions { justify-content: flex-start; }
  .timeline .evidence { margin: 0; border-top: none; padding: 0; }
  .timeline:not(.expanded) .decision .evidence > :is(h3:not(:first-child), .m-row) { display: none; }
  .timeline .summary { max-width: 64ch; }
  .timeline:not(.expanded) .summary h2 { display: none; }
  .timeline:not(.expanded) .summary .author { margin-bottom: var(--space-2); }
}
@media (max-width: 1100px), (max-height: 740px) {
  .detail, .map .detail { --pad: var(--space-4); }
  .map .detail-head { gap: var(--space-2); padding-block: var(--space-3) var(--space-2); }
  .overview, .chat, .files { padding-block: var(--space-4); }
  .inbox .options { gap: var(--space-3); }
  .reply { padding-block: var(--space-2) var(--space-3); }
}
@media (min-width: 761px) and (max-width: 960px) {
  .timeline .overview { gap: var(--space-4); }
  .timeline .question { column-gap: var(--space-3); grid-template-columns: 1fr minmax(200px, .92fr); }
  .timeline .answer-actions { gap: var(--space-1); }
  .timeline .answer-actions .btn--primary svg { display: none; }
}
@media (max-height: 760px) and (min-width: 761px) {
  .timeline .detail-head { min-height: var(--h-bar); }
  .timeline .overview { padding-block: var(--space-2); }
  .timeline .question h2 { margin-block: 0 var(--space-1); }
  .timeline .question .author { display: none; }
  .timeline .choices { gap: var(--space-1); margin: 0 0 var(--space-2); }
  .timeline:not(.expanded) .decision .evidence :is(.command, .m-code) { display: none; }
  .timeline .check-line { min-height: var(--lh-sm); font-size: var(--text-xs); }
  .timeline .evidence h3 { margin-bottom: var(--space-1); }
  .inline-answer { margin-top: var(--space-2); }
}
@media (max-height: 740px) {
  .map .overview, .inbox .overview { padding-block: var(--space-3); }
  .map .question h2 { margin: 8px 0 4px; }
  .map .question p { font-size: var(--text-xs); line-height: var(--lh-xs); }
  .map .options, .inbox .options { margin-block: 12px; }
  .map .choices { margin-top: 12px; gap: 4px; }
  .map .evidence, .inbox .evidence { margin-top: 16px; padding-top: 12px; }
}
@media (min-height: 741px) {
  .map .detail-head { padding-block: 16px 8px; }
  .map .overview { padding-block: 16px; }
  .map .evidence { margin-top: 16px; padding-top: 12px; }
  .map .evidence h3:not(:first-child) { margin-top: 12px; }
  .map .evidence h3 { margin-bottom: 4px; }
  .map .reply { padding-block: 8px 12px; }
}
@media (min-width: 761px) and (max-width: 900px) {
  .inbox .evidence { display: block; }
  .inbox .evidence > h3:not(:first-child) { margin-top: var(--space-4); }
  .inbox .overview { padding-top: var(--space-4); }
  .timeline .check-line { font-size: var(--text-xs); gap: var(--space-1); }
  .timeline .check-line svg { width: 12px; }
  .timeline .question h2 { font-size: var(--text-sm); }
}
@media (max-width: 760px) {
  .expand { display: none; }
  .inbox .evidence, .inbox .options { display: block; }
  .alternative { margin-bottom: var(--space-4); }
  .inbox .evidence > h3:not(:first-child) { margin-top: var(--space-4); }
  .inbox .overview { padding-top: var(--space-4); }
}
@media (max-width: 600px) {
  .detail-head { padding-block: var(--space-2); gap: var(--space-2); flex-direction: column; align-items: stretch; }
  .detail-head .heading span { margin-left: auto; }
  .inbox .overview { padding-top: var(--space-4); }
}
</style>
