<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { SliceRun } from '~/types/slices'
import { questionAt, questionsOf } from '~/slices/questions'
import { PLAN } from '~/slices/contract'
import { factsOf, isReworking, landedOn, stageOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useNow } from '~/utils/time'

/** The plan is read and edited as a list. During the build the map shares one inspector and one composer with the other views. */
const props = defineProps<{ run: SliceRun; active: boolean }>()
const emit = defineEmits<{ history: []; back: [] }>()
const threads = useThreads()
const slices = useSlices()
const orch = useOrchestrator()
/** The one clock of the page: every duration on it comes from here. */
const now = useNow(1000)
const { t, facts, question } = useSliceWords(() => props.run.projectPath)
const { page, step, openSlice, embedded, open, close, go, tryTo } = useSliceActs(() => props.run)
const asking = computed(() => sliceAsking(props.run))
const stage = computed(() => stageOf(props.run))
const busy = computed(() => slices.busy[props.run.id])
const running = computed(() => props.run.status === 'running' && !busy.value)
/** How far it is, or what was asked for and has not happened yet. */
const line = computed(() => {
  const way = busy.value && busy.value !== 'sending' ? t(`slices.head.${busy.value}`) : ''
  return [way ? '' : facts(factsOf(props.run, now.value)), way].filter(Boolean).join('')
})

const canMap = computed(() => props.run.slices.length > 0 && (stage.value === 'build' || stage.value === 'done'))
const map = computed(() => showsSliceMap(props.run))
/** Only while it is built, and not of an earlier run: nobody works there. */
const canOffice = computed(() => stage.value === 'build' && !props.run.archived)
const office = computed(() => canOffice.value && slicesView.look === 'office')
const canEdit = computed(() => stage.value === 'plan' && !props.run.archived && !isReworking(props.run))
const byHand = computed(() => canEdit.value && page.value.byHand)
/* What the planner made of it since is read first. */
watch(canEdit, (can) => { if (!can) page.value.byHand = false })

const scroll = ref<HTMLElement>()
const list = ref<{ show(slice: string): void }>()
const graph = ref<{ show(slice: string): void; focus(slice: string | null): void }>()
const inspector = ref<HTMLElement>()
const back = ref<HTMLElement>()
function reveal(id: string) {
  if (map.value) graph.value?.show(id)
  else list.value?.show(id)
}
function select(id: string) {
  if (step.value === id && (!embedded.value || inspector.value?.offsetWidth)) close()
  else open(id)
}
// In a narrow pane the two surfaces replace one another. Return to the same node so
// the keyboard and Activity filter can follow it even after leaving the details.
watch([() => page.value.inspect, openSlice], ([inspect], [was, previous]) => {
  if (!props.active || !embedded.value || inspect === was) return
  if (inspect && back.value?.offsetWidth) back.value.querySelector('button')?.focus()
  if (!inspect && !inspector.value?.offsetWidth) graph.value?.focus(previous)
}, { flush: 'post' })
watch([stage, byHand], () => { if (scroll.value) scroll.value.scrollTop = 0 })

/** Escape takes back the last thing: what they were about to say is wrong, then what is open beside the page. Never under words that are being written for it. */
function escape(e: KeyboardEvent) {
  if (e.defaultPrevented || (e.target instanceof HTMLTextAreaElement && e.target.value)) return
  if (page.value.wrong !== null) page.value.wrong = null
  else if (openSlice.value || (embedded.value && page.value.inspect)) close()
  else return
  e.preventDefault()
  e.stopPropagation()
}

const rules = ref(false)
const more = ref<{ $el: HTMLElement } | null>(null)
/** The keyboard is back where the window was opened from. */
async function closeRules() {
  rules.value = false
  await nextTick()
  more.value?.$el.querySelector('button')?.focus()
}
/** Its button is gone at once, and the box asks what comes next. */
function pause() {
  page.value.focus = true
  void tryTo(() => slices.pause(props.run.id))
}
const earlier = computed(() => orch.archivedFor(props.run.projectPath).length + slices.earlier(props.run.projectPath).length)
const menu = computed<MenuItem[]>(() => [
  ...(props.run.events.length ? [{ label: t('slices.menu.happened'), onSelect: () => open(':events') }] : []),
  { label: t('slices.menu.whole'), onSelect: () => open(':run') },
  { label: t('slices.rules.open'), onSelect: () => { rules.value = true } },
  ...(canMap.value && !map.value ? [{ label: t('slices.map.show'), onSelect: () => { slicesView.look = 'map' } }] : []),
  ...(map.value || office.value ? [{ label: t('slices.menu.list'), onSelect: () => { slicesView.look = 'list' } }] : []),
  ...(canOffice.value && !office.value ? [{ label: t('slices.menu.office'), onSelect: () => { slicesView.look = 'office' } }] : []),
  ...(canEdit.value ? [{ label: t(byHand.value ? 'slices.menu.list' : 'slices.menu.edit'), onSelect: () => { page.value.byHand = !page.value.byHand } }] : []),
  ...(threads.byId(props.run.chats[PLAN] ?? '') ? [{ label: t('slices.plannerChat'), onSelect: () => threads.show(props.run.chats[PLAN]!) }] : []),
  ...(props.run.settings.newBranch && landedOn(props.run) && (props.run.archived || props.run.status === 'done') ? [{ label: t('slices.pull'), onSelect: () => { void go({ do: 'pull' }) } }] : []),
  ...(earlier.value ? [{ label: t('slices.earlier'), aside: String(earlier.value), onSelect: () => emit('history') }] : []),
  // What ends this run, or leaves it, stands alone.
  ...(running.value || busy.value === 'pausing' ? [{ label: t('slices.stop'), hint: t('slices.stopHint'), divider: true, onSelect: () => { void tryTo(() => slices.stop(props.run.id)) } }] : []),
  ...(props.run.status !== 'running' && !props.run.archived ? [{ label: t('slices.newGoal'), divider: true, onSelect: () => { void go({ do: 'new' }) } }] : []),
])

const questions = computed(() => questionsOf(props.run, { asking: asking.value, picked: page.value.picked }))
const needs = computed(() => questions.value.filter(q => q.what.code === 'need' ? !q.what.need.quiet : q.what.code === 'left' || q.what.code === 'rule'))
// Show the evidence for the opening question. Never move a draft or follow a new question automatically.
onMounted(() => {
  const first = questions.value[0]
  if (embedded.value && first?.slice && !slices.selected[props.run.id] && !page.value.meant && !page.value.wrong && !page.value.inspect) {
    slices.select(props.run.id, { slice: first.slice })
  }
})
function jumpToQuestion() {
  const q = needs.value[0]
  if (!q) return
  page.value.wrong = null
  open(q.slice ?? ':run')
  page.value.at = q.key
  page.value.focus = true
}
/* Heard, not seen: only what is asked. Numbers and commands never speak. */
const heard = computed(() => {
  const all = questions.value
  const first = all[questionAt(all, null)]
  const says = first && question(first, 0)
  return says ? [says.title, plain(says.said)].filter(Boolean).join(' ') : ''
})
</script>

<template>
  <div class="sp" @keydown.esc="escape">
    <p class="sr-only" role="status" aria-live="polite">{{ heard }}</p>
    <SlicesMapHead v-if="map" :run="run" :asking="asking" :now="now" :needs="needs.length" @needs="jumpToQuestion" @pause="pause">
      <OrchestratorMore ref="more" :items="menu" :label="t('slices.more')" />
    </SlicesMapHead>
    <div v-else ref="scroll" class="sp__b" :class="{ 'is-short': office }" tabindex="-1">
      <div class="m-col sp__c">
        <header class="sp__h">
          <div>
            <h1 class="m-h1">{{ run.title || t('slices.untitled') }}</h1>
            <p v-if="line" class="tabular">{{ line }}</p>
          </div>
          <div class="sp__a">
            <!-- First: a press on it keeps the open line, which may start the run, and Pause must not take its place under the pointer. -->
            <UiButton v-if="byHand" variant="ghost" size="sm" @click="page.byHand = false">{{ t('slices.edit.done') }}</UiButton>
            <!-- An agent's turn may take long: until it has ended, one can still change one's mind. -->
            <UiButton v-else-if="busy === 'pausing'" variant="ghost" size="sm" @click="tryTo(() => slices.resume(run.id))">{{ t('slices.button.goOn') }}</UiButton>
            <UiButton v-else-if="running" variant="ghost" size="sm" :title="t('slices.pauseHint')" @click="pause">{{ t('slices.pause') }}</UiButton>
            <OrchestratorMore ref="more" :items="menu" :label="t('slices.more')" />
          </div>
        </header>
        <template v-if="!office">
          <div v-if="stage === 'planning'" class="sp__goal">
            <SlicesFold class="m-me" :text="run.goal" :lines="8" />
            <ChatAttachmentList v-if="run.attachments?.length" class="sp__files" :attachments="run.attachments" />
          </div>
          <SlicesPlan v-if="byHand" :key="run.id" :run="run" />
          <SlicesList v-else ref="list" :run="run" :asking="asking" :now="now" />
        </template>
      </div>
    </div>
    <SlicesOffice v-if="office" :run="run" :active="active" :asking="asking" :now="now" />
    <div :class="map ? ['sp__map', { 'is-embedded': embedded, 'is-inspecting': embedded && page.inspect }] : 'm-col sp__f'">
      <div v-if="map" class="sp__board">
        <SlicesMap ref="graph" :run="run" :now="now" :asking="asking" :selected="openSlice" @select="select" />
        <SlicesActivity :run="run" :now="now" :selected="openSlice" @select="open" @events="open(':events')" />
      </div>
      <div v-if="embedded" ref="inspector" class="sp__inspector">
        <div ref="back" class="sp__back m-bar"><UiButton variant="ghost" size="sm" @click="page.inspect = false"><ArrowLeft />{{ t('slices.map.back') }}</UiButton></div>
        <SlicesPanel :run="run" />
      </div>
      <div class="sp__dock">
        <SlicesEarlier v-if="run.archived" :run="run" @back="$emit('back')" />
        <SlicesDock v-else :run="run" :active="active" :asking="asking" :now="now" @about="reveal" />
      </div>
    </div>
    <SlicesRules :open="rules" :path="run.projectPath" @close="closeRules" />
  </div>
</template>

<style scoped>
.sp { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; container: run-page / size; }
.sp__map { flex: 1; display: grid; min-height: 0; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.sp__board, .sp__inspector { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.sp__board { container: board / size; }
.sp__inspector { container: tool / inline-size; }
.sp__map .sp__dock { max-height: 60cqh; overflow: auto; padding: 8px 12px 12px; }
.sp__map:not(.is-embedded) .sp__dock { border-top: 1px solid var(--line-soft); }
.sp__back { display: none; }
@container run-page (min-width: 660px) {
  .sp__map.is-embedded { grid-template-columns: minmax(0, 1fr) clamp(300px, 31cqw, 416px); }
  .is-embedded .sp__board { grid-row: 1 / -1; border-right: 1px solid var(--line-soft); }
  .is-embedded .sp__dock { grid-column: 2; }
}
@container run-page (max-width: 659.99px) {
  .sp__back { display: flex; }
  .is-inspecting .sp__board, .sp__map:not(.is-inspecting) .sp__inspector { display: none; }
  .sp__map .sp__dock { padding: 8px; max-height: 50cqh; }
}
/* A long list fades out over the box; the room under a short one is taller than that. */
.sp__b { flex: 1; min-height: 0; overflow: auto; scroll-padding-bottom: 24px; scrollbar-gutter: stable both-edges; container: run / inline-size; outline: 0; mask-image: linear-gradient(to bottom, var(--fg) calc(100% - 20px), transparent); }
.sp__b.is-short { flex: none; }
/* The scrollbar's 8px on both sides come off the 16 the column keeps: its text lines up with the box's. */
.sp__c { width: min(var(--col), calc(100% - 16px)); padding: 32px 0 24px; }
.sp__h { display: flex; align-items: flex-start; gap: 24px; padding: 0 24px; }
.sp__h > :first-child { flex: 1; min-width: 0; }
.sp__h p { margin: 4px 0 0; color: var(--fg-muted); text-wrap: pretty; }
/* The icon, not its target, ends where the text does. */
.sp__a { display: flex; align-items: center; flex: none; gap: 2px; margin-right: -6px; }
.sp__goal { margin-top: 24px; }
.sp__files { margin-top: 8px; padding: 0 24px; }
.sp__f { flex: none; padding-bottom: 16px; }
</style>
