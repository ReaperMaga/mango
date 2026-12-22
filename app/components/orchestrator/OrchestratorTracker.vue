<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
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
const ownerItems = computed(() => (orch.owners.list ?? []).map((value, i) => ({
  value, label: value, hint: i === 0 ? t('orchestrator.setup.repo.you') : undefined,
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
  <SettingsRow v-if="run.status !== 'draft'" :label="t('orchestrator.setup.github')" :hint="run.tracker ? (run.tracker.repo ? t('orchestrator.setup.githubFixedOn', { repo: run.tracker.repo }) : t('orchestrator.setup.githubFixedOnPlain')) : t('orchestrator.setup.githubFixedOff')" />
  <template v-else>
    <SettingsRow :label="t('orchestrator.setup.github')">
      <template #hint>
        <span :title="t('orchestrator.setup.githubHint')">{{ t('teamUI.set.githubHint') }}</span>
        <span v-if="on || !ready" class="trk__state" :class="{ 'is-wait': on && !ready && !creatable && info.state !== 'checking' }" role="status">
          <i18n-t v-if="ready" keypath="orchestrator.setup.githubState.ready" tag="span" scope="global"><template #repo><a :href="repoUrl" @click.prevent="openRepo">{{ info.repo }}</a></template></i18n-t>
          <template v-else>{{ stateText }}</template>
          <button v-if="info.state === 'signed-out' || info.state === 'no-gh'" type="button" @click="ws.openVcs('github')">{{ t(info.state === 'no-gh' ? 'orchestrator.setup.githubSettings' : 'orchestrator.setup.githubSignIn') }}</button>
        </span>
        <!-- Made, but the first push from the environment failed: the repository is there, the code is not yet. -->
        <span v-if="ready && made?.problem && made.repo === info.repo" class="trk__state is-wait" role="status">{{ made.problem }}</span>
        <span v-if="on" class="trk__state">{{ t('orchestrator.setup.githubFixed') }}</span>
      </template>
      <template #default="{ labelId }"><UiSwitch :model-value="on" :labelledby="labelId" :disabled="!canToggle" @update:model-value="(v: boolean) => orch.setTracker(run.id, v)" /></template>
    </SettingsRow>
    <form v-if="showForm" class="trk__form" :aria-label="t('orchestrator.setup.repo.title')" @submit.prevent="create">
      <span class="m-name">{{ t('orchestrator.setup.repo.title') }}</span>
      <div class="trk__two">
        <UiField :label="t('orchestrator.setup.repo.owner')" :error="orch.owners.error">
          <UiSelect v-model="owner" :label="t('orchestrator.setup.repo.owner')" :options="ownerItems" :disabled="busy" :placeholder="orch.owners.loading ? t('orchestrator.setup.repo.loadingOwners') : '—'" />
        </UiField>
        <UiField :label="t('orchestrator.setup.repo.name')" for="orc-repo-name" :error="nameProblem ? t(`orchestrator.setup.repo.nameProblem.${nameProblem}`) : undefined">
          <UiInput id="orc-repo-name" v-model="name" maxlength="100" spellcheck="false" autocomplete="off" :disabled="busy" :invalid="!!nameProblem" @update:model-value="touched = true" />
        </UiField>
      </div>
      <UiField :label="t('orchestrator.setup.repo.visibility')" :hint="t('orchestrator.setup.repo.hint')">
        <UiSegmented v-model="visibility" :label="t('orchestrator.setup.repo.visibility')" :options="[{ value: 'private', label: t('orchestrator.setup.repo.private'), disabled: busy }, { value: 'public', label: t('orchestrator.setup.repo.public'), disabled: busy }]" />
      </UiField>
      <p v-if="failed" class="is-fail" role="alert">{{ failed }}</p>
      <div><UiButton type="submit" :variant="confirming ? 'danger' : 'secondary'" :loading="busy" :disabled="!canCreate">{{ busy ? t('orchestrator.setup.repo.creating') : confirming ? t('orchestrator.setup.repo.confirmPublic') : t('orchestrator.setup.repo.create') }}</UiButton></div>
    </form>
  </template>
</template>

<style scoped>
.trk__state { display: block; }
.trk__state :is(a, button) { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.trk__form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 4px 24px 20px; }
.trk__form p { margin: 0; }
.trk__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
</style>
