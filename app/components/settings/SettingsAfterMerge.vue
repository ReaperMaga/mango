<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import type { DeleteMergedBranch, RemoveMergedWorktree } from '~/utils/afterMerge'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSelect from './SettingsSelect.vue'
import SettingsSwitch from './SettingsSwitch.vue'

/**
 * Settings > Version control > After merging: what Mango does to the local checkout after a pull
 * request or merge request merges. The branch cleanup follows the repository's own setting by default.
 * A chat's worktree whose work is merged is its own row: removing it does not depend on switching branches.
 */
const { t } = useI18n()
const ws = useWorkspace()

const deleteModes = computed<Array<{ value: DeleteMergedBranch; label: string }>>(() => [
  { value: 'follow', label: t('settings.vcs.afterMerge.delete.follow') },
  { value: 'always', label: t('settings.vcs.afterMerge.delete.always') },
  { value: 'never', label: t('settings.vcs.afterMerge.delete.never') },
])
const worktreeModes = computed<Array<{ value: RemoveMergedWorktree; label: string }>>(() => [
  { value: 'ask', label: t('settings.vcs.afterMerge.removeWorktreeModes.ask') },
  { value: 'always', label: t('settings.vcs.afterMerge.removeWorktreeModes.always') },
  { value: 'never', label: t('settings.vcs.afterMerge.removeWorktreeModes.never') },
])
</script>

<template>
  <SettingsGroup :title="t('settings.vcs.afterMerge.title')">
    <SettingsRow :label="t('settings.vcs.afterMerge.updateBase')" :hint="t('settings.vcs.afterMerge.updateBaseHint')">
      <template #default="{ labelId }">
        <SettingsSwitch
          :model-value="ws.updateBaseAfterMerge"
          :labelledby="labelId"
          @update:model-value="v => { ws.updateBaseAfterMerge = v; ws.persist() }"
        />
      </template>
    </SettingsRow>
    <SettingsRow
      sub
      :disabled="!ws.updateBaseAfterMerge"
      :inert="!ws.updateBaseAfterMerge || undefined"
      :label="t('settings.vcs.afterMerge.deleteBranch')"
      :hint="t('settings.vcs.afterMerge.deleteBranchHint')"
    >
      <template #default="{ labelId }">
        <SettingsSelect
          :model-value="ws.deleteMergedBranch"
          :options="deleteModes"
          :labelledby="labelId"
          :label="t('settings.vcs.afterMerge.deleteBranch')"
          @update:model-value="v => { ws.deleteMergedBranch = v; ws.persist() }"
        />
      </template>
    </SettingsRow>
    <SettingsRow :label="t('settings.vcs.afterMerge.removeWorktree')" :hint="t('settings.vcs.afterMerge.removeWorktreeHint')">
      <template #default="{ labelId }">
        <SettingsSelect
          :model-value="ws.removeMergedWorktree"
          :options="worktreeModes"
          :labelledby="labelId"
          :label="t('settings.vcs.afterMerge.removeWorktree')"
          @update:model-value="v => { ws.removeMergedWorktree = v; ws.persist() }"
        />
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>
