<script setup lang="ts">
import ConfirmDialog from '~/components/ConfirmDialog.vue'
import { useAssets } from '@/stores/assets'
import { useSession } from '@/stores/session'

const { t } = useI18n()
const session = useSession()
const assets = useAssets()
/** The Asset Browser's toasts, menus and questions: on every page, as uploads go on while another one is open. */
const AssetLayers = defineAsyncComponent(() => import('~/plugin-host/ui/PluginLayers.vue'))
const router = useRouter()
const route = useRoute()

useHead({ title: () => t('dashboard.title') })

/* The first answer, or a new one about who is asking, decides which page this is: the middleware asks again. */
const signedIn = computed(() => !!session.me)
watch([() => !!session.state, signedIn], ([, now], [knew, was]) => {
  if (!knew || (was && !now && session.ended)) void router.replace({ path: route.path, query: route.query, hash: route.hash, force: true })
})

/* A move puts the keyboard and a screen reader at the new page's start. */
let first = true
useNuxtApp().hook('page:finish', () => {
  if (first) { first = false; return }
  const main = document.querySelector<HTMLElement>('main')
  if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true })
})
</script>

<template>
  <NuxtRouteAnnouncer />
  <BootWait v-if="!session.state || session.stuck" />
  <NuxtLayout v-else>
    <NuxtPage />
  </NuxtLayout>
  <ConfirmDialog />
  <AssetLayers v-if="assets.running" />
</template>
