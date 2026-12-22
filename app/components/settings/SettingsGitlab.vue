<script setup lang="ts">
import { Gitlab, X } from 'lucide-vue-next'
import { call } from '~/composables/useBackend'
import { hostingCli, hostingState, loadGitlabHosts, refreshHosting } from '~/composables/hostingStatus'
import { GITLAB_COM, gitlabHostProblem, normalizeHost } from '~/utils/gitHosts'
import SettingsHostingRow from './SettingsHostingRow.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'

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
const input = ref<{ focus: () => void } | null>(null)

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
        :label="t('agents.hosting.remove', { host: h })"
        :disabled="removing === h"
        @click="remove(h)"
      ><X /></UiIconButton>
    </SettingsItem>

    <SettingsRow v-if="hostingState.hostsError" :label="hostingState.hostsError"><template #label><span class="bad selectable" role="alert">{{ hostingState.hostsError }}</span></template></SettingsRow>

    <form @submit.prevent="add">
      <SettingsRow :label="t('agents.hosting.own')">
        <template #hint>
          <span v-if="draftError" :id="hintId" class="bad" role="alert">{{ draftError }}</span>
          <span v-else :id="hintId">{{ t('agents.hosting.addHint') }}</span>
        </template>
        <template #default="{ labelId }">
          <UiInput ref="input" v-model="draft" mono placeholder="git.example.com" :invalid="!!draftError" :aria-labelledby="labelId" :aria-describedby="hintId" @update:model-value="draftError = null" />
          <UiButton type="submit" :loading="saving">{{ t('agents.hosting.addShort') }}</UiButton>
        </template>
      </SettingsRow>
    </form>

    <template #note>
      <i18n-t keypath="agents.hosting.serversNote" scope="global">
        <template #something><i>{{ t('agents.hosting.something') }}</i></template>
      </i18n-t>
    </template>
  </SettingsHostingRow>
</template>

<style scoped>
.bad { color: var(--ripe-error-fg); }
</style>
