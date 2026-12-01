<script setup lang="ts">
import type { Component } from 'vue'
import { Github, Gitlab, Layers } from 'lucide-vue-next'
import { useWorkspace, type VcsPart } from '~/stores/workspace'
import { refreshHosting } from '~/composables/hostingStatus'
import SettingsSection from './SettingsSection.vue'
import SettingsGithub from './SettingsGithub.vue'
import SettingsGitlab from './SettingsGitlab.vue'
import SettingsLore from './SettingsLore.vue'

/**
 * Settings > Version control system: everything Mango needs to reach where projects live, one part per
 * system. GitHub and GitLab each have their CLI (and GitLab its self-managed servers); Lore has its CLI
 * and its servers. Each tool signs in with its own flow, in a terminal here.
 *
 * Stays mounted while Settings is open, so an install or a sign-in running in any part survives a look at
 * another section. `ws.openVcs(part)` opens it scrolled to one part.
 */
/** `active`: this section is the one on screen. */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()

const parts = computed<Array<{ id: VcsPart; title: string; icon: Component; description: string }>>(() => [
  { id: 'github', title: 'GitHub', icon: Github, description: t('settings.vcs.github') },
  { id: 'gitlab', title: 'GitLab', icon: Gitlab, description: t('settings.vcs.gitlab') },
  { id: 'lore', title: 'Lore', icon: Layers, description: t('lore.description') },
])
const headIds = { github: useId(), gitlab: useId(), lore: useId() }
const partEls = ref<Partial<Record<VcsPart, HTMLElement>>>({})
const setPart = (id: VcsPart) => (el: unknown) => { if (el) partEls.value[id] = el as HTMLElement }

/* GitHub and GitLab share one status call for both CLIs: asked here, once, each time the section shows. */
onMounted(() => { if (props.active) void refreshHosting() })
watch(() => props.active, (on) => { if (on) void refreshHosting() })

/* Opened for one part (a link from an error, a dialog): bring it into view once the section is on screen. */
watch(() => [props.active, ws.settingsAnchor] as const, ([on, anchor]) => {
  if (!on || !anchor?.startsWith('vcs-')) return
  const part = anchor.slice(4) as VcsPart
  ws.settingsAnchor = null
  // After Settings has scrolled the new section to the top.
  requestAnimationFrame(() => partEls.value[part]?.scrollIntoView({ block: 'start' }))
}, { immediate: true, flush: 'post' })
</script>

<template>
  <SettingsSection :title="t('settings.nav.vcs')" :description="t('settings.vcs.description')">
    <div class="parts">
      <section
        v-for="p in parts"
        :key="p.id"
        :ref="setPart(p.id)"
        class="part"
        :aria-labelledby="headIds[p.id]"
      >
        <header class="part__head">
          <h3 :id="headIds[p.id]" class="part__title">
            <component :is="p.icon" class="part__mark" aria-hidden="true" />{{ p.title }}
          </h3>
          <p class="part__desc">{{ p.description }}</p>
        </header>
        <SettingsGithub v-if="p.id === 'github'" />
        <SettingsGitlab v-else-if="p.id === 'gitlab'" />
        <SettingsLore v-else :active="active" />
      </section>
    </div>
  </SettingsSection>
</template>

<style scoped>
.parts { display: flex; flex-direction: column; gap: var(--space-12); }
.part { scroll-margin-top: var(--space-6); }
.part__head { margin-bottom: var(--space-3); }
.part__title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 620;
  letter-spacing: -0.01em;
  line-height: var(--leading-tight);
  color: var(--fg);
}
.part__mark { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-muted); }
.part__desc {
  margin: var(--space-1) 0 0;
  max-width: 62ch;
  font-size: var(--text-sm);
  color: var(--fg-subtle);
  text-wrap: pretty;
}
</style>
