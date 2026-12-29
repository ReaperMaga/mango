<script setup lang="ts">
import { MessageSquare } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import type { CommandRow, SliceDetail } from '~/slices/detail'
import { passed } from '~/slices/record'
import { plain } from '~/slices/words'
import { useThreads } from '~/stores/threads'
import { commitDiffTabId } from '~/utils/commitDiffTabs'

/** Everything about one slice: what it is doing, what it says it did, what proves it, what was found, and the change. */
const props = defineProps<{ run: SliceRun; slice: SliceDetail; now: number }>()
const threads = useThreads()
const { t, row, checked, result } = useSliceWords(() => props.run.projectPath)
const { go, open, items, showNeeds } = useSliceActs(() => props.run)
const says = computed(() => row(props.slice.row, props.now))
const more = computed(() => items(props.slice.buttons))

/** What never ran is only a promise: the page says those of the project under the plan. */
const commands = computed(() => props.slice.commands.filter(c => c.run && (c.kind !== 'setup' || !passed(c.run))))
const broke = computed(() => commands.value.filter(c => !passed(c.run) && !c.broken && !c.old).length)
const dotOf = (c: CommandRow) => (c.old || c.broken ? 'idle' as const : passed(c.run) ? 'done' as const : 'error' as const)
const textOf = (c: CommandRow) => (c.kind === 'kept' ? t('slices.side.kept', { text: c.text ?? '' }) : c.kind === 'setup' ? t('slices.edit.setup') : undefined)

const openOnes = computed(() => props.slice.findings.filter(f => f.open))
const settled = computed(() => props.slice.findings.filter(f => !f.open))
/** A few serious ones are what the person came for: they stand open. */
const few = computed(() => openOnes.value.filter(f => f.finding.severity === 'serious').length <= 2)
const inChange = (path: string | undefined) => !!path && !!props.slice.change?.files.some(f => f.path === path)
function showFile(path: string) {
  if (props.slice.change) threads.show(commitDiffTabId(props.run.projectPath, props.slice.change.commit, path))
}
const talks = computed(() => props.slice.words.map(n => ({ at: n.at, said: [n] })))
const chats = computed(() => props.slice.chats.filter(c => threads.byId(c.id)))
/** What it got stuck at comes first: that is what the person is here for. */
const parts = computed(() => {
  const all = ['did', 'checks', 'findings'] as const
  const { does } = props.slice.row
  const at = does.code !== 'stuck' ? undefined : does.reason === 'findings' ? 'findings' : does.reason === 'checks' || does.reason === 'command' ? 'checks' : undefined
  return at ? [at, ...all.filter(x => x !== at)] : all
})
/** Nothing has come of it yet: then what it is meant to be is all there is to read. */
const bare = computed(() => !props.slice.did && !props.slice.change && props.slice.row.group !== 'landed' && props.slice.row.group !== 'left')
</script>

<template>
  <div class="ps">
    <header class="ps__h">
      <UiRipenessDot :status="slice.row.dot" aria-hidden="true" />
      <h2 class="ps__t selectable">{{ slice.title }}</h2>
      <OrchestratorMore v-if="more.length" class="ps__more" :items="more" :label="t('slices.moreFor', { title: slice.title })" />
      <button v-if="slice.needs" type="button" class="ps__s is-wait" :title="t('slices.side.toPage')" @click="showNeeds"><SlicesText :said="says" /></button>
      <p v-else class="ps__s tabular" :title="plain(says)"><SlicesText :said="says" /></p>
    </header>

    <template v-for="part in parts" :key="part">
      <SlicesPanelPart v-if="part === 'did' && (slice.did || slice.pictures.length)" :title="t('slices.side.did')">
        <div v-if="slice.did" class="m-note ps__md"><SlicesFold :text="slice.did" :lines="8" markdown /></div>
        <ChatAttachmentList v-if="slice.pictures.length" class="ps__p" :attachments="slice.pictures" />
      </SlicesPanelPart>
      <SlicesPanelPart v-if="part === 'checks' && slice.checks.length" :title="t('slices.mustBeTrue')">
        <template v-for="c in slice.checks" :key="c.id">
          <SlicesPanelResult v-if="c.command" :dot="c.dot" :says="checked(c, now)" :text="c.text" :command="c.command" :planned="c.planned" :run="c.run" />
          <button v-else type="button" class="m-row is-two m-row--end0" @click="open({ slice: slice.id, check: c.id })">
            <UiRipenessDot :status="c.dot" aria-hidden="true" />
            <span class="m-row__m"><span class="ps__c">{{ c.text }}</span><span class="m-row__s">{{ checked(c, now) }}</span></span>
          </button>
        </template>
      </SlicesPanelPart>
      <SlicesPanelPart v-if="part === 'checks' && commands.length" :key="`commands ${broke > 0}`" :title="t('slices.side.commands')" fold :open="broke > 0" :fail="broke > 0" :aside="broke ? t('slices.side.someFailed', { n: broke }, broke) : commands.every(c => passed(c.run)) ? t('slices.side.allPassed') : undefined">
        <SlicesPanelResult v-for="c in commands" :key="c.command" :dot="dotOf(c)" :says="result(c, now)" :text="textOf(c)" :command="c.command" :run="c.run" />
      </SlicesPanelPart>
      <SlicesPanelPart v-if="part === 'findings' && openOnes.length" :title="t('slices.side.findings')" :aside="openOnes.length > 1 ? String(openOnes.length) : undefined">
        <SlicesPanelFinding v-for="f in openOnes" :key="f.finding.id" :row="f" :open="few && f.finding.severity === 'serious'" :linked="inChange(f.finding.file)" @file="showFile" @dismiss="go({ do: 'act', action: { kind: 'dismiss', slice: slice.id, finding: f.finding.id } })" />
      </SlicesPanelPart>
    </template>

    <SlicesPanelPart v-if="slice.change" :title="t('slices.side.change')">
      <template #aside><span class="ps__add">+{{ slice.change.added }}</span>&nbsp;<span class="ps__del">−{{ slice.change.removed }}</span></template>
      <SlicesPanelFiles :change="slice.change" @open="showFile" />
    </SlicesPanelPart>

    <SlicesPanelPart v-if="settled.length" :title="t(openOnes.length ? 'slices.side.settled' : 'slices.side.findings')" fold :aside="openOnes.length ? String(settled.length) : `${t('slices.side.settled')} · ${settled.length}`">
      <SlicesPanelFinding v-for="f in settled" :key="f.finding.id" :row="f" :linked="inChange(f.finding.file)" @file="showFile" />
    </SlicesPanelPart>
    <SlicesPanelPart v-if="talks.length" :title="t('slices.side.said')" fold :aside="String(talks.length)"><SlicesPanelTalk :run="run" :talks="talks" :now="now" here /></SlicesPanelPart>
    <SlicesPanelPart v-if="slice.brief" :title="t('slices.side.told')" fold :open="bare"><div class="m-note ps__md selectable"><ChatMarkdown :text="slice.brief" /></div></SlicesPanelPart>
    <SlicesPanelPart v-if="chats.length" :title="t('slices.side.chats')">
      <button v-for="c in chats" :key="c.who" type="button" class="m-row m-row--end0" @click="threads.show(c.id)"><MessageSquare aria-hidden="true" /><span class="m-cut">{{ t(`slices.side.${c.role}`) }}</span></button>
    </SlicesPanelPart>
  </div>
</template>

<style scoped>
.ps { padding-bottom: 16px; }
.ps__h { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: start; padding: 0 8px; }
.ps__h > .ripe { margin-top: 3px; }
.ps__t { margin: 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); overflow-wrap: anywhere; text-wrap: balance; }
.ps__more { margin: -3px -6px -3px 0; }
.ps__s { grid-column: 2 / -1; justify-self: start; margin: 0; text-align: left; color: var(--fg-muted); overflow-wrap: anywhere; }
.ps__s.is-wait { color: var(--ripe-waiting-fg); }
button.ps__s:hover { text-decoration: underline; text-underline-offset: 3px; }
.ps__md { --fold-line: var(--lh-sm); }
.ps__md :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.ps__p { padding: 4px 8px; }
.ps__c { display: block; color: var(--fg); overflow-wrap: anywhere; text-wrap: pretty; }
.ps__add { color: var(--diff-add-fg); }
.ps__del { color: var(--diff-del-fg); }
</style>
