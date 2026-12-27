<script setup lang="ts">
import { dayLabel, fullDateTime, sameDay, useNow } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { api } from '@/api/http'
import { loreUrl } from '@/api/lore'
import type { LoreHistory, LoreRevision } from '@/api/types'
import { changeAt, useLoreRead, useLoreRepo } from '@/composables/useLoreRepo'
import { nameOf } from '@/utils/loreAt'
import { byDay, momentOf } from '@/utils/loreText'

/** Who changed what and when: the whole branch, or one file or folder of it. */
const { t } = useI18n()
const { repo, at, rev, to } = useLoreRepo()
const now = useNow(60_000)
const placeOf = () => `${at.value.branch} ${at.value.rev} ${at.value.path}`

/** Further pages belong to the revision the first began with: something newer waits until the place is opened again. */
const from = ref<string | null>(null)
const older = shallowRef<LoreRevision[]>([])
const next = ref<string | null>(null)
const { data, error, code, loading, stale, load } = useLoreRead<LoreHistory>(() => ({ what: 'history', values: { rev: from.value ?? rev.value, path: at.value.path }, place: placeOf() }))
const { busy, error: failed, run } = useDo()
watch(placeOf, () => { from.value = null; older.value = []; next.value = data.value?.next ?? null; failed.value = null }, { flush: 'sync' })
watch(data, (d) => { older.value = []; next.value = d?.next ?? null }, { immediate: true })

const more = () => run('more', async () => {
  const place = placeOf()
  const before = next.value
  from.value = rev.value && (from.value ?? rev.value)
  const got = await api<LoreHistory>('GET', loreUrl(repo.value.id, 'history', { rev: from.value, path: at.value.path, before }))
  if (place !== placeOf() || before !== next.value) return
  older.value = [...older.value, ...got.revisions]
  next.value = got.next
})

const days = computed(() => byDay([...data.value?.revisions ?? [], ...older.value], sameDay))
const clock = (ts: number) => new Date(momentOf(ts)).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })
const COLS = '--cols: minmax(0, 1fr) 144px 64px 104px'
</script>

<template>
  <h2 class="sr-only" tabindex="-1" data-page-title>{{ at.path ? t('dashboard.repos.historyOf', { name: nameOf(at.path) }) : t('dashboard.repos.views.history') }}</h2>
  <LoreBar path>
    <NuxtLink v-if="at.path" :to="to({ view: 'file', path: at.path, rev: at.rev })" class="btn btn--ghost btn--sm">{{ t('dashboard.repos.open') }}</NuxtLink>
  </LoreBar>
  <LoreOther />
  <LoreTrouble v-if="!data" :error="error" :code="code" :busy="loading" @retry="load" />
  <div v-else :inert="stale" :aria-busy="stale" :style="COLS">
    <section v-for="d in days" :key="d.revisions[0]!.rev" class="lhi__d">
      <h3 class="lhi__h">{{ dayLabel(d.at, now) }}</h3>
      <ul class="lrows">
        <li v-for="r in d.revisions" :key="r.rev" class="lrow">
          <span class="lrow__a"><LoreMessage :revision="r" :to="to(changeAt(r))" /></span>
          <span class="lrow__c"><LoreWho :person="r.by" /></span>
          <time class="lrow__d" :datetime="new Date(momentOf(r.at)).toISOString()" :title="fullDateTime(momentOf(r.at))">{{ clock(r.at) }}</time>
          <span class="lrow__z">{{ t('dashboard.repos.number', { n: r.number }) }}</span>
        </li>
      </ul>
    </section>
    <p v-if="!days.length" class="lnote">{{ t('dashboard.repos.noHistory') }}</p>
    <FormError class="lnote" :text="failed" />
    <UiButton v-if="next" class="lhi__more" :loading="!!busy" @click="more">{{ t('dashboard.repos.older') }}</UiButton>
  </div>
</template>

<style scoped>
.lhi__d + .lhi__d { margin-top: 8px; }
.lhi__h { margin: 0; padding: 8px 24px; color: var(--fg-muted); font-size: var(--text-xs); line-height: var(--lh-xs); font-weight: var(--strong); }
.lhi__more { margin: 16px 24px 0; }
@media (max-width: 720px) { .lhi__h { padding: 8px 16px; } .lhi__more { margin: 16px 16px 0; } }
@container lore (max-width: 840px) { .lrow > .lrow__c { grid-area: 2 / 1; max-width: none; } .lrow > .lrow__d { grid-area: 2 / 3; text-align: right; } }
</style>
