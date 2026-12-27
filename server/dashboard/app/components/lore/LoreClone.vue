<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import { useSession } from '@/stores/session'

/** How to get this repository onto a computer. */
defineProps<{ name: string }>()
const { t } = useI18n()
const session = useSession()
const url = computed(() => session.info?.lore.url ?? '')
onMounted(() => { void session.loadInfo().catch(() => {}) })
</script>

<template>
  <SettingsGroup v-if="url" class="lclone" :note="t('dashboard.repos.clone.mango')">
    <LoreCommand :title="t('dashboard.repos.clone.get')" :command="`lore clone ${url}/${name}`" />
    <LoreCommand :title="t('dashboard.lore.signIn')" :hint="t('dashboard.repos.clone.signInHint')" :command="`lore login ${url}`" />
  </SettingsGroup>
</template>

<style scoped>
.lclone { margin: -8px 0 24px; }
</style>
