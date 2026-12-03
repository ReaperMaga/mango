<script setup lang="ts">
import { Github } from 'lucide-vue-next'
import { GITHUB_COM } from '~/utils/gitHosts'
import { hostingCli, hostingState, refreshHosting } from '~/composables/hostingStatus'
import SettingsHostingRow from './SettingsHostingRow.vue'

/**
 * Settings > Version control > GitHub: the GitHub CLI, which Mango reads pull requests, issues, checks and
 * releases through, and the hosts it is signed in to. The page asks both CLIs (`refreshHosting`).
 */
const { t } = useI18n()
</script>

<template>
  <SettingsHostingRow
    tool="gh"
    name="GitHub CLI"
    title="GitHub"
    :aside="t('settings.vcs.github')"
    :icon="Github"
    :default-host="GITHUB_COM"
    :other-hint="t('agents.hosting.ghOther')"
    other-placeholder="github.example.com"
    :cli="hostingCli('gh')"
    :loading="hostingState.loading"
    :error="hostingState.error"
    :refresh="refreshHosting"
  />
</template>
