<script setup lang="ts">
import { FileSymlink, History } from 'lucide-vue-next'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import { fileIcon } from '~/utils/fileIcons'
import type { LoreEntry, LoreFile, LoreFolder, LoreHistory } from '@/api/types'
import { changeAt, useLoreRead, useLoreRepo, useShown } from '@/composables/useLoreRepo'
import { nameOf, within } from '@/utils/loreAt'
import { readmeOf } from '@/utils/loreText'
import { sizeText } from '@/utils/words'

/** One folder: what is in it with what changed each last, and its README below. */
const { t } = useI18n()
const { at, branch, rev, other, to } = useLoreRepo()
const placeOf = () => `${at.value.branch} ${at.value.rev} ${at.value.path}`

const { data, error, code, loading, stale, load } = useLoreRead<LoreFolder>(() => ({ what: 'tree', values: { rev: rev.value, path: at.value.path }, place: placeOf() }))

/* The change above the list. The branch's newest is known; what changed a folder last is its history's first. */
const top = computed(() => !at.value.path && !other.value)
const { data: history, stale: before } = useLoreRead<LoreHistory>(() => (top.value ? null : { what: 'history', values: { rev: rev.value, path: at.value.path }, place: placeOf() }))
const last = computed(() => (top.value ? branch.value?.latest : before.value ? null : history.value?.revisions[0]) ?? null)

const readme = computed(() => (data.value && !stale.value ? readmeOf(data.value.entries) : null))
const readmePath = computed(() => (readme.value ? within(data.value!.path, readme.value.name) : null))
const { data: readmeFile } = useLoreRead<LoreFile>(() => (readmePath.value ? { what: 'file', values: { rev: data.value!.rev, path: readmePath.value }, place: `${placeOf()} ${readmePath.value}` } : null))

const { shown, rest, more } = useShown<LoreEntry>(() => data.value?.entries ?? [], 500, () => data.value?.path)
/** A link is another repository's folder. Places keep the revision looked at only when it is not simply the newest. */
const open = (e: LoreEntry) => to({ view: e.kind === 'file' ? 'file' : 'files', path: within(data.value!.path, e.name), rev: at.value.rev })
const COLS = '--cols: minmax(0, 6fr) minmax(0, 5fr) 112px 88px 72px'
</script>

<template>
  <h2 class="sr-only" tabindex="-1" data-page-title>{{ at.path ? t('dashboard.repos.files.in', { name: nameOf(at.path) }) : t('dashboard.repos.views.files') }}</h2>
  <LoreBar path>
    <NuxtLink v-if="at.path" :to="to({ view: 'history', path: at.path, rev: at.rev })" class="btn btn--ghost btn--sm"><History aria-hidden="true" />{{ t('dashboard.repos.views.history') }}</NuxtLink>
  </LoreBar>
  <LoreOther />
  <LoreTrouble v-if="!data" :error="error" :code="code" :busy="loading" @retry="load" />
  <div v-else :inert="stale" :aria-busy="stale">
    <LoreLast :revision="last" />
    <div v-if="data.entries.length" role="table" :aria-label="t('dashboard.repos.views.files')" :style="COLS">
      <div class="lrow lrow--h" role="row">
        <span class="lrow__a" role="columnheader">{{ t('dashboard.repos.cols.name') }}</span>
        <span class="lrow__b" role="columnheader">{{ t('dashboard.repos.cols.change') }}</span>
        <span class="lrow__c" role="columnheader">{{ t('dashboard.repos.cols.who') }}</span>
        <span class="lrow__d" role="columnheader">{{ t('dashboard.repos.cols.when') }}</span>
        <span class="lrow__z" role="columnheader">{{ t('dashboard.repos.cols.size') }}</span>
      </div>
      <div v-for="e in shown" :key="e.name" class="lrow" role="row">
        <span class="lrow__a" role="cell">
          <NuxtLink :to="open(e)" class="lk" :title="e.name">
            <UiFolderIcon v-if="e.kind === 'dir'" class="lf__i" />
            <FileSymlink v-else-if="e.kind === 'link'" class="lf__i" role="img" :aria-label="t('dashboard.repos.files.link')" />
            <component :is="fileIcon(e.name).icon" v-else class="lf__i" :style="{ color: fileIcon(e.name).tint }" aria-hidden="true" />{{ e.name }}<span v-if="e.kind === 'dir'" class="sr-only">, {{ t('dashboard.repos.files.folder') }}</span></NuxtLink>
        </span>
        <span class="lrow__b" role="cell"><LoreMessage v-if="e.last" :revision="e.last" :to="to(changeAt(e.last))" /></span>
        <span class="lrow__c" role="cell"><LoreWho v-if="e.last" :person="e.last.by" /></span>
        <span class="lrow__d" role="cell"><LoreWhen v-if="e.last" :at="e.last.at" /></span>
        <span class="lrow__z" role="cell">{{ sizeText(e.size) }}</span>
      </div>
    </div>
    <p v-else class="lnote">{{ t('dashboard.repos.files.none') }}</p>
    <UiButton v-if="rest" class="lf__more" @click="more">{{ t('dashboard.repos.showMore', { n: Math.min(rest, 500) }) }}</UiButton>
    <p v-if="data.more && !rest" class="lnote">{{ t('dashboard.repos.files.cut') }}</p>

    <SettingsGroup v-if="readmeFile?.text" class="lf__readme">
      <template #title><NuxtLink :to="to({ view: 'file', path: readmePath!, rev: at.rev })" class="lk">{{ readme?.name }}</NuxtLink></template>
      <LoreMarkdown :text="readmeFile.text" :path="readmeFile.path" :rev="readmeFile.rev" />
    </SettingsGroup>
  </div>
</template>

<style scoped>
.lf__i { display: inline-block; width: 16px; height: 16px; margin-right: 8px; vertical-align: -3px; stroke-width: 1.75; color: var(--fg-subtle); }
.lf__more { margin: 8px 24px; }
@media (max-width: 720px) { .lf__more { margin: 8px 16px; } }
</style>
