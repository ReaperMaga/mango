<script setup lang="ts">
import { api, ApiError } from '@/api/http'
import { reason } from '@/api/errors'
import type { DeviceRequest } from '@/api/types'
import { useSession } from '@/stores/session'
import { longAgo } from '~/utils/time'

/**
 * A computer, a phone or the Lore command line asks to sign in as whoever is at this browser. Often opened on the
 * phone that asks: the code is the one thing to compare, and refusing is as easy as allowing.
 */
definePageMeta({ layout: 'plain' })
const { t } = useI18n()
useTitle(() => t('dashboard.device.enterTitle'))
const session = useSession()
const route = useRoute()

const clean = (v: unknown) => {
  const c = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4, 8)}` : c
}
const code = computed(() => clean(route.query.code))
const typed = ref('')
const tried = ref(false)
const codeError = computed(() => (tried.value && clean(typed.value).length !== 9 ? t('dashboard.device.codeEmpty') : null))
function enter() {
  tried.value = true
  if (!codeError.value) void navigateTo({ path: '/device', query: { code: clean(typed.value) } })
}

const request = ref<DeviceRequest | null>(null)
const state = ref<'reading' | 'ask' | 'allowed' | 'denied' | 'gone' | 'failed'>('reading')
const readError = ref('')
const { busy, error, run } = useDo()
const gone = (e: unknown) => e instanceof ApiError && [404, 409, 410].includes(e.status)

async function read() {
  if (!code.value || state.value === 'allowed' || state.value === 'denied') return
  state.value = 'reading'
  try {
    request.value = await api<DeviceRequest>('GET', `/api/device/requests/${encodeURIComponent(code.value)}`)
    state.value = 'ask'
  } catch (e) {
    readError.value = reason(e)
    state.value = gone(e) ? 'gone' : 'failed'
  }
}
watch(code, () => { state.value = 'reading'; void read() }, { immediate: true })
watch(() => session.back, read)

async function answer(allow: boolean) {
  await run(allow ? 'allow' : 'deny', async () => {
    try {
      await api('POST', `/api/device/requests/${encodeURIComponent(code.value)}`, { allow })
      state.value = allow ? 'allowed' : 'denied'
    } catch (e) {
      if (gone(e)) state.value = 'gone'
      else throw e
    }
  })
}
watch(state, async (s) => {
  if (s !== 'allowed' && s !== 'denied') return
  await nextTick()
  document.querySelector<HTMLElement>('[data-page-title]')?.focus()
})
const gets = computed(() => (request.value?.kind === 'lore' ? 'lore' : session.admin ? 'admin' : 'member'))
const again = () => { typed.value = ''; tried.value = false; void navigateTo('/device') }
</script>

<template>
  <PlainPage v-if="!code" key="enter" :title="t('dashboard.device.enterTitle')" :text="t('dashboard.device.enterText')" @submit="enter">
    <UiField :label="t('dashboard.device.code')" for="code" :error="codeError">
      <UiInput id="code" v-model="typed" mono placeholder="ABCD-EFGH" autocapitalize="characters" autocomplete="one-time-code" maxlength="12" :invalid="!!codeError" />
    </UiField>
    <UiButton type="submit" variant="primary" block>{{ t('dashboard.device.next') }}</UiButton>
  </PlainPage>

  <PlainPage v-else-if="state === 'reading'" key="reading" :title="t('dashboard.device.enterTitle')" :text="t('dashboard.device.checking')" />

  <PlainPage v-else-if="state === 'failed'" key="failed" :title="t('dashboard.state.loadFailed')" :text="readError" @submit="read">
    <UiButton type="submit" block>{{ t('common.actions.retry') }}</UiButton>
  </PlainPage>

  <PlainPage v-else-if="state === 'gone'" key="gone" :title="t('dashboard.device.goneTitle')" :text="t('dashboard.device.gone')" @submit="again">
    <UiButton type="submit" block>{{ t('dashboard.device.other') }}</UiButton>
  </PlainPage>

  <PlainPage v-else-if="state === 'allowed'" key="allowed" :title="t('dashboard.device.allowedTitle')" :text="t(`dashboard.device.allowed.${request!.kind}`)">
    <p class="dv__q">{{ t('dashboard.device.close') }}</p>
  </PlainPage>

  <PlainPage v-else-if="state === 'denied'" key="denied" :title="t('dashboard.device.deniedTitle')" :text="t('dashboard.device.denied')">
    <NuxtLink to="/settings" class="btn btn--secondary btn--md btn--block">{{ t('dashboard.nav.settings') }}</NuxtLink>
  </PlainPage>

  <PlainPage v-else-if="request" key="ask" :title="t('dashboard.device.title')" :text="t('dashboard.device.asks', { name: request.name })">
    <div class="dv__code">
      <span class="m-small m-second">{{ t('dashboard.device.compare') }}</span>
      <strong class="selectable">{{ request.userCode }}</strong>
    </div>
    <p class="dv__f">{{ t(`dashboard.device.kind.${request.kind}`) }}<br>{{ t('dashboard.device.asked', { ago: longAgo(request.createdAt) }) }}<br><template v-if="request.address && request.kind !== 'lore'">{{ t('dashboard.device.from', { address: request.address }) }}<br></template>{{ t('dashboard.device.you', { name: session.me?.name ?? '' }) }}</p>
    <p class="dv__p">{{ t(`dashboard.device.gets.${gets}`) }}</p>
    <p class="dv__p dv__w">{{ t('dashboard.device.warning') }}</p>
    <FormError :text="error" />
    <div class="dv__a">
      <UiButton :loading="busy === 'deny'" :disabled="!!busy" @click="answer(false)">{{ t('dashboard.device.deny') }}</UiButton>
      <UiButton variant="primary" :loading="busy === 'allow'" :disabled="!!busy" @click="answer(true)">{{ t('dashboard.device.allow') }}</UiButton>
    </div>
  </PlainPage>
</template>

<style scoped>
.dv__code { display: grid; gap: 4px; padding: 15px; background: var(--bg-inset); border: 1px solid var(--line); border-radius: var(--radius-lg); text-align: center; }
.dv__code strong { font-family: var(--font-mono); font-size: var(--text-xl); line-height: var(--lh-xl); font-weight: var(--strong); }
.dv__f { margin: 0; color: var(--fg-muted); }
.dv__p { margin: 0; text-wrap: pretty; }
.dv__w { color: var(--ripe-waiting-fg); }
.dv__q { margin: 0; color: var(--fg-subtle); }
.dv__a { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dv__a .btn { min-width: 0; padding: 0 8px; }
</style>
