<script setup lang="ts">
import { useAssets } from '@/stores/assets'
import { reason } from '@/api/errors'
import { addressOf, routeOf } from '@/utils/assetsAddress'

/**
 * The Asset Browser, the same as in Mango on a computer (`plugins/asset-browser`). What it would keep as a tab's state is the
 * address here: a link leads to a folder or a file, and back and forward go through them.
 */
definePageMeta({ key: 'assets' })
const { t } = useI18n()
const assets = useAssets()
const route = useRoute()
const router = useRouter()

const error = ref<string | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  error.value = null
  try { await assets.open() } catch (e) { error.value = reason(e) } finally { loading.value = false }
}
onMounted(load)

type At = ReturnType<typeof routeOf>
const read = () => routeOf((route.params as { at?: string | string[] }).at, route.query)
/** Ahead of the address, which follows a moment later. */
const at = shallowRef<At>(read())
let going = 0
async function move(next: At, replace: boolean) {
  const before = at.value
  at.value = next
  const to = addressOf(next)
  if (to === addressOf(read()) && !going) return
  going++
  try {
    // Closing a file is a step back when the list is what was there before it: pressing back then does not open it again.
    const closes = before.file && !next.file && router.options.history.state.back === to
    if (closes) router.back()
    else await router[replace ? 'replace' : 'push'](to)
  } finally {
    going--
  }
}
watch(() => route.fullPath, () => {
  if (!going && /^\/assets(?:\/|\?|#|$)/.test(route.fullPath)) at.value = read()
}, { flush: 'sync' })

const ctx = {
  get state() { return at.value },
  setState: (state: unknown, replace = false) => void move(state as At, replace),
  setTitle() {},
  close: () => void navigateTo('/assets'),
}

useTitle(() => {
  const store = assets.running?.session.store
  const { collection, file } = at.value
  const open = collection && store ? store.collectionOf(collection) : null
  const entry = file && collection && store ? store.contentsOf(collection)?.entry(file) : null
  return [entry?.name, open?.name ?? t('dashboard.nav.assets')].filter(Boolean).join(' · ')
})
</script>

<template>
  <div class="assets">
    <component :is="assets.app" v-if="assets.running && assets.app" :session="() => assets.running!.session" :ctx="ctx" />
    <div v-else class="m-page"><PageState :error="error" :busy="loading" @retry="load" /></div>
  </div>
</template>

<style>
/* It has the whole sheet and scrolls by itself. */
.fr__page:has(> .m-col > .assets) { overflow: hidden; scrollbar-gutter: auto; }
.m-col.m-page:has(> .assets) { width: 100%; max-width: none; height: 100%; padding: 0; }
.assets { display: flex; height: 100%; min-width: 0; min-height: 0; }
.assets > .m-page { flex: 1; }
</style>
