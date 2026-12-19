<script setup lang="ts">
import { ChevronDown, Info, TriangleAlert } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { useOrchestrator } from '~/stores/orchestrator'
import { useWorkspace } from '~/stores/workspace'
import { openExternal } from '~/composables/useBackend'
import { repoNameFrom, repoNameProblem } from '~/utils/orchestratorView'

/**
 * "Plan on GitHub", in a draft's settings: the switch, what it does, and whether the project can: the repository the
 * issues go to, or why not with the way out (sign in to `gh` in Settings > Version control). A project with no GitHub
 * repository yet (and no origin elsewhere) is offered one, made only by the person's own click: where, name, private
 * or public (public asks once more). Chosen while the run is a draft; the overview shows it read-only afterwards.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const ws = useWorkspace()
const { t } = useI18n()

const path = computed(() => props.run.projectPath)
onMounted(() => { if (props.run.status === 'draft') void orch.checkTracker(path.value) })

const on = computed(() => !!props.run.tracker)
const info = computed(() => orch.trackerState(path.value))
const ready = computed(() => info.value.state === 'ready')
/** A repository can be made here: none on GitHub, and no origin pointing elsewhere. */
const creatable = computed(() => info.value.state === 'no-repo' && !!info.value.canCreate)
/** Turning it on needs a way to GitHub (or one that can be made); turning it off never waits. */
const canToggle = computed(() => on.value || ready.value || creatable.value || info.value.state === 'signed-out' || info.value.state === 'no-gh')
const stateText = computed(() => {
  const s = info.value
  if (s.state === 'no-repo' && !s.canCreate) return t('orchestrator.setup.githubState.elsewhere')
  if (s.state === 'error' && s.detail) return s.detail
  return t(`orchestrator.setup.githubState.${s.state}`)
})
/** The words take the waiting grade only when it is on and cannot work; off, a reason is just a reason. */
const tone = computed(() => (ready.value || info.value.state === 'checking' || (on.value && creatable.value) ? '' : on.value ? 'is-waiting' : 'is-quiet'))

/** The repository's page: what was just made, else from `owner/repo` (or `host/owner/repo` off github.com). */
const repoUrl = computed(() => {
  if (made.value?.repo === info.value.repo && made.value?.url) return made.value.url
  const r = info.value.repo ?? ''
  return r.split('/').length === 3 ? `https://${r}` : `https://github.com/${r}`
})
function openRepo() {
  if (/^https:\/\//i.test(repoUrl.value)) openExternal(repoUrl.value).catch(() => {})
}

/* ---------- making a repository ---------- */
const owner = ref<string | null>(null)
const name = ref(repoNameFrom(props.run.projectPath))
const visibility = ref<'private' | 'public'>('private')
const busy = ref(false)
const failed = ref<string | null>(null)
const touched = ref(false)
/** What `createRepository` answered last, when it made one (its push may still have failed in an environment). */
const made = ref<{ repo: string; url: string; problem?: string } | null>(null)

const showForm = computed(() => on.value && creatable.value)
watch(showForm, (shown) => {
  if (!shown || orch.owners.list || orch.owners.loading) return
  void orch.repoOwners().then((list) => { owner.value ??= list[0] ?? null })
}, { immediate: true })
watch(() => orch.owners.list, (list) => { if (list?.length && !owner.value) owner.value = list[0]! })

const nameProblem = computed(() => (touched.value ? repoNameProblem(name.value) : null))
const ownerItems = computed<MenuItem[]>(() => (orch.owners.list ?? []).map((o, i) => ({
  label: o,
  hint: i === 0 ? t('orchestrator.setup.repo.you') : undefined,
  check: 'radio',
  checked: o === owner.value,
  onSelect: () => { owner.value = o },
})))
const canCreate = computed(() => !!owner.value && !repoNameProblem(name.value) && !busy.value)

/* A public repository asks once more, for a few seconds, before it is made. */
const confirming = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
watch(visibility, () => { confirming.value = false })
onBeforeUnmount(() => clearTimeout(confirmTimer))

async function create() {
  touched.value = true
  if (!canCreate.value || !owner.value) return
  if (visibility.value === 'public' && !confirming.value) {
    confirming.value = true
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => (confirming.value = false), 4000)
    return
  }
  clearTimeout(confirmTimer)
  confirming.value = false
  busy.value = true
  failed.value = null
  try {
    const r = await orch.createRepository(path.value, { owner: owner.value, name: name.value.trim(), private: visibility.value === 'private' })
    if (r.ok) made.value = { repo: r.repo, url: r.url, ...(r.problem ? { problem: r.problem } : {}) }
    else failed.value = r.problem
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <!-- Started: the choice is fixed; it is only said, with the repository when there is one. -->
  <div v-if="run.status !== 'draft'" class="trk">
    <div class="trk__text">
      <span class="trk__label">{{ t('orchestrator.setup.github') }}</span>
      <span class="trk__hint">{{ run.tracker ? (run.tracker.repo ? t('orchestrator.setup.githubFixedOn', { repo: run.tracker.repo }) : t('orchestrator.setup.githubFixedOnPlain')) : t('orchestrator.setup.githubFixedOff') }}</span>
    </div>
  </div>
  <div v-else class="trk">
    <div class="trk__line">
      <div class="trk__text">
        <span id="orc-github" class="trk__label">{{ t('orchestrator.setup.github') }}</span>
        <span class="trk__hint">{{ t('orchestrator.setup.githubHint') }}</span>
      </div>
      <SettingsSwitch
        :model-value="on"
        labelledby="orc-github"
        :disabled="!canToggle"
        @update:model-value="(v: boolean) => orch.setTracker(run.id, v)"
      />
    </div>

    <p class="trk__state" :class="tone" role="status">
      <TriangleAlert v-if="tone === 'is-waiting'" aria-hidden="true" />
      <span>
        <i18n-t v-if="ready" keypath="orchestrator.setup.githubState.ready" tag="span" scope="global">
          <template #repo><a class="trk__repo" :href="repoUrl" @click.prevent="openRepo">{{ info.repo }}</a></template>
        </i18n-t>
        <template v-else>{{ stateText }}</template>
        <button v-if="info.state === 'signed-out'" type="button" class="trk__link" @click="ws.openVcs('github')">{{ t('orchestrator.setup.githubSignIn') }}</button>
        <button v-else-if="info.state === 'no-gh'" type="button" class="trk__link" @click="ws.openVcs('github')">{{ t('orchestrator.setup.githubSettings') }}</button>
      </span>
    </p>
    <!-- Made, but the first push from the environment failed: the repository is there, the code is not yet. -->
    <p v-if="ready && made?.problem && made.repo === info.repo" class="trk__state is-waiting" role="status"><TriangleAlert aria-hidden="true" /><span>{{ made.problem }}</span></p>

    <form v-if="showForm" class="trk__form" :aria-label="t('orchestrator.setup.repo.title')" @submit.prevent="create">
      <p class="trk__form-head">{{ t('orchestrator.setup.repo.title') }}</p>
      <div class="trk__field">
        <span id="orc-repo-owner" class="trk__field-label">{{ t('orchestrator.setup.repo.owner') }}</span>
        <UiMenu :items="ownerItems" :width="240" :max-width="320" :label="t('orchestrator.setup.repo.owner')">
          <template #default="{ toggle, open }">
            <button
              type="button"
              class="trk__chip"
              :class="{ 'is-open': open }"
              :disabled="busy || !orch.owners.list?.length"
              aria-haspopup="menu"
              :aria-expanded="open"
              aria-labelledby="orc-repo-owner"
              @click="toggle"
            >
              <span class="trk__chip-text">{{ owner ?? (orch.owners.loading ? t('orchestrator.setup.repo.loadingOwners') : '—') }}</span>
              <ChevronDown aria-hidden="true" />
            </button>
          </template>
        </UiMenu>
      </div>
      <p v-if="orch.owners.error" class="trk__error" role="alert">{{ orch.owners.error }}</p>
      <div class="trk__field">
        <label for="orc-repo-name" class="trk__field-label">{{ t('orchestrator.setup.repo.name') }}</label>
        <input
          id="orc-repo-name"
          v-model="name"
          class="trk__input"
          :class="{ 'has-error': !!nameProblem }"
          type="text"
          maxlength="100"
          spellcheck="false"
          autocomplete="off"
          :disabled="busy"
          :aria-invalid="!!nameProblem"
          :aria-describedby="nameProblem ? 'orc-repo-name-problem' : undefined"
          @input="touched = true"
        >
      </div>
      <p v-if="nameProblem" id="orc-repo-name-problem" class="trk__error" role="alert">{{ t(`orchestrator.setup.repo.nameProblem.${nameProblem}`) }}</p>
      <div class="trk__field">
        <span class="trk__field-label">{{ t('orchestrator.setup.repo.visibility') }}</span>
        <SettingsSegmented
          v-model="visibility"
          :label="t('orchestrator.setup.repo.visibility')"
          :options="[{ value: 'private', label: t('orchestrator.setup.repo.private'), disabled: busy }, { value: 'public', label: t('orchestrator.setup.repo.public'), disabled: busy }]"
        />
      </div>
      <p class="trk__hint">{{ t('orchestrator.setup.repo.hint') }}</p>
      <UiButton type="submit" size="sm" block :variant="confirming ? 'danger' : 'secondary'" :loading="busy" :disabled="!canCreate">
        {{ busy ? t('orchestrator.setup.repo.creating') : confirming ? t('orchestrator.setup.repo.confirmPublic') : t('orchestrator.setup.repo.create') }}
      </UiButton>
      <p v-if="failed" class="trk__error" role="alert">{{ failed }}</p>
    </form>

    <p v-if="on" class="trk__fixed"><Info aria-hidden="true" />{{ t('orchestrator.setup.githubFixed') }}</p>
  </div>
</template>

<style scoped>
.trk { display: grid; gap: var(--space-2); padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.trk__line { display: flex; align-items: flex-start; gap: var(--space-3); }
.trk__text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.trk__label { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.trk__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.trk :deep(.switch) { margin-top: 2px; }
.trk :deep(.switch:disabled) { opacity: 0.55; cursor: default; }
.trk__state, .trk__fixed { display: flex; gap: 6px; margin: 0; font-size: var(--text-xs); color: var(--fg-muted); }
.trk__state svg, .trk__fixed svg { width: 13px; height: 13px; flex: none; margin-top: 2px; }
.trk__state.is-waiting { color: var(--fg-muted); }
.trk__state.is-waiting svg { color: var(--ripe-waiting); }
.trk__state.is-quiet { color: var(--fg-subtle); }
.trk__fixed { color: var(--fg-subtle); }
.trk__repo { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--accent-ink); overflow-wrap: anywhere; text-decoration: none; }
.trk__repo:hover { text-decoration: underline; }
.trk__link { margin-left: 4px; padding: 0; font-size: inherit; color: var(--accent-ink); }
.trk__link:hover { text-decoration: underline; }
.trk__link:focus-visible, .trk__repo:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-radius: var(--radius-xs); }

/* Making a repository: a few labelled lines under the state, no box around them. */
.trk__form { display: grid; gap: var(--space-2); padding-left: var(--space-3); border-left: 1px solid var(--line); }
.trk__form-head { margin: 0; font-size: var(--text-xs); font-weight: 600; color: var(--fg-muted); }
.trk__field { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: var(--space-2); }
.trk__field :deep(.seg) { justify-self: start; }
.trk__field-label { font-size: var(--text-xs); color: var(--fg-subtle); }
.trk__input {
  width: 100%;
  min-width: 0;
  height: 28px;
  padding: 0 var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-sm);
}
.trk__input:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.trk__input.has-error { border-color: color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.trk__input:disabled { opacity: 0.55; }
.trk__chip {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 6px;
  max-width: 100%;
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  font-weight: 540;
  color: var(--fg-muted);
}
.trk__chip:hover:not(:disabled), .trk__chip.is-open { background: var(--bg-hover); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line-strong); }
.trk__chip:disabled { opacity: 0.55; cursor: default; }
.trk__chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.trk__chip svg { width: 12px; height: 12px; flex: none; color: var(--fg-subtle); }
.trk__chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.trk__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }
</style>
