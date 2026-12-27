<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'

/** A server without a repository: how the first one is made. */
defineProps<{ url: string }>()
const { t } = useI18n()
</script>

<template>
  <SettingsGroup :title="t('dashboard.repos.first.title')" :note="t('dashboard.repos.first.mango')">
    <LoreCommand :title="t('dashboard.lore.signIn')" :hint="t('dashboard.lore.signInHint')" :command="`lore login ${url}`" />
    <LoreCommand :title="t('dashboard.repos.first.create')" :hint="t('dashboard.repos.first.createHint')" :command="`lore repository create ${url}/my-project`" />
    <LoreCommand :title="t('dashboard.repos.first.push')" :hint="t('dashboard.repos.first.pushHint')" command="lore stage --scan . && lore commit &quot;First version&quot; && lore push" />
  </SettingsGroup>
</template>
