<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import GitDiff from '~/components/git/GitDiff.vue'
import type { LoreChange, LoreDiff } from '@/api/types'
import { useLoreRead, useLoreRepo } from '@/composables/useLoreRepo'
import { folderOf, nameOf } from '@/utils/loreAt'

/** One thing a revision changed. A file opens in place and shows how; its diff is asked for only then. */
const props = defineProps<{ change: LoreChange; rev: string; /** What it is compared with. */ parent: string | null }>()
const { t } = useI18n()
const { to } = useLoreRepo()
const id = useId()
const open = ref(false)
const { data, error, loading, load } = useLoreRead<LoreDiff>(() => (open.value ? { what: `revisions/${props.rev}/diff`, values: { path: props.change.path }, place: props.change.path } : null))

const dir = computed(() => folderOf(props.change.path))
const file = computed(() => props.change.kind !== 'dir')
/** What was deleted is only in the revision before; what was moved has its earlier history there, at its old path. */
const before = computed(() => {
  const path = props.change.action === 'delete' ? props.change.path : props.change.action === 'move' ? props.change.from : null
  return path && props.parent ? { path, rev: props.parent } : null
})
const where = computed(() => (props.change.action === 'delete' ? before.value : { path: props.change.path, rev: props.rev }))
const note = computed(() => {
  const d = data.value
  if (!d) return null
  if (d.binary) return t('dashboard.repos.diff.binary')
  if (d.large) return t('dashboard.repos.diff.large')
  if (d.text) return null
  return props.change.action === 'move' ? t('dashboard.repos.diff.moved') : t('dashboard.repos.diff.same')
})
</script>

<template>
  <li class="lcf">
    <component :is="file ? 'button' : 'div'" :type="file ? 'button' : undefined" class="lcf__r" :aria-expanded="file ? open : undefined" :aria-controls="file ? id : undefined" @click="file && (open = !open)">
      <ChevronRight v-if="file" class="lcf__i" :class="{ 'is-open': open }" aria-hidden="true" />
      <UiFolderIcon v-else class="lcf__i" />
      <span class="lcf__p m-mono"><span v-if="dir" class="m-quiet">{{ dir }}/</span>{{ nameOf(change.path) }}<span v-if="change.from" class="lcf__f">{{ t('dashboard.repos.diff.from', { path: change.from }) }}</span></span>
      <span class="lcf__a" :class="`is-${change.action}`">{{ t(`dashboard.repos.diff.${change.action}`) }}</span>
    </component>
    <div v-if="file" :id="id">
      <div v-if="open" class="lcf__b">
        <div class="lcf__h">
          <span v-if="data && !data.binary && (data.added || data.removed)" class="tabular"><span class="lcf__add">+{{ data.added }}</span> <span class="lcf__del">−{{ data.removed }}</span></span>
          <NuxtLink v-if="before" :to="to({ view: 'file', ...before })" class="btn btn--ghost btn--sm">{{ t('dashboard.repos.diff.before') }}</NuxtLink>
          <NuxtLink v-if="where && change.action !== 'delete'" :to="to({ view: 'file', ...where })" class="btn btn--ghost btn--sm">{{ t('dashboard.repos.diff.file') }}</NuxtLink>
          <NuxtLink v-if="where" :to="to({ view: 'history', ...where })" class="btn btn--ghost btn--sm">{{ t('dashboard.repos.views.history') }}</NuxtLink>
        </div>
        <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
        <p v-else-if="note" class="lcf__n">{{ note }}</p>
        <GitDiff v-else :text="data.text" />
      </div>
    </div>
  </li>
</template>

<style scoped>
.lcf { position: relative; }
.lcf::before { content: ''; position: absolute; top: 0; left: 24px; right: 24px; height: 1px; background: var(--line-soft); }
.lcf__r { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: start; width: 100%; min-height: 36px; padding: 8px 24px; text-align: left; }
button.lcf__r:hover::after { content: ''; position: absolute; inset: 1px 12px 0; border-radius: var(--radius-sm); background: var(--bg-hover); }
.lcf__r:focus-visible { outline-offset: -2px; border-radius: var(--radius-sm); }
.lcf__r > * { position: relative; z-index: 1; }
.lcf__i { width: 16px; height: 16px; margin-top: 2px; stroke-width: 1.75; color: var(--fg-subtle); }
.lcf__i.is-open { transform: rotate(90deg); }
.lcf__p { overflow-wrap: anywhere; }
.lcf__f { display: block; color: var(--fg-subtle); font-size: var(--text-xs); }
.lcf__a { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-sm); }
.lcf__a.is-add, .lcf__add { color: var(--diff-add-fg); }
.lcf__a.is-delete, .lcf__del { color: var(--diff-del-fg); }
.lcf__b { padding: 0 0 8px; }
.lcf__h { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px; min-height: var(--h-ctl); padding: 0 16px 4px 48px; font-size: var(--text-xs); }
.lcf__h > .tabular { margin-right: auto; }
.lcf__n { margin: 0; padding: 0 24px 8px 48px; color: var(--fg-muted); }
@media (max-width: 720px) {
  .lcf::before { left: 16px; right: 16px; }
  .lcf__r { padding: 8px 16px; }
  .lcf__h { padding: 0 8px 4px 40px; }
  .lcf__n { padding: 0 16px 8px 40px; }
}
</style>
