<script setup lang="ts">
import { Gitlab, X } from 'lucide-vue-next'
import { call } from '~/composables/useBackend'
import { hostingCli, hostingState, loadGitlabHosts, refreshHosting } from '~/composables/hostingStatus'
import { GITLAB_COM, gitlabHostProblem, normalizeHost } from '~/utils/gitHosts'
import SettingsHostingRow from './SettingsHostingRow.vue'
import SettingsItem from './SettingsItem.vue'

/**
 * Settings > Version control > GitLab: the GitLab CLI, which Mango reads merge requests, issues, pipelines and
 * releases through, its sign-ins, and the self-managed GitLab servers whose projects it treats as GitLab ones,
 * all in one card. The page asks both CLIs (`refreshHosting`).
 */
const { t } = useI18n()

const draft = ref('')
const draftError = ref<string | null>(null)
const saving = ref(false)
const removing = ref<string | null>(null)
const hintId = useId()
const input = ref<HTMLInputElement | null>(null)

/** Servers glab holds a sign-in for: they would come straight back, so they can't be removed here. */
const glabHosts = computed(() => new Set(hostingCli('glab')?.accounts.map(a => a.host) ?? []))

async function add() {
  const list = hostingState.hosts ?? []
  const problem = gitlabHostProblem(draft.value, list)
  if (problem) {
    draftError.value = problem
    return
  }
  saving.value = true
  try {
    hostingState.hosts = await call('gitlab_hosts_save', { hosts: [...list, normalizeHost(draft.value)!] })
    draft.value = ''
    hostingState.hostsError = null
  } catch (err) {
    draftError.value = err instanceof Error ? err.message : String(err)
  } finally {
    saving.value = false
  }
}

async function remove(host: string) {
  if (removing.value) return
  removing.value = host
  try {
    hostingState.hosts = await call('gitlab_hosts_save', { hosts: (hostingState.hosts ?? []).filter(h => h !== host) })
    hostingState.hostsError = null
    await nextTick()
    // The button that had the keyboard is gone: land in the field.
    input.value?.focus()
  } catch (err) {
    hostingState.hostsError = t('agents.hosting.removeFailed', { host, message: err instanceof Error ? err.message : String(err) })
  } finally {
    removing.value = null
  }
}

onMounted(() => { if (!hostingState.hosts) void loadGitlabHosts() })
</script>

<template>
  <SettingsHostingRow
    tool="glab"
    name="GitLab CLI"
    title="GitLab"
    :aside="t('settings.vcs.gitlab')"
    :icon="Gitlab"
    :default-host="GITLAB_COM"
    :other-hint="t('agents.hosting.glabOther')"
    other-placeholder="gitlab.example.com"
    :cli="hostingCli('glab')"
    :loading="hostingState.loading"
    :error="hostingState.error"
    :refresh="refreshHosting"
  >
    <!-- self-managed servers -->
    <SettingsItem
      v-for="h in hostingState.hosts ?? []"
      :key="h"
      :name="h"
      :meta="[glabHosts.has(h) ? t('agents.hosting.known') : t('agents.hosting.selfManaged')]"
    >
      <template #icon><Gitlab /></template>
      <UiIconButton
        v-if="!glabHosts.has(h)"
        size="sm"
        :label="t('agents.hosting.remove', { host: h })"
        :disabled="removing === h"
        @click="remove(h)"
      ><X /></UiIconButton>
    </SettingsItem>

    <p v-if="hostingState.hostsError" class="err selectable" role="alert">{{ hostingState.hostsError }}</p>

    <form class="add" @submit.prevent="add">
      <div class="add__line">
        <input
          ref="input"
          v-model="draft"
          class="add__input"
          :class="{ 'has-error': !!draftError }"
          type="text"
          spellcheck="false"
          autocomplete="off"
          placeholder="git.example.com"
          :aria-label="t('agents.hosting.add')"
          :aria-describedby="hintId"
          :aria-invalid="!!draftError || undefined"
          @input="draftError = null"
        >
        <UiButton class="add__go" size="sm" variant="ghost" type="submit" :loading="saving">{{ t('agents.hosting.add') }}</UiButton>
      </div>
      <p v-if="draftError" :id="hintId" class="add__hint add__hint--error" role="alert">{{ draftError }}</p>
      <p v-else :id="hintId" class="add__hint">{{ t('agents.hosting.addHint') }}</p>
    </form>

    <template #note>
      <i18n-t keypath="agents.hosting.serversNote" scope="global">
        <template #something><i>{{ t('agents.hosting.something') }}</i></template>
      </i18n-t>
    </template>
  </SettingsHostingRow>
</template>

<style scoped>
.err { margin: 0; padding: var(--space-2) var(--space-4); font-size: var(--text-xs); color: var(--ripe-error-fg); text-wrap: pretty; }

.add { display: grid; gap: 6px; padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4); }
.add__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.add__input {
  flex: 0 1 280px;
  min-width: 160px;
  height: 30px;
  padding: 0 10px;
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.add__input::placeholder { color: var(--fg-faint); }
.add__input:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line); }
.add__input:focus-visible { outline: none; }
.add__input:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.add__input.has-error { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.add__go { margin-left: auto; }
.add__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); text-wrap: pretty; }
.add__hint--error { color: var(--ripe-error-fg); }
</style>
