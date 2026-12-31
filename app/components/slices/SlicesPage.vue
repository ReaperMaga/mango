<script setup lang="ts">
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

/**
 * A run in its tab: its slices as a list, and one box at the foot that asks what there is to ask, one thing at a time. Everything
 * else is a click away: a slice beside the page, the rest in the menu.
 */
const props = defineProps<{ run: SliceRun; active: boolean }>()
const emit = defineEmits<{ history: []; back: [] }>()
const threads = useThreads()
const slices = useSlices()
const orch = useOrchestrator()
/** The one clock of the page: every duration on it comes from here. */
const now = useNow(1000)
const { t, facts, question } = useSliceWords(() => props.run.projectPath)
const { page, step, openSlice, open, close, go, tryTo } = useSliceActs(() => props.run)
const asking = computed(() => sliceAsking(props.run))
const stage = computed(() => stageOf(props.run))
const busy = computed(() => slices.busy[props.run.id])
const running = computed(() => props.run.status === 'running' && !busy.value)
/** How far it is, or what was asked for and has not happened yet. */
const line = computed(() => {
  const way = busy.value && busy.value !== 'sending' ? t(`slices.head.${busy.value}`) : ''
  return [way ? '' : facts(factsOf(props.run, now.value)), way].filter(Boolean).join('')
})

/** Only while it is built, and not of an earlier run: nobody works there. */
const canOffice = computed(() => stage.value === 'build' && !props.run.archived)
const office = computed(() => canOffice.value && slicesView.look === 'office')
const canEdit = computed(() => stage.value === 'plan' && !props.run.archived && !isReworking(props.run))
const byHand = computed(() => canEdit.value && page.value.byHand)
/* What the planner made of it since is read first. */
watch(canEdit, (can) => { if (!can) page.value.byHand = false })

const scroll = ref<HTMLElement>()
const list = ref<{ show(slice: string): void }>()
watch([stage, byHand], () => { if (scroll.value) scroll.value.scrollTop = 0 })

/** Escape takes back the last thing: what they were about to say is wrong, then what is open beside the page. Never under words that are being written for it. */
function escape(e: KeyboardEvent) {
  if (e.defaultPrevented || (e.target instanceof HTMLTextAreaElement && e.target.value)) return
  if (page.value.wrong !== null) page.value.wrong = null
  else if (openSlice.value) close()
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
  ...(props.run.events.length ? [{ label: t('slices.menu.happened'), onSelect: () => open('events') }] : []),
  { label: t('slices.menu.whole'), onSelect: () => open('run') },
  { label: t('slices.rules.open'), onSelect: () => { rules.value = true } },
  ...(canOffice.value ? [{ label: t(office.value ? 'slices.menu.list' : 'slices.menu.office'), onSelect: () => { slicesView.look = office.value ? 'list' : 'office' } }] : []),
  ...(canEdit.value ? [{ label: t(byHand.value ? 'slices.menu.list' : 'slices.menu.edit'), onSelect: () => { page.value.byHand = !page.value.byHand } }] : []),
  ...(threads.byId(props.run.chats[PLAN] ?? '') ? [{ label: t('slices.plannerChat'), onSelect: () => threads.show(props.run.chats[PLAN]!) }] : []),
  ...(props.run.settings.newBranch && landedOn(props.run) && (props.run.archived || props.run.status === 'done') ? [{ label: t('slices.pull'), onSelect: () => { void go({ do: 'pull' }) } }] : []),
  ...(earlier.value ? [{ label: t('slices.earlier'), aside: String(earlier.value), onSelect: () => emit('history') }] : []),
  // What ends this run, or leaves it, stands alone.
  ...(running.value || busy.value === 'pausing' ? [{ label: t('slices.stop'), hint: t('slices.stopHint'), divider: true, onSelect: () => { void tryTo(() => slices.stop(props.run.id)) } }] : []),
  ...(props.run.status !== 'running' && !props.run.archived ? [{ label: t('slices.newGoal'), divider: true, onSelect: () => { void go({ do: 'new' }) } }] : []),
])

/* Heard, not seen: only what is asked. Numbers and commands never speak. */
const heard = computed(() => {
  const all = questionsOf(props.run, { asking: asking.value, picked: page.value.picked })
  const first = all[questionAt(all, null)]
  const says = first && question(first, 0)
  return says ? [says.title, plain(says.said)].filter(Boolean).join(' ') : ''
})
</script>

<template>
  <div class="sp" @keydown.esc="escape">
    <p class="sr-only" role="status" aria-live="polite">{{ heard }}</p>
    <div ref="scroll" class="sp__b" :class="{ 'is-short': office }" tabindex="-1">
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
    <div class="m-col sp__f"><SlicesEarlier v-if="run.archived" :run="run" @back="$emit('back')" /><SlicesDock v-else :run="run" :active="active" :asking="asking" :now="now" @about="list?.show($event)" /></div>
    <SlicesRules :open="rules" :path="run.projectPath" @close="closeRules" />
  </div>
</template>

<style scoped>
.sp { flex: 1; display: flex; flex-direction: column; min-height: 0; }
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
