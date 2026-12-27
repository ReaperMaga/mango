<script setup lang="ts">
import { Download, History } from 'lucide-vue-next'
import { isMarkdownFile } from '~/utils/markdownPreview'
import { formatLocale } from '~/i18n'
import { rawUrl } from '@/api/lore'
import type { LoreFile } from '@/api/types'
import { useLoreRead, useLoreRepo } from '@/composables/useLoreRepo'
import { nameOf } from '@/utils/loreAt'
import { linesOf, readable } from '@/utils/loreText'
import { sizeText } from '@/utils/words'

/** One file: text, a picture, or why it is not shown; always to download. */
const { t } = useI18n()
const { repo, at, rev, to } = useLoreRepo()
const { data, error, code, loading, stale, load } = useLoreRead<LoreFile>(() => ({ what: 'file', values: { rev: rev.value, path: at.value.path }, place: `${at.value.branch} ${at.value.rev} ${at.value.path}` }))

/* A link in a text doesn't say whether it leads to a file or a folder: what is no file may be one. */
watch(code, (c) => {
  if (c === 'no_file') folder.value = at.value.path
})
const folder = ref('')
const { data: asFolder, loading: looking } = useLoreRead(() => (folder.value && folder.value === at.value.path ? { what: 'tree', values: { rev: rev.value, path: folder.value }, place: folder.value } : null))
/** Whether it is a folder is not known yet, or it is one and its page comes. */
const unsure = computed(() => code.value === 'no_file' && (looking.value || !!asFolder.value))
watch(asFolder, (f) => { if (f) void navigateTo(to({ path: folder.value, rev: at.value.rev }), { replace: true }) })

const reads = computed(() => !!data.value && data.value.kind === 'text' && isMarkdownFile(data.value.path) && readable(data.value.text ?? ''))
const how = ref<'read' | 'source'>('read')
const hows = computed(() => (['read', 'source'] as const).map(value => ({ value, label: t(`dashboard.repos.file.${value}`) })))
const broken = ref(false)
watch(data, () => { broken.value = false })

const facts = computed(() => {
  const f = data.value
  if (!f) return ''
  const lines = f.text === null ? 0 : linesOf(f.text).count
  return [f.text === null ? null : t('dashboard.repos.file.lines', { n: lines.toLocaleString(formatLocale()) }, lines), sizeText(f.size)].filter(Boolean).join(' · ')
})
const why = computed(() => {
  const f = data.value
  if (!f) return null
  if (f.kind === 'binary') return t('dashboard.repos.file.binary')
  if (f.kind === 'large') return t('dashboard.repos.file.large', { size: sizeText(f.size) })
  if (f.kind === 'image') return broken.value ? t('dashboard.repos.file.pictureFailed') : null
  return f.text ? null : t('dashboard.repos.file.empty')
})
const name = computed(() => nameOf(at.value.path))
</script>

<template>
  <h2 class="sr-only" tabindex="-1" data-page-title>{{ name }}</h2>
  <LoreBar path>
    <NuxtLink :to="to({ view: 'history', path: at.path, rev: at.rev })" class="btn btn--ghost btn--sm"><History aria-hidden="true" />{{ t('dashboard.repos.views.history') }}</NuxtLink>
    <a v-if="data" :href="rawUrl(repo.id, data.rev, data.path, true)" :download="nameOf(data.path)" class="btn btn--ghost btn--sm"><Download aria-hidden="true" />{{ t('dashboard.repos.file.download') }}</a>
  </LoreBar>
  <LoreOther />
  <LoreTrouble v-if="!data" :error="unsure ? null : error" :code="unsure ? null : code" :busy="loading" @retry="load" />
  <div v-else :inert="stale" :aria-busy="stale">
    <LoreLast :revision="data.last" />
    <div class="lfile__h">
      <span class="m-quiet m-small">{{ facts }}</span>
      <UiSegmented v-if="reads" v-model="how" class="lfile__how" :options="hows" :label="t('dashboard.repos.file.how')" />
      <CopyButton v-if="data.text" :value="data.text" :what="nameOf(data.path)" />
    </div>
    <p v-if="why" class="lnote" role="status">{{ why }}</p>
    <div v-else-if="data.kind === 'image'" class="lfile__pic">
      <img :src="rawUrl(repo.id, data.rev, data.path)" :alt="nameOf(data.path)" @error="broken = true">
    </div>
    <LoreMarkdown v-else-if="reads && how === 'read'" :text="data.text!" :path="data.path" :rev="data.rev" />
    <LoreText v-else :text="data.text!" :label="nameOf(data.path)" />
  </div>
</template>

<style scoped>
.lfile__h { display: flex; align-items: center; gap: 12px; min-height: 36px; margin-bottom: 4px; padding: 0 20px 0 24px; }
.lfile__h > :first-child { margin-right: auto; }
.lfile__how { height: var(--h-row); }
.lfile__pic { display: grid; place-items: center; min-height: 160px; padding: 23px; background: var(--bg-inset); border: 1px solid var(--line-soft); border-radius: var(--radius-lg); }
.lfile__pic img { display: block; max-width: 100%; max-height: max(320px, calc(100dvh - 320px)); object-fit: contain; }
@media (max-width: 720px) { .lfile__h { padding: 0 12px 0 16px; } .lfile__pic { padding: 7px; } }
</style>
