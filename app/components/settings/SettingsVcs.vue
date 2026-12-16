<script setup lang="ts">
import type { Ref } from 'vue'
import { useWorkspace, type VcsPart } from '~/stores/workspace'
import { refreshHosting } from '~/composables/hostingStatus'
import SettingsSection from './SettingsSection.vue'
import SettingsGithub from './SettingsGithub.vue'
import SettingsGitlab from './SettingsGitlab.vue'
import SettingsLore from './SettingsLore.vue'
import SettingsAfterMerge from './SettingsAfterMerge.vue'

/**
 * Settings > Version control: everything Mango needs to reach where projects live, one group per system.
 * GitHub and GitLab each have their CLI and its sign-ins (and GitLab its self-managed servers); Lore has its
 * CLI and its servers. Each tool signs in with its own flow, in a terminal here.
 *
 * Stays mounted while Settings is open, so an install or a sign-in running in any group survives a look at
 * another section. `ws.openVcs(part)` opens it scrolled to one group.
 */
/** `active`: this section is the one on screen. */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()

type Part = { $el?: HTMLElement } | null
const github = ref<Part>(null)
const gitlab = ref<Part>(null)
const loreEl = ref<Part>(null)
const parts: Record<VcsPart, Ref<Part>> = { github, gitlab, lore: loreEl }

/* GitHub and GitLab share one status call for both CLIs: asked here, once, each time the section shows. */
onMounted(() => { if (props.active) void refreshHosting() })
watch(() => props.active, (on) => { if (on) void refreshHosting() })

/* Opened for one part (a link from an error, a dialog): bring it into view once the section is on screen. */
watch(() => [props.active, ws.settingsAnchor] as const, ([on, anchor]) => {
  if (!on || !anchor?.startsWith('vcs-')) return
  const part = anchor.slice(4) as VcsPart
  ws.settingsAnchor = null
  // After Settings has scrolled the new section to the top.
  requestAnimationFrame(() => parts[part]?.value?.$el?.scrollIntoView({ block: 'start' }))
}, { immediate: true, flush: 'post' })
</script>

<template>
  <SettingsSection :title="t('settings.nav.vcs')" :description="t('settings.vcs.description')">
    <SettingsGithub ref="github" class="part" />
    <SettingsGitlab ref="gitlab" class="part" />
    <SettingsLore ref="loreEl" class="part" :active="active" />
    <SettingsAfterMerge class="part" />
  </SettingsSection>
</template>

<style scoped>
.part { scroll-margin-top: var(--space-6); }
</style>
