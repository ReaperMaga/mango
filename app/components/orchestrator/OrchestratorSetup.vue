<script setup lang="ts">
import { Paperclip, Play } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import { useAttachmentInput } from '~/composables/useAttachmentInput'
import { call } from '~/composables/useBackend'
import { envOf } from '~/utils/envShared'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A draft: the goal, the team and how it runs, then Start. What stops a start is said where it belongs
 * (a persona's in its row) and listed above the settings.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()

const nameId = useId()
const goalId = useId()
const problems = computed(() => orch.problemsOf(props.run.id))
const listed = computed(() => problems.value.map((p) => {
  const text = t(`orchestrator.problems.${p.code}`)
  const persona = p.persona ? props.run.personas.find(x => x.id === p.persona) : undefined
  return { key: `${p.code}:${p.persona ?? ''}`, text: persona ? t('orchestrator.problems.persona', { name: personaName(persona), problem: text }) : text }
}))
const goalMissing = computed(() => problems.value.some(p => p.code === 'no-goal'))
/** The goal's own error shows once the field was left empty, not on a fresh draft. */
const showProblems = ref(false)

const generating = ref(false)
const starting = ref(false)
const goalField = ref<HTMLTextAreaElement | null>(null)
const goalZone = ref<HTMLElement | null>(null)
const attachments = computed<Attachment[]>({
  get: () => props.run.goalAttachments ?? [],
  set: goalAttachments => orch.update(props.run.id, { goalAttachments }),
})
const remote = computed(() => envOf(props.run.projectPath))
const { pending, attachError, fileInput, dropping, pick, onFileInput, onPaste, removeAttachment } =
  useAttachmentInput(attachments, goalField, goalZone, {
    async prepare(file) {
      if (!remote.value) return file
      const path = await call('attachment_put_remote', { ...remote.value, path: file.path })
      return { ...file, path }
    },
  })

async function start() {
  if (problems.value.length || starting.value || pending.value.length) return
  starting.value = true
  try { await orch.start(props.run.id) } finally { starting.value = false }
}
</script>

<template>
  <div class="setup">
    <header class="island setup__header">
      <h2>{{ t('orchestrator.overview.newRun') }}</h2>
      <slot />
      <UiButton variant="primary" :loading="starting" :disabled="!!problems.length || !!pending.length" @click="start"><Play /> {{ t('orchestrator.setup.start') }}</UiButton>
    </header>
    <div class="island setup__main">
      <UiField :for="nameId" :label="t('orchestrator.titleLabel')">
        <input
          :id="nameId"
          class="input setup__name"
          maxlength="200"
          autocomplete="off"
          :value="run.title"
          :placeholder="t('orchestrator.untitled')"
          @change="orch.update(run.id, { title: ($event.target as HTMLInputElement).value })"
        >
      </UiField>
      <section ref="goalZone" class="setup__goal">
        <UiField
          :for="goalId"
          :label="t('orchestrator.setup.goal')"
          :error="attachError || (showProblems && goalMissing ? t('orchestrator.problems.no-goal') : null)"
        >
          <template #action>
            <UiButton size="sm" variant="ghost" :title="t('chat.composer.attach')" :disabled="starting" @click="pick">
              <Paperclip /> {{ t('shell.backend.attach') }}
            </UiButton>
          </template>
          <input ref="fileInput" type="file" multiple hidden @change="onFileInput">
          <textarea
            :id="goalId"
            ref="goalField"
            class="setup__goal-field"
            :value="run.goal"
            rows="4"
            :placeholder="t('orchestrator.setup.goalPlaceholder')"
            :title="t('orchestrator.setup.goalHint')"
            @paste="onPaste"
            @input="orch.update(run.id, { goal: ($event.target as HTMLTextAreaElement).value })"
            @blur="showProblems = true"
          />
          <ChatAttachmentList
            v-if="attachments.length || pending.length"
            :attachments="attachments"
            :pending="pending"
            :removable="!starting"
            @remove="removeAttachment"
          />
          <p v-if="remote" class="setup__hint">{{ t('orchestrator.setup.remoteFiles') }}</p>
        </UiField>
        <p v-if="dropping" class="setup__drop" aria-hidden="true">{{ t('chat.composer.drop') }}</p>
      </section>
      <OrchestratorTeam :run="run" :problems="problems" :attaching="!!pending.length" @generate="generating = true" />
    </div>

    <aside class="island setup__side">
      <h3 class="setup__head">{{ t('orchestrator.setup.settings') }}</h3>

      <div v-if="listed.length" class="setup__problems" role="status">
        <p class="setup__problems-head">{{ t('orchestrator.setup.toFix') }}</p>
        <ul role="list">
          <li v-for="p in listed" :key="p.key">{{ p.text }}</li>
        </ul>
      </div>
      <p v-else-if="pending.length" class="setup__hint" role="status">{{ t('chat.composer.attaching') }}</p>
      <OrchestratorSettings :run="run" />
    </aside>

    <OrchestratorGenerateDialog :open="generating" :run="run" @close="generating = false" />
  </div>
</template>

<style scoped>
.setup {
  display: grid;
  height: 100%;
  grid-template-columns: minmax(0, 1fr) clamp(292px, 32%, 440px);
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--island-gap);
}
.setup__header { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); padding: var(--space-3) var(--orc-pad); }
.setup__header h2 { margin: 0 auto 0 0; font-size: var(--text-xl); font-weight: 620; }
.setup__main, .setup__side { display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: var(--space-5); overflow: auto; padding: var(--orc-pad); }
.setup__goal { position: relative; min-width: 0; }
.setup__drop {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  border: 1px solid var(--accent-line);
  border-radius: var(--radius-md);
  background: color-mix(in oklab, var(--bg-panel) 88%, transparent);
  color: var(--accent-ink);
  pointer-events: none;
}
.setup__goal-field {
  width: 100%;
  min-height: 112px;
  padding: var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-md);
  line-height: var(--leading-chat);
  resize: vertical;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.setup__goal-field::placeholder { color: var(--fg-faint); }
.setup__goal-field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
:deep(.field.has-error) .setup__goal-field { border-color: color-mix(in oklch, var(--ripe-error) 60%, transparent); }

.setup__side { gap: var(--space-3); }
.setup__side :deep(.field + .field) { margin-top: 0; }
.setup__head { margin: 0; font-size: var(--text-lg); font-weight: 620; color: var(--fg); min-height: 28px; display: flex; align-items: center; }
.setup__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.setup__problems { font-size: var(--text-xs); color: var(--ripe-error-fg); }
.setup__problems-head { margin: 0 0 2px; font-weight: 560; }
.setup__problems ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }

@container orc (max-width: 790px) {
  .setup { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto; height: auto; }
  .setup__header { position: sticky; top: 0; z-index: 1; }
  .setup__main, .setup__side { padding: var(--space-3); }
}
</style>
