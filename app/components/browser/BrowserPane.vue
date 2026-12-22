<script setup lang="ts">
import { ArrowLeft, ArrowRight, Bug, ExternalLink, RotateCw, X } from 'lucide-vue-next'
import { useThreads } from '~/stores/threads'
import { useBrowser } from '~/stores/browser'
import { isTauri, openExternal } from '~/composables/useBackend'
import { isBlank, normalizeAddress, parseBrowserTab } from '~/utils/browserTabs'

/**
 * A browser tab in the main pane: a toolbar (back, forward, reload, the address, open in
 * the system browser, developer tools) over a placeholder. Inside the app the page is a
 * native webview the browser store lays exactly over the placeholder (and hides while a
 * menu or dialog floats above); in the browser preview it is a sandboxed iframe, which
 * many sites refuse. A tab with nothing loaded yet shows a start view instead.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()

const { t } = useI18n()
const threads = useThreads()
const browsers = useBrowser()
const native = isTauri()

const id = computed(() => parseBrowserTab(props.tabId)?.browserId ?? '')
const b = computed(() => browsers.byId(id.value))
const blank = computed(() => isBlank(b.value?.url))
const owner = computed(() => threads.byId(b.value?.threadId))

/* ---------- the address field ---------- */

const address = ref<{ el: HTMLInputElement | null; focus: () => void; select: () => void } | null>(null)
const draft = ref('')
const editing = ref(false)
/** What was typed is not an address (Mango does not search the web). */
const notAddress = ref<string | null>(null)

watch(() => b.value?.url, (url) => { if (!editing.value) draft.value = isBlank(url) ? '' : url ?? '' }, { immediate: true })

function onFocus() {
  editing.value = true
  // Select it all, as browsers do: typing replaces the address.
  nextTick(() => address.value?.select())
}
function onBlur() {
  editing.value = false
  draft.value = blank.value ? '' : b.value?.url ?? ''
}
function go() {
  const url = normalizeAddress(draft.value)
  if (!url) {
    notAddress.value = draft.value.trim() || null
    return
  }
  notAddress.value = null
  void browsers.navigate(id.value, url)
  address.value?.el?.blur()
}
function revert() {
  notAddress.value = null
  address.value?.el?.blur()
}
watch(draft, () => { if (notAddress.value && draft.value.trim() !== notAddress.value) notAddress.value = null })

/* ---------- the page ---------- */

const host = ref<HTMLElement | null>(null)

/** The webview follows the placeholder while this pane shows the tab. */
watch([id, host], ([now, el], [before, oldEl]) => {
  if (before && oldEl) browsers.detach(before, oldEl)
  if (now && el) browsers.attach(now, el)
}, { immediate: true })
onBeforeUnmount(() => { if (host.value) browsers.detach(id.value, host.value) })

onMounted(() => {
  // A new tab: straight to the address.
  if (props.active && blank.value) address.value?.focus()
})
watch(() => props.tabId, () => { if (props.active && blank.value) nextTick(() => address.value?.focus()) })

const loading = computed(() => !!b.value?.loading)
function reloadOrStop() {
  void browsers.go(id.value, loading.value ? 'stop' : 'reload')
}
function openOutside() {
  if (b.value && !blank.value) void openExternal(b.value.url).catch(() => {})
}
</script>

<template>
  <section class="bw" :aria-label="b?.title || t('terminal.browser.label')">
    <header class="m-bar bw__bar">
      <UiIconButton :label="t('common.actions.back')" :disabled="!native || blank" @click="browsers.go(id, 'back')"><ArrowLeft /></UiIconButton>
      <UiIconButton :label="t('terminal.browser.forward')" :disabled="!native || blank" @click="browsers.go(id, 'forward')"><ArrowRight /></UiIconButton>
      <UiIconButton :label="loading ? t('terminal.browser.stop') : t('terminal.browser.reload')" :disabled="blank" @click="reloadOrStop">
        <X v-if="loading" /><RotateCw v-else />
      </UiIconButton>
      <form class="m-grow bw__address" @submit.prevent="go">
        <UiInput
          ref="address"
          v-model="draft"
          row
          type="text"
          inputmode="url"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          :invalid="!!notAddress"
          :aria-label="t('terminal.browser.address')"
          :placeholder="t('terminal.browser.placeholder')"
          @focus="onFocus"
          @blur="onBlur"
          @keydown.esc.prevent="revert"
        />
      </form>
      <UiIconButton :label="t('terminal.browser.openOutside')" :disabled="blank" @click="openOutside"><ExternalLink /></UiIconButton>
      <UiIconButton v-if="native" :label="t('terminal.browser.devtools')" :disabled="!b || !!b.error" @click="browsers.devtools(id)"><Bug /></UiIconButton>
      <UiIconButton v-if="split" :label="t('terminal.closePane')" @click.stop="threads.closePane(paneId)"><X /></UiIconButton>
      <span v-if="loading" class="bw__progress" aria-hidden="true" />
    </header>

    <FilesPaneBar v-if="notAddress" tone="fail" role="alert">
      <i18n-t keypath="terminal.browser.notAddress" tag="span" scope="global"><template #text><span class="m-name selectable">{{ notAddress }}</span></template></i18n-t>
    </FilesPaneBar>
    <FilesPaneBar v-else-if="b?.error" tone="fail" role="alert">{{ b.error }}</FilesPaneBar>

    <div ref="host" class="bw__page" :aria-busy="loading">
      <div v-if="blank || !b" class="bw__start">
        <p>{{ owner ? t('terminal.browser.waiting', { chat: owner.title }) : t('terminal.browser.openPage') }}</p>
        <i18n-t keypath="terminal.browser.start" tag="p" scope="global" class="m-second"><template #address><span class="m-c">localhost:3000</span></template></i18n-t>
      </div>
      <iframe
        v-else-if="!native"
        :key="`${b.url}#${b.reloads}`"
        class="bw__frame"
        :src="b.url"
        :title="b.title || b.url"
        sandbox="allow-scripts allow-forms allow-popups"
        referrerpolicy="no-referrer"
      />
    </div>
    <p v-if="!native && !blank && b" class="bw__preview-note">{{ t('terminal.browser.previewNote') }}</p>
  </section>
</template>

<style scoped>
.bw { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.bw__bar { position: relative; }
.bw__address { margin: 0 6px; }

/* Loading: a thin line along the toolbar's edge. */
.bw__progress { position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; overflow: hidden; pointer-events: none; }
.bw__progress::after { content: ''; position: absolute; inset: 0 auto 0 0; width: 30%; background: var(--ripe-running); animation: bw-load 1.3s var(--ease-in-out) infinite; }
@keyframes bw-load { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .bw__progress::after { animation: none; width: 100%; opacity: 0.6; } }

/* The native page covers this exactly; it shows only before a page loads (and while a menu is open). */
.bw__page { position: relative; flex: 1; min-height: 0; }
.bw__frame { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: var(--bg-canvas); }
.bw__start { display: grid; justify-items: start; gap: 4px; max-width: 560px; padding: 12px 16px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.bw__start p { margin: 0; }
.bw__preview-note { flex: none; margin: 0; padding: 7px 16px; border-top: 1px solid var(--line-soft); color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
</style>
