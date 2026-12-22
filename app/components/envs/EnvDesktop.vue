<script setup lang="ts">
import { ExternalLink, Maximize2, Minimize2, X } from 'lucide-vue-next'
import { openExternal } from '~/composables/useBackend'
import { instanceKey, useEnvironments } from '~/stores/environments'
import { useWorkspace } from '~/stores/workspace'

/**
 * An instance's desktop, served by noVNC through a tunnel on this computer,
 * shown in place. "Fill" spreads it over the whole sheet (the list of settings
 * stays); Escape or Restore puts it back. Closing it closes the tunnel.
 */
const props = defineProps<{ hostId: string; instance: string }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const envs = useEnvironments()
const key = computed(() => instanceKey(props.hostId, props.instance))
const desktop = computed(() => envs.desktops[key.value] ?? null)
const error = ref<string | null>(null)
const opening = ref(false)
const full = ref(false)
const root = ref<HTMLElement | null>(null)
const ws = useWorkspace()
const hostName = computed(() => envs.host(props.hostId)?.name ?? t('envs.desktop.itsServer'))

/** Filled, it covers the page: keep focus on it (Restore). */
watch(full, async (on) => {
  await nextTick()
  if (on) root.value?.querySelector<HTMLElement>('.dt__fill')?.focus()
})
/* Settings closed or moved to another section: the filled desktop goes back in place. */
watch(() => ws.settings === 'environments', (shown) => { if (!shown) full.value = false })

/* Escape leaves the filled desktop before it would close Settings. */
function onKey(e: KeyboardEvent) {
  if (!full.value || e.key !== 'Escape' || ws.settings !== 'environments') return
  e.preventDefault()
  e.stopPropagation()
  full.value = false
}
onMounted(() => window.addEventListener('keydown', onKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
/* Navigating away (the page is kept alive) leaves it in place. */
onDeactivated(() => { full.value = false })

/** "localhost:6080": where the tunnel listens, without the noVNC query string. */
const where = computed(() => {
  const url = desktop.value?.url
  if (!url || !/^https?:/i.test(url)) return null
  try { return new URL(url).host } catch { return null }
})

async function connect() {
  error.value = null
  opening.value = true
  try {
    await envs.openDesktop(props.hostId, props.instance)
  } catch (e) {
    error.value = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '')
  } finally {
    opening.value = false
  }
}

async function close() {
  full.value = false
  emit('close')
  await envs.closeDesktop(props.hostId, props.instance)
}

onMounted(() => { if (!desktop.value) connect() })
</script>

<template>
  <section ref="root" class="dt" :class="{ 'is-full': full }" :aria-label="t('envs.desktop.of', { name: instance })">
    <header class="dt__h">
      <span class="m-grow m-cut" role="status">
        <UiStatus :tone="error ? 'bad' : opening ? 'busy' : 'good'">{{ error ? t('envs.desktop.failed') : opening ? t('envs.desktop.opening') : full ? t('envs.desktop.ofOn', { name: instance, host: hostName }) : t('envs.common.desktop') }}</UiStatus>
        <span v-if="desktop && !error && where" class="dt__url selectable">{{ where }}</span>
      </span>
      <UiButton v-if="error" size="sm" @click="connect">{{ t('common.actions.retry') }}</UiButton>
      <template v-else-if="desktop">
        <UiIconButton :label="t('envs.desktop.openInBrowser')" size="sm" @click="openExternal(desktop.url)"><ExternalLink /></UiIconButton>
        <UiIconButton class="dt__fill" :label="full ? t('envs.desktop.restore') : t('envs.desktop.fill')" :shortcut="full ? 'Esc' : undefined" size="sm" @click="full = !full">
          <Minimize2 v-if="full" /><Maximize2 v-else />
        </UiIconButton>
      </template>
      <UiIconButton :label="t('common.actions.close')" size="sm" @click="close"><X /></UiIconButton>
    </header>
    <p v-if="error" class="dt__note selectable" role="alert">{{ t('envs.desktop.help', { error }) }}</p>
    <div v-else class="dt__frame">
      <iframe v-if="desktop" :src="desktop.url" :title="t('envs.desktop.of', { name: instance })" allow="clipboard-read; clipboard-write; fullscreen" />
    </div>
  </section>
</template>

<style scoped>
.dt { overflow: hidden; background: var(--bg-canvas); border: 1px solid var(--line); border-radius: var(--radius-lg); }
.dt__h { display: flex; align-items: center; gap: 8px; height: var(--h-bar); padding: 0 11px 0 23px; }
.dt__url { margin-left: 8px; font-family: var(--font-mono); font-size: var(--text-code); color: var(--fg-subtle); }
.dt__note { margin: 0; padding: 0 23px 12px; color: var(--fg-muted); text-wrap: pretty; }
.dt__frame { width: 100%; aspect-ratio: 16 / 10; max-height: 52vh; border-top: 1px solid var(--line-soft); background: var(--bg-inset); }
.dt__frame iframe { display: block; width: 100%; height: 100%; border: 0; }
/* Filled: over the sheet, beside the settings' own list (the view sets --rail-w). */
.is-full { position: fixed; inset: var(--titlebar-h) var(--sheet-gap) var(--sheet-gap) var(--rail-w, 304px); z-index: 2; display: flex; flex-direction: column; }
.is-full .dt__frame { flex: 1; min-height: 0; max-height: none; aspect-ratio: auto; }
</style>
