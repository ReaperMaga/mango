<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import { AGENTS } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { baseName } from '~/utils/paths'
import { shortAgo, useNow } from '~/utils/time'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsSelect from './SettingsSelect.vue'

/** Settings > Archive: every archived chat, newest first, to bring back or delete. */
const { t } = useI18n()
const threads = useThreads()
const ws = useWorkspace()
const now = useNow()

/** '' is every project. */
const project = ref('')

const archived = computed(() =>
  threads.threads.filter(x => x.archived && !x.parentId).sort((a, b) => b.updatedAt - a.updatedAt))
/** Projects that have archived chats, by name. */
const projects = computed(() => {
  const paths = [...new Set(archived.value.map(x => x.projectPath))]
  return paths.map(path => ({ path, name: projectName(path) })).sort((a, b) => a.name.localeCompare(b.name))
})
const filterOptions = computed(() => [{ value: '', label: t('settings.archive.allProjects') }, ...projects.value.map(p => ({ value: p.path, label: p.name }))])
const shown = computed(() => archived.value.filter(x => !project.value || x.projectPath === project.value))
// A filter whose last chat was restored or deleted falls back to every project.
watch(projects, (list) => { if (project.value && !list.some(p => p.path === project.value)) project.value = '' })

function projectName(path: string) {
  return ws.openProjects.find(p => p.path === path)?.name ?? ws.recent.find(p => p.path === path)?.name ?? baseName(path)
}

function askDelete(id: string, title: string) {
  ws.confirmThen(
    'delete',
    { title: t('settings.archive.deleteTitle'), body: t('settings.archive.deleteBody', { title }), label: t('settings.archive.delete'), danger: true, subject: id },
    () => threads.remove(id),
  )
}
</script>

<template>
  <SettingsSection :title="t('settings.nav.archive')" :description="t('settings.archive.description')">
    <template v-if="projects.length > 1" #actions>
      <SettingsSelect v-model="project" :options="filterOptions" :label="t('settings.archive.showFrom')" />
    </template>

    <SettingsGroup>
      <template v-if="shown.length">
        <SettingsItem
          v-for="chat in shown"
          :key="chat.id"
          :name="chatTitle(chat.title)"
          :meta="[projectName(chat.projectPath), AGENTS[chat.agent].name, shortAgo(chat.updatedAt, now)]"
        >
          <UiButton size="sm" variant="ghost" @click="threads.unarchive(chat.id)">{{ t('settings.archive.restore') }}</UiButton>
          <UiIconButton size="sm" :label="t('settings.archive.delete')" @click="askDelete(chat.id, chatTitle(chat.title))"><Trash2 /></UiIconButton>
        </SettingsItem>
      </template>
      <div v-else class="empty">
        <p class="empty__title">{{ t('settings.archive.emptyTitle') }}</p>
        <p class="empty__hint">{{ t('settings.archive.emptyHint') }}</p>
      </div>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.empty { padding: var(--space-6) var(--space-4); text-align: center; }
.empty__title { margin: 0; font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.empty__hint { margin: 2px 0 0; font-size: var(--text-xs); color: var(--fg-subtle); }
</style>
