<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Choice, SliceRun, SliceSettings } from '~/types/slices'
import { LIMITS } from '~/slices/contract'
import type { RunDetail } from '~/slices/detail'
import { mendable } from '~/slices/record'
import { plain } from '~/slices/words'

/** The run itself: its goal, what the reviews found, what must be true with its proof, and who works on it. */
const props = defineProps<{ run: SliceRun; detail: RunDetail; now: number }>()
const { t, chosen, full, proof, found } = useSliceWords(() => props.run.projectPath)
const { go, open } = useSliceActs(() => props.run)
const set = (patch: Partial<Pick<SliceSettings, 'builder' | 'reviewer' | 'planner' | 'atOnce'>>) => go({ do: 'act', action: { kind: 'settings', patch } })
const people = computed(() => ([['builds', props.detail.builder, 'builder'], ['reviews', props.detail.reviewer, 'reviewer'], ['plans', props.detail.planner, 'planner']] as const)
  .map(([key, choice, part]) => ({ part, choice: choice as Choice, label: t(`slices.side.${key}`), same: part === 'planner' && props.detail.plannerIsBuilder })))
const asBuilder = computed(() => ({ name: t('slices.setup.plannerSame'), now: full(props.detail.builder), on: props.detail.plannerIsBuilder }))
const atOnce = computed<MenuItem[]>(() => Array.from({ length: LIMITS.atOnce }, (_, i): MenuItem => ({
  label: String(i + 1), check: 'radio', checked: props.detail.atOnce === i + 1, onSelect: () => set({ atOnce: i + 1 }),
})))
/** What a slice has to pass comes before what only gets its copy ready. */
const commands = computed(() => [...props.detail.commands].sort((a, b) => Number(a.kind === 'setup') - Number(b.kind === 'setup')))
/** The planner writes the plan with them, and until it is there nothing has to be true. */
const checks = computed(() => props.detail.checks.map(c => ({
  ...c, tone: c.dot === 'error' ? 'is-fail' as const : c.proof.code === 'accepted' ? 'is-wait' as const : undefined, said: plain(proof(c, props.now)),
})))
const counts = computed(() => found({ fixed: props.detail.found.fixed, unreal: props.detail.found.none }))
const canMend = computed(() => !props.run.archived && mendable(props.run).length > 0)
</script>

<template>
  <div>
    <SlicesPanelHead :title="t('slices.side.run')" />
    <SlicesPanelPart :title="t('slices.side.goal')">
      <div class="m-note pu__goal"><SlicesFold :text="detail.goal" :lines="8" /></div>
      <ChatAttachmentList v-if="detail.attachments.length" class="pu__f" :attachments="detail.attachments" />
    </SlicesPanelPart>

    <SlicesPanelPart v-if="counts || detail.found.left.length" :title="t('slices.side.found')">
      <SlicesPanelFinding v-for="l in detail.found.left" :key="`${l.slice.id} ${l.row.finding.id}`" :run="run" :slice="l.slice.id" :row="l.row" :of="l.slice.title" />
      <div v-if="canMend" class="m-acts pu__a"><UiButton size="sm" @click="go({ do: 'mend' })">{{ t('slices.button.fixIt') }}</UiButton></div>
      <p v-if="counts" class="m-note">{{ counts }}</p>
    </SlicesPanelPart>

    <SlicesPanelPart v-if="checks.length" :title="t('slices.mustBeTrue')">
      <SlicesPanelRow v-for="c in checks" :key="c.id" :title="c.text" :note="c.said" :tone="c.tone" :done="c.dot === 'done'" @press="open(`check:${c.id}`)" />
    </SlicesPanelPart>

    <SlicesPanelPart :title="t('slices.side.who')">
      <div v-for="p in people" :key="p.part" class="m-kv">
        <span>{{ p.label }}</span>
        <span v-if="detail.canSet" class="pu__set"><SlicesModel :project-path="run.projectPath" :choice="p.choice" :label="`${p.label}: ${full(p.choice)}`" :no-effort="p.same" :follow="p.part === 'planner' ? asBuilder : undefined" short @change="c => set({ [p.part]: c })" @follow="set({ planner: null })"><span class="m-cut">{{ p.same ? t('slices.setup.plannerSame') : chosen(p.choice) }}</span></SlicesModel></span>
        <span v-else :title="full(p.choice, true)">{{ p.same ? t('slices.setup.plannerSame') : full(p.choice, true) }}</span>
      </div>
      <div class="m-kv">
        <span>{{ t('slices.side.atOnce') }}</span>
        <UiMenu v-if="detail.canSet" class="pu__set" :items="atOnce" :width="128" placement="bottom-end" :label="t('slices.side.atOnce')">
          <template #default="{ toggle, open: on }"><UiButton variant="ghost" size="sm" :aria-label="`${t('slices.side.atOnce')}: ${detail.atOnce}`" aria-haspopup="menu" :aria-expanded="on" @click="toggle">{{ detail.atOnce }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template>
        </UiMenu>
        <span v-else class="tabular">{{ detail.atOnce }}</span>
      </div>
      <div v-if="detail.target" class="m-kv"><span>{{ t('slices.side.lands') }}</span><code :title="detail.target.branch">{{ detail.target.branch }}</code></div>
      <p v-if="detail.canSet" class="m-note m-small m-quiet">{{ t('slices.side.nextTurn') }}</p>
    </SlicesPanelPart>

    <SlicesPanelPart v-if="commands.length || detail.talks.length" :title="t('slices.side.more')">
      <SlicesPanelRow v-if="commands.length" :title="t('slices.side.commands')" :count="commands.length">
        <SlicesPanelCommand v-for="c in commands" :key="`${c.kind} ${c.command}`" :run="run" :row="c" :now="now" />
      </SlicesPanelRow>
      <SlicesPanelRow v-if="detail.talks.length" :title="t('slices.side.said')" :count="detail.talks.length"><SlicesPanelTalk :run="run" :talks="detail.talks" :now="now" @open="slice => open(slice)" /></SlicesPanelRow>
    </SlicesPanelPart>
  </div>
</template>

<style scoped>
.pu__goal { color: var(--fg); --fold-line: var(--lh-sm); }
.pu__f, .pu__a { padding: 4px 8px; }
/* Where a choice does not fit beside its name, it goes under it. */
.m-kv { flex-wrap: wrap; row-gap: 0; min-height: var(--h-row); }
/* A choice ends where the plain values end. */
.m-kv > .pu__set { display: flex; margin-left: auto; justify-content: flex-end; margin-right: -8px; overflow: visible; }
.pu__set :deep(.btn) { min-width: 0; color: var(--fg); }
</style>
