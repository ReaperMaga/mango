<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'

/** The plan's earlier versions, newest first, saying which phases were different from the ones there now. */
const props = defineProps<{ run: Orchestration }>()
const { t, phaseName } = useOrchestratorWords()
const ui = runView(props.run)
const entries = computed(() => props.run.plan?.history.slice().reverse() ?? [])
const shown = ref<number | null>(null)
const entry = computed(() => entries.value.find(e => e.revision === shown.value) ?? entries.value[0])
const options = computed(() => entries.value.map(e => ({ value: e.revision, label: t('runUI.revision', { n: e.revision }) })))
type Old = NonNullable<typeof entry.value>['phases'][number]
const changed = (p: Old) => JSON.stringify(p) !== JSON.stringify(props.run.phases.find(x => x.id === p.id))
</script>

<template>
  <UiDialog :open="ui.dialog === 'plans' && !!entry" :title="t('teamUI.menu.plans')" :width="600" @close="ui.dialog = ''">
    <template v-if="entry">
      <UiSelect v-if="entries.length > 1" :model-value="entry.revision" :label="t('teamUI.menu.plans')" :options="options" @update:model-value="v => (shown = v)" />
      <section v-for="(p, i) in entry.phases" :key="p.id" class="pl selectable">
        <h3>{{ i + 1 }}. {{ phaseName({ title: p.title, stage: run.phases.find(x => x.id === p.id)?.stage }) }}<span v-if="changed(p)" class="is-wait"> · {{ t('runUI.changed') }}</span></h3>
        <p class="m-second">{{ redactCredentials(p.goal) }}</p>
        <ul v-if="p.checks?.length" class="m-second"><li v-for="c in p.checks" :key="c">{{ redactCredentials(c) }}</li></ul>
        <p v-for="x in p.tasks" :key="x.id" class="m-second"><span class="pl__t">{{ graphTitle(x.title) }}</span> {{ redactCredentials(x.brief) }}<template v-if="x.dependsOn?.length"> ({{ t('runUI.deps') }}: {{ x.dependsOn.map(id => graphTitle(p.tasks?.find(y => y.id === id)?.title)).filter(Boolean).join(', ') }})</template></p>
      </section>
    </template>
  </UiDialog>
</template>

<style scoped>
.pl { display: grid; gap: 4px; overflow-wrap: anywhere; }
.pl + .pl { padding-top: 16px; border-top: 1px solid var(--line-soft); }
.pl h3 { font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.pl ul { margin: 0; padding-left: 16px; }
.pl p { margin: 0; white-space: pre-wrap; }
.pl__t { color: var(--fg); }
</style>
