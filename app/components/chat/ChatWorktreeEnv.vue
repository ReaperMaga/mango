<script setup lang="ts">
import type { Thread } from '~/types/chat'

/**
 * What Mango copied into a chat's new worktree: the env files git does not track (`.env`, `apps/web/.env`),
 * every name listed (they wrap, never cut), and those it could not copy. Names only: their contents never
 * reach the webview.
 */
defineProps<{ copy: NonNullable<Thread['worktreeEnv']>; project: string }>()
const { t } = useI18n()
</script>

<template>
  <div class="wtenv" role="note">
    <i18n-t v-if="copy.copied.length" keypath="chat.pane.envCopied" tag="p" scope="global" :plural="copy.copied.length">
      <template #files><template v-for="(name, i) in copy.copied" :key="name"><code>{{ name }}</code><template v-if="i < copy.copied.length - 1">, </template></template></template>
      <template #project>{{ project }}</template>
    </i18n-t>
    <i18n-t v-if="copy.notCopied?.length" keypath="chat.pane.envNotCopied" tag="p" class="wtenv__miss" scope="global" :plural="copy.notCopied.length">
      <template #files><template v-for="(name, i) in copy.notCopied" :key="name"><code>{{ name }}</code><template v-if="i < copy.notCopied.length - 1">, </template></template></template>
    </i18n-t>
    <p v-if="copy.unread" class="wtenv__miss">{{ t('chat.pane.envUnread', { project }) }}</p>
  </div>
</template>

<style scoped>
.wtenv { display: grid; gap: 2px; color: var(--fg-subtle); font-size: var(--text-sm); line-height: var(--leading-normal); }
.wtenv p { margin: 0; max-width: 70ch; text-wrap: pretty; overflow-wrap: anywhere; }
.wtenv code { font-size: var(--text-xs); color: var(--fg-muted); }
.wtenv__miss { color: var(--ripe-waiting-fg); }
</style>
