<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import { factsOf, headlineOf, landedOn, needsOf, nextStep, stageOf, wholeOf } from '~/slices/view'
import { findingsLeft, mendable, plannerOf } from '~/slices/record'
import { plain } from '~/slices/words'
import { useGit } from '~/stores/git'
import { useGitLog } from '~/stores/gitLog'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useNow } from '~/utils/time'

/**
 * A run in its tab: one column, and one box at its foot. The column is about one thing at a time: the goal while it is
 * planned, the plan until it is approved, the slices while they are built, and what came of it once it is done. Then what is
 * still open stands before what went well.
 */
const props = defineProps<{ run: SliceRun; active: boolean }>()
defineEmits<{ history: []; back: [] }>()
const threads = useThreads()
const slices = useSlices()
/** The one clock of the page: every duration on it comes from here. */
const now = useNow(1000)
const { t, facts, model, span, headline, need, mendTitle } = useSliceWords(() => props.run.projectPath)
const { go, open, page } = useSliceActs(() => props.run)
const asking = computed(() => sliceAsking(props.run))
const stage = computed(() => stageOf(props.run))
const needs = computed(() => needsOf(props.run, asking.value))
const next = computed(() => nextStep(props.run, needs.value, page.value.picked))
const numbers = computed(() => facts(factsOf(props.run, now.value)))
const left = computed(() => (stage.value === 'done' ? findingsLeft(props.run) : []))
const toMend = computed(() => (left.value.length && !props.run.archived ? mendable(props.run) : []))
const summary = computed(() => (stage.value === 'done' ? wholeOf(props.run) : ''))
/** Where the work is once it is done, and whether it is only here: that is known of the branch that is checked out. */
const landed = computed(() => {
  const at = stage.value === 'done' ? landedOn(props.run) : null
  if (!at) return null
  const here = useGit().status(props.run.projectPath)
  const only = here?.branch === at.branch && (here.upstream ? here.ahead > 0 : !!props.run.settings.newBranch)
  return { newest: at.newest, says: [t('slices.fact.on', { n: at.commits, branch: at.branch }, at.commits), only ? t('slices.fact.unpushed') : ''].filter(Boolean).join(', ') }
})
/** Only while it is built, and not of an earlier run: nobody works there. */
const canOffice = computed(() => stage.value === 'build' && !props.run.archived)
const office = computed(() => canOffice.value && slicesView.look === 'office')
const scroll = ref<HTMLElement>()
/* Another stage starts at the top, and that is where the goal opens. */
watch([stage, () => page.value.goal], ([, goal], [, was]) => { if (scroll.value && (goal || !was)) scroll.value.scrollTop = 0 })

/** Escape goes back from what is chosen to the whole run. */
function escape(e: KeyboardEvent) {
  if (e.defaultPrevented || !slices.selected[props.run.id]) return
  e.preventDefault()
  e.stopPropagation()
  slices.select(props.run.id, null)
}

const planning = computed(() => stage.value === 'planning' && props.run.status === 'running')
const last = useLastDone(() => props.run.chats.plan)
const chat = computed(() => threads.byId(props.run.chats.plan ?? ''))

/* Heard, not seen: only when something is wanted, or a stage is over. Numbers and commands never speak. */
const heard = computed(() => {
  const first = needs.value.find(n => !n.quiet)
  if (first) return [t('slices.needsYou'), first.title, plain(need(first, 0).said)].filter(Boolean).join(': ')
  if (props.run.status === 'done') return plain(headline(headlineOf(props.run, needs.value).says))
  return next.value === 'approve' && props.run.status === 'waiting' ? plain(headline({ code: 'ready' })) : ''
})
</script>

<template>
  <div class="sp" @keydown.esc="escape">
    <p class="sr-only" role="status" aria-live="polite">{{ heard }}</p>
    <SlicesOffice v-if="office" :run="run" :active="active" :needs="needs" :asking="asking" :numbers="numbers" :now="now" />
    <div v-else ref="scroll" class="sp__b" tabindex="-1">
      <div class="m-col sp__c">
        <SlicesFold v-if="stage === 'planning' || stage === 'setup' || page.goal" class="m-me sp__goal" :text="run.goal" :lines="8" />
        <ChatAttachmentList v-if="(stage === 'planning' || stage === 'setup' || page.goal) && run.attachments?.length" class="sp__files" :attachments="run.attachments" />

        <template v-if="stage === 'planning'">
          <component :is="chat ? 'button' : 'div'" v-if="planning" :type="chat ? 'button' : undefined" class="sp__who" :title="chat ? t('slices.planning.open') : undefined" @click="chat && threads.show(chat.id)">
            <UiRipenessDot status="running" aria-hidden="true" />
            <span class="m-cut">{{ t('slices.planning.who', { model: model(plannerOf(run)) }) }}<span class="m-quiet tabular"> · {{ span(now - (run.now?.at ?? run.startedAt ?? now)) }}</span></span>
            <span class="m-cut m-small m-quiet">{{ last || t('slices.planning.reads') }}</span>
          </component>
        </template>
        <header v-else-if="stage !== 'plan' && stage !== 'setup'" class="sp__h">
          <div>
            <h1 class="m-h1">{{ run.title || t('slices.untitled') }}</h1>
            <p class="m-second tabular">{{ numbers }}</p>
            <button v-if="landed" type="button" class="sp__on m-second tabular" :title="t('slices.fact.showOn')" @click="useGitLog().show(run.projectPath, landed.newest)">{{ landed.says }}</button>
          </div>
          <SlicesLook v-if="canOffice" />
        </header>

        <SlicesNeeds v-if="needs.length" :run="run" :needs="needs" :now="now" :first="next === 'need' && !page.text.trim()" />

        <SlicesPlan v-if="stage === 'plan'" :key="run.id" :run="run" />
        <template v-else-if="stage === 'build'">
          <h2 class="m-h2">{{ t('slices.slices') }}</h2>
          <SlicesList :run="run" :asking="asking" :now="now" />
          <h2 class="m-h2">{{ t('slices.mustBeTrue') }}</h2>
          <SlicesChecks :run="run" :now="now" />
        </template>
        <template v-else-if="stage === 'done'">
          <SlicesFold v-if="summary" class="sp__sum" :text="summary" :lines="8" markdown />
          <template v-if="left.length">
            <h2 class="m-h2">{{ t('slices.leftOver') }}<span v-if="toMend.length" class="m-h2__e"><UiButton size="sm" variant="ghost" :disabled="!!slices.busy[run.id]" @click="go({ do: 'act', action: { kind: 'mend', title: mendTitle(toMend) } })">{{ t('slices.mend', toMend.length) }}</UiButton></span></h2>
            <button v-for="l in left" :key="l.slice + l.finding.id" type="button" class="sp__left" @click="open({ slice: l.slice })">
              <span class="m-cut" :title="l.finding.title">{{ l.finding.title }}</span>
              <span class="m-quiet m-cut" :title="l.finding.file">{{ t(`slices.side.${l.finding.severity}`) }}<template v-if="l.finding.file"> · {{ baseName(l.finding.file) }}</template></span>
            </button>
          </template>
          <h2 class="m-h2">{{ t('slices.mustBeTrue') }}</h2>
          <SlicesChecks :run="run" :now="now" long />
          <h2 class="m-h2">{{ t('slices.slices') }}</h2>
          <SlicesList :run="run" :asking="asking" :now="now" />
        </template>
        <SlicesEvents v-if="stage === 'build' || stage === 'done'" :run="run" :now="now" />
      </div>
    </div>
    <div class="m-col sp__f"><SlicesEarlier v-if="run.archived" :run="run" :next="next" @history="$emit('history')" @back="$emit('back')" /><SlicesDock v-else :run="run" :needs="needs" :next="next" :now="now" @history="$emit('history')" /></div>
  </div>
</template>

<style scoped>
.sp { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.sp__b { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable both-edges; container: run / inline-size; outline: 0; }
/* The scrollbar's 8px on both sides come off the 16 the column keeps: its text lines up with the box's. */
.sp__c { width: min(var(--col), calc(100% - 16px)); padding: 32px 0; }
.sp__goal { margin-bottom: 16px; }
.sp__files { margin: -8px 0 16px; padding: 0 24px; }
.sp__h { display: flex; align-items: flex-start; gap: 16px; padding: 0 24px; }
.sp__h > :first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sp__h p { margin: 4px 0 0; }
.sp__on { max-width: 100%; text-align: left; overflow-wrap: anywhere; }
.sp__on:hover { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.sp__who { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; width: calc(100% - 24px); margin: 0 12px; padding: 6px 12px; border-radius: var(--radius-sm); text-align: left; }
button.sp__who:hover { background: var(--bg-hover); }
.sp__who > .ripe { margin-top: 2px; pointer-events: none; }
.sp__who > :last-child { grid-column: 2; }
.sp__sum { max-width: 72ch; margin-top: 16px; padding: 0 24px; }
.sp__left { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(40%); column-gap: 24px; align-items: center; width: calc(100% - 24px); min-height: var(--h-ctl); margin: 0 12px; padding: 0 12px; border-radius: var(--radius-sm); text-align: left; }
.sp__left:hover { background: var(--bg-hover); }
.sp__left:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.sp__h > .lo { margin-right: -6px; }
.sp__f { flex: none; padding-bottom: 16px; }
</style>
