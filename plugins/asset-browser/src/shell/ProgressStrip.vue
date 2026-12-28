<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { strings } from '../strings.ts'
import { formatSize } from '../ui/format.ts'
import { useHost } from '../ui/host.ts'
import Icon from '../ui/Icon.vue'
import { useSession } from './session.ts'

/** Files on their way in or out, at the foot of the tab. Goes by itself when all is well; what failed stays until it is seen to. */
const { store, saving } = useSession()
const { Button, IconButton } = useHost().components
const { uploads } = store
const s = computed(() => uploads.state.value)
const failures = computed(() => s.value.items.filter(i => i.state === 'failed'))
const open = ref(false)

/** A copy that takes no time says nothing. */
const LATE = 400
const late = ref(false)
let lateTimer: ReturnType<typeof setTimeout> | undefined
let clearTimer: ReturnType<typeof setTimeout> | undefined
watch(() => saving.value !== null, (on) => {
  clearTimeout(lateTimer)
  late.value = false
  if (on) lateTimer = setTimeout(() => { late.value = true }, LATE)
}, { immediate: true })
watch(() => [s.value.active, s.value.failed, s.value.items.length] as const, ([active, failed, all]) => {
  clearTimeout(clearTimer)
  if (!failed) open.value = false
  if (!active && !failed && all) clearTimer = setTimeout(() => uploads.clear(), 1600)
}, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(lateTimer)
  clearTimeout(clearTimer)
})
const share = (done: number, total: number) => `scaleX(${total ? Math.min(1, done / total) : 0})`
const title = computed(() => {
  const { active, failed, done, items } = s.value
  if (active) return strings.adding(Math.min(items.length, done + failed + 1), items.length)
  return failed ? strings.notAdded(failed) : strings.added(done)
})
</script>

<template>
  <section v-if="s.items.length" class="ab-strip" :aria-label="title">
    <div v-if="s.active" class="ab-strip__line" role="progressbar" :aria-label="title" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="s.total ? Math.round(100 * s.sent / s.total) : 0"><span :style="{ transform: share(s.sent, s.total) }" /></div>
    <div class="ab-strip__row">
      <span class="ab-strip__text tabular" role="status"><span :class="{ 'is-fail': !s.active && s.failed }">{{ title }}</span><span v-if="s.active" class="m-quiet"> · {{ strings.bytes(formatSize(s.sent), formatSize(s.total)) }}</span><span v-if="s.active && s.failed" class="is-fail"> · {{ strings.notAdded(s.failed) }}</span></span>
      <template v-if="s.failed">
        <component :is="Button" variant="ghost" size="sm" :aria-expanded="open" @click="open = !open">{{ open ? strings.hideFailures : strings.showFailures }}</component>
        <component :is="Button" size="sm" @click="uploads.retry()">{{ failures.length === 1 ? strings.retry : strings.retryAll }}</component>
      </template>
      <component :is="Button" v-if="s.active" variant="ghost" size="sm" @click="uploads.cancelAll()">{{ strings.cancel }}</component>
      <component :is="IconButton" v-else :label="strings.dismiss" @click="uploads.clear()"><Icon name="x" /></component>
    </div>
    <ul v-if="open && failures.length" class="ab-strip__list m-scroll">
      <li v-for="f in failures.slice(0, 200)" :key="f.id" class="m-row m-row--flat">
        <span class="m-cut selectable" :title="`${f.name}: ${f.error}`">{{ f.name }} <span class="m-quiet">{{ f.error }}</span></span>
        <component :is="Button" variant="ghost" size="sm" @click="uploads.retry(f.id)">{{ strings.retry }}</component>
      </li>
    </ul>
  </section>
  <section v-if="saving && late" class="ab-strip" :aria-label="strings.saving(saving.what)">
    <div class="ab-strip__line"><span :style="{ transform: share(saving.done, saving.total) }" /></div>
    <div class="ab-strip__row">
      <span class="ab-strip__text tabular" role="status">{{ strings.saving(saving.what) }}<span class="m-quiet"> · {{ strings.bytes(formatSize(saving.done), formatSize(saving.total)) }}</span></span>
      <component :is="Button" variant="ghost" size="sm" @click="saving.cancel()">{{ strings.cancel }}</component>
    </div>
  </section>
</template>

<style scoped>
.ab-strip { position: relative; flex: none; border-top: 1px solid var(--line-soft); font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-strip__line { position: absolute; top: -1px; left: 0; right: 0; height: 2px; overflow: hidden; }
.ab-strip__line span { display: block; height: 100%; background: var(--accent); transform-origin: left; transition: transform var(--dur-med) linear; }
.ab-strip__row { display: flex; align-items: center; gap: 8px; height: var(--h-bar); padding: 0 8px 0 16px; }
.ab-strip__text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ab-strip__list { max-height: 176px; margin: 0; padding: 0 0 8px 8px; list-style: none; }
</style>
