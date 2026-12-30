<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import type { Choice, SliceRun, SliceSettings } from '~/types/slices'
import { LIMITS } from '~/slices/contract'
import type { CommandRow, RunDetail } from '~/slices/detail'
import { passed } from '~/slices/record'

/** The run itself: its goal, who works on it, the commands every slice has to pass, and all that was said. */
const props = defineProps<{ run: SliceRun; detail: RunDetail; now: number }>()
const { t, chosen, full, result } = useSliceWords(() => props.run.projectPath)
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
const dotOf = (c: CommandRow) => (!c.run || c.broken ? 'idle' as const : passed(c.run) ? 'done' as const : 'error' as const)
const saysOf = (c: CommandRow) => [result(c, props.now), c.on && !passed(c.run) ? t('slices.side.onSlice', { title: c.on.title }) : ''].filter(Boolean).join(', ')
</script>

<template>
  <div class="pu">
    <SlicesPanelPart class="pu__first" :title="t('slices.side.goal')">
      <div class="m-note pu__goal"><SlicesFold :text="detail.goal" :lines="8" /></div>
      <ChatAttachmentList v-if="detail.attachments.length" class="pu__f" :attachments="detail.attachments" />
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

    <SlicesPanelPart v-if="detail.commands.length" :title="t('slices.everySlice')">
      <SlicesPanelResult v-for="c in commands" :key="`${c.kind} ${c.command}`" :dot="dotOf(c)" :says="saysOf(c)" :text="c.kind === 'setup' ? t('slices.edit.setup') : undefined" :command="c.command" :run="c.run" />
    </SlicesPanelPart>
    <SlicesPanelPart v-if="detail.talks.length" :title="t('slices.side.said')"><SlicesPanelTalk :run="run" :talks="detail.talks" :now="now" @open="slice => open({ slice })" /></SlicesPanelPart>
  </div>
</template>

<style scoped>
.pu { padding-bottom: 16px; }
.pu__first { margin-top: 0; }
.pu__goal { color: var(--fg); --fold-line: var(--lh-sm); }
.pu__f { padding: 4px 8px; }
.pu .m-kv { min-height: var(--h-row); }
/* A choice ends where the plain values end. */
.m-kv > .pu__set { display: flex; justify-content: flex-end; margin-right: -8px; overflow: visible; }
.pu__set :deep(.btn) { min-width: 0; color: var(--fg); }
</style>
