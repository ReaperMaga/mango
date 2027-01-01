<script setup lang="ts">
import { ArrowRight, ArrowUpRight, Check, ChevronRight, CircleDashed, CircleX, GitCommitHorizontal, MessagesSquare } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import type { SliceDetail } from '~/slices/detail'
import { sliceOf } from '~/slices/record'
import { readable } from '~/slices/replies'
import { rowOf, type Dot } from '~/slices/view'
import { plain } from '~/slices/words'
import { useGitLog } from '~/stores/gitLog'
import { useThreads } from '~/stores/threads'
import { commitDiffTabId } from '~/utils/commitDiffTabs'

/** A slice in the map or the Run tool window. Checks open on top of it. */
const props = defineProps<{ run: SliceRun; slice: SliceDetail; now: number }>()
const threads = useThreads()
const { t, row, checked, agent } = useSliceWords(() => props.run.projectPath)
const { icon, status } = useSliceMapWords(() => props.run)
const { open, items } = useSliceActs(() => props.run)
const more = computed(() => items(props.slice.buttons))
const tabs = ['overview', 'files', 'chat'] as const
const tab = ref<typeof tabs[number]>('overview')
const panel = ref<HTMLElement>()
function show(next: typeof tab.value) {
  tab.value = next
  const body = panel.value?.parentElement
  if (body) body.scrollTop = 0
  panel.value?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus({ preventScroll: true })
}

const source = computed(() => sliceOf(props.run, props.slice.id))
const commit = computed(() => source.value?.landed?.undone ? undefined : source.value?.landed?.commit)
const deps = computed(() => {
  const asking = sliceAsking(props.run)
  return (source.value?.after ?? []).flatMap(id => {
    const s = sliceOf(props.run, id)
    return s ? [rowOf(props.run, s, asking)] : []
  })
})
const tones: Record<Dot, string> = { idle: 'm-second', running: 'is-run', error: 'is-fail', done: 'is-done', waiting: 'is-wait' }
const doing = computed(() => row(props.slice.row, props.now))
const summary = computed(() => props.slice.did ? readable(props.slice.did) : source.value?.brings || props.slice.brief)
/** An old result says nothing about the current change. A check left out no longer counts. */
const passed = computed(() => {
  const checks = props.slice.checks.filter(c => c.state !== 'left')
  return checks.length ? t('slices.map.passed', { done: checks.filter(c => c.dot === 'done').length, n: checks.length }) : ''
})

function showFile(path: string) {
  if (props.slice.change) threads.show(commitDiffTabId(props.run.projectPath, props.slice.change.commit, path))
}

const chats = computed(() => props.slice.chats.flatMap(c => {
  const chat = threads.byId(c.id)
  return chat?.team?.run === props.run.id && chat.team.persona === c.who ? [{ role: c.role, chat }] : []
}))
const author = computed(() => chats.value.find(c => c.role === (source.value?.state === 'reviewing' ? 'reviewer' : 'builder')))
const talks = computed(() => props.slice.words.map(n => ({ at: n.at, said: [n] })))
/** Show the latest reply from each agent. Its full chat opens in its own tab. */
const replies = computed(() => chats.value.map(({ role, chat }) => {
  const thread = threads.shown(chat)
  const last = thread.messages.findLast(m => m.role === 'agent')
  const live = last === thread.messages.at(-1) && ['running', 'waiting', 'queued'].includes(thread.status)
  const text = last?.parts.flatMap(p => p.type === 'text' ? [readable(p.text, live)] : []).join('\n\n')
  return { role, chat, text, live }
}))
</script>

<template>
  <div ref="panel" class="detail">
    <header class="detail__head">
      <div class="m-acts detail__title">
        <component :is="icon(slice.row)" aria-hidden="true" />
        <h2 class="m-grow selectable" :title="slice.title">{{ slice.title }}</h2>
        <span class="m-acts m-small detail__status" :class="tones[slice.row.dot]"><UiRipenessDot :status="slice.row.dot" aria-hidden="true" />{{ status(slice.row) }}</span>
      </div>
      <div class="m-acts">
        <div class="m-tabs" role="group" :aria-label="slice.title">
          <button v-for="key in tabs" :key="key" :data-tab="key" type="button" class="m-tab is-short" :class="{ 'is-on': tab === key }" :aria-pressed="tab === key" @click="show(key)">
            {{ t(`slices.map.${key}`) }}<span v-if="key === 'files'" class="m-n">{{ slice.counts.files }}</span>
          </button>
        </div>
        <OrchestratorMore v-if="more.length" :items="more" :label="t('slices.moreFor', { title: slice.title })" />
      </div>
    </header>

    <div v-if="tab === 'overview'">
      <div class="detail__summary">
        <div v-if="author" class="m-acts m-small m-second"><UiAgentIcon :agent="author.chat.agent" /><b>{{ agent(author.chat.agent) }}</b>{{ t(`slices.side.${author.role}`) }}</div>
        <SlicesFold v-if="summary" :text="summary" :lines="5" markdown><ChatMarkdown :text="summary" :base="run.projectPath" /></SlicesFold>
        <div v-if="plain(doing) !== status(slice.row)" class="m-second tabular selectable"><SlicesText :said="doing" /></div>
        <button v-if="commit" type="button" class="m-acts is-done" :title="t('git.diff.showInLog', { commit })" @click="useGitLog().show(run.projectPath, commit)">
          <GitCommitHorizontal aria-hidden="true" />{{ t('slices.map.landed') }}<code>{{ commit.slice(0, 7) }}</code>
        </button>
        <UiButton v-if="chats.length || talks.length" size="sm" variant="ghost" @click="show('chat')"><MessagesSquare aria-hidden="true" />{{ t('slices.map.viewChat') }}<ArrowUpRight aria-hidden="true" /></UiButton>
      </div>

      <SlicesPanelPart v-if="slice.problems.length" :title="t('slices.side.problems')">
        <SlicesPanelFinding v-for="f in slice.problems" :key="f.finding.id" :run="run" :slice="slice.id" :row="f" />
      </SlicesPanelPart>

      <section v-if="slice.checks.length" class="detail__part">
        <div class="m-head"><h3>{{ t('slices.map.checks') }}</h3><span class="m-head__e">{{ passed }}</span></div>
        <button v-for="c in slice.checks" :key="c.id" type="button" class="m-row detail__check" :title="checked(c, now)" @click="open(`check:${c.id}`)">
          <Check v-if="c.dot === 'done'" class="is-done" role="img" :aria-label="t('slices.side.proven')" />
          <CircleX v-else-if="c.dot === 'error'" class="is-fail" aria-hidden="true" />
          <CircleDashed v-else role="img" :aria-label="t('slices.proof.open')" />
          <span class="m-row__m">{{ c.text }}<span v-if="c.old || c.dot === 'error' || c.state === 'accepted' || c.state === 'left'" class="m-row__s" :class="{ 'is-fail': c.dot === 'error', 'is-wait': c.state === 'accepted' }">{{ checked(c, now) }}</span></span>
          <span class="m-row__e"><ChevronRight aria-hidden="true" /></span>
        </button>
      </section>
      <SlicesPanelMore :run="run" :slice="slice" :now="now" />

      <section v-if="deps.length" class="detail__part">
        <div class="m-head"><h3>{{ t('slices.map.depends') }}</h3></div>
        <button v-for="r in deps" :key="r.id" type="button" class="m-row" @click="open(r.id)">
          <UiRipenessDot :status="r.dot" aria-hidden="true" /><span class="m-cut" :title="r.title">{{ r.title }}</span>
          <span class="m-acts m-small" :class="tones[r.dot]">{{ status(r) }}<ArrowRight aria-hidden="true" /></span>
        </button>
      </section>
    </div>

    <section v-else-if="tab === 'files'">
      <div class="m-head"><h3>{{ t('slices.side.files') }}</h3></div>
      <SlicesPanelFiles v-if="slice.change" :change="slice.change" @open="showFile" />
      <p v-else class="m-note">{{ t('slices.map.noFiles') }}</p>
    </section>

    <section v-else>
      <div v-if="slice.brief">
        <div class="m-head"><h3>{{ t('slices.side.told') }}</h3></div>
        <SlicesFold class="m-note" :text="slice.brief" :lines="5" markdown><ChatMarkdown :text="slice.brief" :base="run.projectPath" /></SlicesFold>
      </div>
      <div v-for="c in replies" :key="c.chat.id" class="detail__part">
        <button type="button" class="m-row" @click="threads.show(c.chat.id)">
          <UiAgentIcon :agent="c.chat.agent" /><span class="m-cut"><b>{{ agent(c.chat.agent) }}</b> · {{ t(`slices.side.${c.role}`) }}</span>
          <span class="m-row__e"><ArrowUpRight aria-hidden="true" /></span>
        </button>
        <SlicesFold v-if="c.text" class="m-note" :text="c.text" :lines="6" markdown>
          <ChatMarkdown :text="c.text" :base="c.chat.projectPath" :thread-id="c.chat.id" :streaming="c.live" />
        </SlicesFold>
      </div>
      <div v-if="talks.length" class="detail__part"><SlicesPanelTalk :run="run" :talks="talks" :now="now" here /></div>
      <p v-else-if="!chats.length" class="m-note m-quiet">{{ t('slices.map.noChat') }}</p>
    </section>
  </div>
</template>

<style scoped>
.detail { --fold-line: var(--lh-sm); overflow-wrap: anywhere; display: flow-root; }
.detail__head { position: sticky; top: -16px; z-index: 1; margin: -16px 0 16px -8px; padding: 16px 0 8px 8px; background: var(--bg-canvas); border-bottom: 1px solid var(--line-soft); }
/* Shift+Tab can bring a row up behind the pinned tabs and a two-line title. */
.detail > :not(header) :deep(:is(button, a)) { scroll-margin-top: 112px; }
.detail__title { padding: 0 8px 12px; }
.detail__title h2 { margin: 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); text-wrap: pretty; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.detail__head .m-tabs { flex-wrap: wrap; }
.detail__title > svg { color: var(--fg-muted); }
.detail__status { gap: 4px; max-width: 46%; }
.detail__summary { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 8px; padding-bottom: 12px; margin: 0 8px; border-bottom: 1px solid var(--line-soft); }
.detail__summary button:hover code { text-decoration: underline; text-underline-offset: 3px; }
.detail__summary .btn { margin-left: -8px; }
.detail__part { margin-top: 12px; }
.detail :deep(.m-head h3), .detail b { font-size: var(--text-sm); font-weight: var(--strong); color: var(--fg); }
.detail :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.detail .m-acts > svg, .detail__check > svg { width: 16px; height: 16px; stroke-width: 1.75; }
.detail__check { align-items: start; padding-block: 4px; }
.detail__check > svg { width: 14px; height: 14px; margin-top: 3px; }
.detail__check > .is-done { color: var(--ripe-done-fg); }
.detail__check > .is-fail { color: var(--ripe-error-fg); }
.detail__check .m-row__s { white-space: normal; }
.detail__check .m-row__e { height: var(--lh-sm); }
@media (max-height: 740px) {
  .detail__head { padding-top: 12px; margin-bottom: 12px; }
  .detail__title { padding-bottom: 8px; }
}
</style>
