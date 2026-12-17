<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { vcsTerms } from '~/utils/vcs'
import { closeRemoveWorktree, confirmRemoveWorktree, removal } from '~/composables/useWorktrees'

/**
 * "Remove worktree": the one question every place asks before a worktree (Unity VCS: a chat workspace)
 * and its folder go (the Worktrees popup, the Changes view's strip, a chat's menu). The branch
 * stays; when git says the folder holds uncommitted work, it asks once more, saying so.
 */

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const terms = computed(() => vcsTerms(ws.openProjects.find(p => p.path === removal.project)?.vcs))
/** The chats that work there: they go back to the project folder. */
const users = computed(() => threads.threads.filter(x => x.worktree === removal.folder && !x.parentId).length)
</script>

<template>
  <UiDialog :open="!!removal.folder" :title="t('worktrees.remove.title', { term: terms.worktree })" :width="440" :dismissible="!removal.busy" @close="closeRemoveWorktree">
    <template v-if="removal.folder">
      <p class="wrd">
        <i18n-t keypath="worktrees.remove.ask" scope="global">
          <template #term>{{ terms.worktree }}</template>
          <template #folder><code class="wrd__code selectable">{{ removal.folder }}</code></template>
        </i18n-t>
        {{ ' ' }}
        <i18n-t v-if="removal.branch" keypath="worktrees.remove.keepsBranch" scope="global">
          <template #branch><code class="wrd__code">{{ removal.branch }}</code></template>
          <template #units>{{ terms.units }}</template>
        </i18n-t>
        <template v-else>{{ t('worktrees.remove.keeps', { units: terms.units }) }}</template>
        <template v-if="users">{{ ' ' }}{{ t('worktrees.remove.chats', users) }}</template>
      </p>
      <p v-if="removal.error" class="wrd wrd--error selectable" role="alert">
        {{ removal.error }}<template v-if="removal.cleanup">{{ ' ' }}{{ t('worktrees.remove.cleanupWarning') }}</template><template v-else-if="removal.force">{{ ' ' }}{{ t('worktrees.remove.loses') }}</template>
      </p>
    </template>
    <template #footer>
      <UiButton variant="ghost" data-autofocus :disabled="removal.busy" @click="closeRemoveWorktree">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="danger" :loading="removal.busy" @click="confirmRemoveWorktree">
        {{ removal.cleanup ? t('worktrees.remove.forceDelete') : removal.force ? t('worktrees.remove.anyway') : t('worktrees.remove.title', { term: terms.worktree }) }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.wrd { margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg-muted); }
.wrd + .wrd { margin-top: var(--space-3); }
.wrd--error { color: var(--ripe-error-fg); }
.wrd__code { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg); word-break: break-all; }
</style>
