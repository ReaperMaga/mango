<script setup lang="ts">
import { Settings } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'

/**
 * Under an error from the GitHub or GitLab CLI that points at Settings > Version control system (not
 * installed, not signed in, a GitLab server Mango does not know yet): the way there, one click away,
 * scrolled to the part the error names. The older wording ("Settings > Git") still counts.
 */
const { t } = useI18n()
const props = defineProps<{ error: string | null | undefined }>()
const match = computed(() => props.error?.match(/Settings > (?:Version control system(?: > (GitHub|GitLab)\b)?|Git\b)/) ?? null)
function go() {
  const forge = match.value?.[1]
  useWorkspace().openVcs(forge === 'GitHub' ? 'github' : forge === 'GitLab' ? 'gitlab' : undefined)
}
</script>

<template>
  <UiButton v-if="match" size="sm" variant="ghost" class="hosting" @click="go">
    <Settings aria-hidden="true" />{{ t('links.hostingSettings') }}
  </UiButton>
</template>

<style scoped>
.hosting { align-self: flex-start; justify-self: start; }
</style>
