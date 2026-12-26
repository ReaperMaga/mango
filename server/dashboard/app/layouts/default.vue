<script setup lang="ts">
import { Menu, X } from 'lucide-vue-next'
import { useSession } from '@/stores/session'

/**
 * The frame: pages on the ground at the left, the page itself on the one sheet. On a phone the pages wait behind a
 * button in a bar at the top.
 */
const { t } = useI18n()
const session = useSession()
const route = useRoute()
const open = ref(false)
const drawer = ref<HTMLElement | null>(null)
const button = ref<{ $el: HTMLElement } | null>(null)
const scroller = ref<HTMLElement | null>(null)

const wide = window.matchMedia('(min-width: 721px)')
const onWide = () => { if (wide.matches) open.value = false }
onMounted(() => wide.addEventListener('change', onWide))
onBeforeUnmount(() => wide.removeEventListener('change', onWide))

watch(open, async (now) => {
  await nextTick()
  if (now) (drawer.value?.querySelector<HTMLElement>('[aria-current="page"]') ?? drawer.value?.querySelector<HTMLElement>('a'))?.focus()
  else if (!wide.matches && drawer.value?.contains(document.activeElement)) button.value?.$el.focus()
})
watch(() => route.path, () => { open.value = false; scroller.value?.scrollTo({ top: 0 }) })
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value && !e.defaultPrevented) open.value = false
}
</script>

<template>
  <div class="fr" @keydown="onKey">
    <a class="fr__skip btn btn--secondary" href="#page" @click.prevent="scroller?.focus()">{{ t('dashboard.skip') }}</a>
    <header class="fr__bar" :inert="open">
      <UiIconButton ref="button" :label="t('dashboard.nav.menu')" :aria-expanded="open" aria-controls="pages" @click="open = true"><Menu /></UiIconButton>
      <UiMangoMark :size="18" aria-hidden="true" />
      <span class="m-cut m-name">{{ t('dashboard.title') }}</span>
    </header>
    <Transition name="fr-scrim"><div v-if="open" class="fr__scrim" @click="open = false" /></Transition>
    <div id="pages" ref="drawer" class="fr__side" :class="{ 'is-open': open }">
      <UiIconButton class="fr__x" :label="t('dashboard.nav.close')" @click="open = false"><X /></UiIconButton>
      <SideNav v-if="session.me" />
    </div>
    <div class="fr__sheet m-sheet" :inert="open">
      <DownBar />
      <main id="page" ref="scroller" class="fr__page" tabindex="-1"><div class="m-col m-page"><slot /></div></main>
    </div>
  </div>
</template>

<style scoped>
.fr { display: flex; height: 100dvh; background: var(--paint-app); }
.fr__side { flex: none; width: var(--side); }
.fr__sheet { margin: 8px 8px 8px 0; }
.fr__page { flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.fr__bar, .fr__x { display: none; }
.fr__skip { position: fixed; top: 8px; left: 8px; z-index: 50; }
.fr__skip:not(:focus) { width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }

@media (max-width: 720px) {
  .fr { flex-direction: column; }
  .fr__bar { display: flex; flex: none; align-items: center; gap: 8px; height: calc(var(--h-bar) + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 8px 0; }
  .fr__sheet { margin: 0; border-width: 1px 0 0; border-radius: 0; }
  .fr__page { scrollbar-gutter: auto; padding-bottom: env(safe-area-inset-bottom); }
  .fr__scrim { position: fixed; inset: 0; z-index: 40; background: var(--scrim); }
  .fr__side { position: fixed; inset: 0 auto 0 0; z-index: 41; width: min(288px, calc(100vw - 48px)); padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); background: var(--bg-app); border-right: 1px solid var(--line); visibility: hidden; transform: translateX(-100%); transition: transform var(--dur-med) var(--ease-out), visibility 0s var(--dur-med); }
  .fr__side.is-open { visibility: visible; transform: none; transition: transform var(--dur-med) var(--ease-out); }
  .fr__x { display: grid; position: absolute; top: calc(env(safe-area-inset-top) + 12px); right: 8px; z-index: 1; }
}
.fr-scrim-enter-active, .fr-scrim-leave-active { transition: opacity var(--dur-med) var(--ease-out); }
.fr-scrim-enter-from, .fr-scrim-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .fr__side { transition: none; } }
</style>
