<script setup lang="ts">
import type { Capture } from '~/utils/runWorkspace'
import type { Orchestration } from '~/types/orchestration'
import type { Step } from '~/utils/runSteps'
import { stepDot, type Said } from '~/composables/runStepWords'
import type { AgentId } from '~/types/chat'

/**
 * One step in the run's graph: a card for one of the team, a block across for the lead. Its name and what it says about
 * itself come ready (`useStepWords`); choosing it shows its details in the Run tool window.
 */
const props = defineProps<{
  run: Orchestration
  step: Step
  title: string
  says: Said[]
  agent: AgentId | null
  selected: boolean
  /** Reachable with Tab: one step of the graph is, the arrow keys reach the others. */
  tabbable: boolean
  shots: Capture[]
  /** The names of the reviewers whose findings a fix answers. */
  names: Record<string, string>
}>()
defineEmits<{ shot: [id: string] }>()
const shown = computed(() => props.step.wide ? props.shots.filter(s => s.file).slice(-4) : [])
const words = computed(() => [props.title, props.says.map(s => s.text).join(' · ')].filter(Boolean).join('\n'))
</script>

<template>
  <button
    type="button"
    class="st"
    :class="['s-' + step.state, { 'st--w': step.wide, on: selected }]"
    :data-n="step.id"
    :data-step="step.id"
    :aria-pressed="selected"
    :tabindex="tabbable ? 0 : -1"
    :title="words"
  >
    <UiRipenessDot :status="stepDot(step.state)" />
    <span class="m-cut st__t">{{ title }}</span>
    <span class="m-cut st__s"><template v-for="(s, i) in says" :key="i"><template v-if="i"> · </template><span :class="s.tone">{{ s.text }}</span></template></span>
    <span v-if="!step.wide && agent" class="st__b"><UiAgentIcon :agent="agent" /></span>
    <span v-if="step.findings.length" class="st__f">
      <span v-for="f in step.findings" :key="f.id" class="fnd">
        <UiRipenessDot :status="stepDot(f.state)" />
        <span class="m-cut">{{ f.title }}</span>
        <span class="m-small m-quiet">{{ names[f.persona] }}</span>
      </span>
    </span>
    <span v-if="shown.length" class="st__p">
      <OrchestratorThumb v-for="s in shown" :key="s.id" :run="run" :shot="s" nested @open="$emit('shot', s.id)" />
    </span>
  </button>
</template>

<style scoped>
.st { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-content: center; align-items: center; width: 100%; min-width: 0; min-height: var(--h-two); padding: 5px 7px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg-canvas); color: var(--fg); text-align: left; font-size: var(--text-sm); line-height: var(--lh-sm); transition: border-color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out); }
.st:hover { border-color: var(--line-strong); background: color-mix(in oklab, var(--bg-canvas), var(--fg) 4%); }
.st.on { border-color: var(--fg-subtle); background: color-mix(in oklab, var(--bg-canvas), var(--fg) 8%); }
.st.on .st__s, .st.on .m-quiet { color: var(--fg-muted); }
.st__t { grid-column: 2; grid-row: 1; }
.st__s { grid-column: 2 / 4; grid-row: 2; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.st__b { grid-column: 3; grid-row: 1; display: grid; color: var(--fg-subtle); }
.st__b :deep(svg) { width: 14px; height: 14px; }
.st:is(.s-plan, .s-hold, .s-skip) { border-style: dashed; }
.st:is(.s-plan, .s-hold, .s-skip) .st__t { color: var(--fg-muted); }
.st--w { min-height: var(--h-ctl); padding: 0 23px; }
.st--w .st__s { grid-column: 3; grid-row: 1; max-width: 26ch; }
.st--w:has(.st__f), .st--w:has(.st__p) { padding-block: 5px; }
.st--w:has(.st__p) { padding-bottom: 7px; }
.st__f { grid-column: 1 / -1; display: grid; margin-top: 4px; }
.fnd { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; height: 24px; color: var(--fg-muted); }
.st__p { grid-column: 2 / -1; display: flex; gap: 8px; margin: 4px 0; }
.st__p > * { width: 120px; }
@container run (min-width: 660px) { .st--w .st__s { max-width: 48ch; } }

/* Too many side by side: the layer is one block with a row for each. */
.is-list .st { min-height: var(--h-row); padding: 0 20px; border: 0; border-radius: var(--radius-xs); background: none; grid-template-columns: 16px auto minmax(0, 1fr); }
.is-list .st:hover { background: var(--bg-hover); }
.is-list .st.on { background: var(--bg-active); }
.is-list .st__s { grid-column: 3; grid-row: 1; text-align: right; }
.is-list .st__b { display: none; }
</style>
