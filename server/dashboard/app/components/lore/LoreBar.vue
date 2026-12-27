<script setup lang="ts">
import { useLoreRepo } from '@/composables/useLoreRepo'
import { crumbs } from '@/utils/loreAt'

/** Which branch, and where in the folders; at the end what can be done there. `path` off: the view is about the whole branch. */
const props = defineProps<{ path?: boolean }>()
const { t } = useI18n()
const { repo, at, branch, to } = useLoreRepo()

const branches = computed(() => repo.value.branches.map(b => ({ value: b.name, label: b.name, aside: b.isDefault ? t('dashboard.repos.default') : undefined })))
/** The same place on the other branch, at its newest. The keyboard stays on the choice. */
async function pick(name: string) {
  await navigateTo(to({ view: at.value.view, path: at.value.path, branch: repo.value.branches.find(b => b.name === name)?.isDefault ? null : name }))
  document.querySelector<HTMLElement>('.lbar__b button')?.focus({ preventScroll: true })
}
const parts = computed(() => (props.path ? crumbs(at.value.path) : []))
/** In a file's history the file itself leads to the file, its folders to their history. */
const toPart = (path: string) => to({ view: at.value.view === 'history' ? 'history' : 'files', path, rev: at.value.rev })
</script>

<template>
  <div class="lbar">
    <UiSelect class="lbar__b" :model-value="branch?.name" :options="branches" :label="t('dashboard.repos.branch')" mono row :search="branches.length > 8" @update:model-value="pick" />
    <nav v-if="parts.length" class="lbar__p" :aria-label="t('dashboard.repos.path')">
      <ol>
        <li><NuxtLink :to="toPart('')" class="lk">{{ repo.name }}</NuxtLink></li>
        <li v-for="(p, i) in parts" :key="p.path">
          <NuxtLink v-if="i < parts.length - 1" :to="toPart(p.path)" class="lk">{{ p.name }}</NuxtLink>
          <span v-else class="selectable" aria-current="page">{{ p.name }}</span>
        </li>
      </ol>
    </nav>
    <span v-if="$slots.default" class="lbar__e"><slot /></span>
  </div>
</template>

<style scoped>
.lbar { display: flex; align-items: center; gap: 8px 16px; min-height: var(--h-ctl); margin-bottom: 8px; padding: 0 24px; }
.lbar > .lbar__b { flex: none; width: 184px; }
.lbar__p { flex: 1; min-width: 0; font-family: var(--font-mono); font-size: var(--text-code); color: var(--fg-muted); }
.lbar__p ol { display: flex; flex-wrap: wrap; margin: 0; padding: 0; list-style: none; }
.lbar__p li { min-width: 0; overflow-wrap: anywhere; }
.lbar__p li:not(:last-child)::after { content: '/'; margin: 0 6px; color: var(--fg-subtle); }
.lbar__p [aria-current] { color: var(--fg); }
.lbar__e { display: flex; flex: none; align-items: center; gap: 4px; margin: 0 -8px 0 auto; }
.lbar__e:empty { display: none; }
@media (max-width: 720px) {
  .lbar { flex-wrap: wrap; padding: 0 16px; }
  .lbar > .lbar__b { flex: 1 1 0; }
  .lbar__p { order: 1; flex: 1 1 100%; }
}
</style>
