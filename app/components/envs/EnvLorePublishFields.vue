<script setup lang="ts">
import type { EnvHostAddress } from '~/types/ipc'
import { ALL_V4, LORE_PORT, exposesPublicly, validListenAddress, validPublishPort } from '~/utils/lorePublish'

/**
 * Where to publish a Lore server on its Incus host: one of the host's addresses (its tailnet and
 * private ones first), all of them, or one typed in, and a port. Saying so plainly when the choice
 * opens it to the internet, which it has no sign-in for. Used by the create dialog and the
 * instance page's Lore server panel; the caller sends it (`env_lore_publish`, `lorePublish`).
 */
const props = defineProps<{
  /** What the host offers (`env_host_addresses`, or `env_lore_server`'s `addresses`). */
  addresses: readonly EnvHostAddress[]
  /** Why there is nothing to offer, when there isn't (type an address). */
  note?: string | null
  /** Show what is wrong (after a first try). */
  touched?: boolean
  /** For the ids of the fields. */
  idPrefix: string
}>()
const address = defineModel<string>('address', { required: true })
const port = defineModel<string>('port', { required: true })

const { t } = useI18n()

const known = computed(() => props.addresses.some(a => a.address === address.value) || address.value === ALL_V4)
const custom = ref(false)
watch(() => props.addresses, () => { if (!known.value && address.value) custom.value = true }, { immediate: true })

const kindLabel = (a: EnvHostAddress) => t(`envs.lore.kinds.${a.kind}`)
const OTHER = 'other'
const options = computed(() => [
  ...props.addresses.map(a => ({ value: a.address, label: `${a.address}, ${kindLabel(a)}`, aside: a.interface })),
  { value: ALL_V4, label: t('envs.lore.all'), aside: ALL_V4, divider: props.addresses.length > 0 },
  { value: OTHER, label: t('envs.lore.otherAddress') },
])
async function pick(v: string) {
  custom.value = v === OTHER
  address.value = custom.value ? '' : v
  if (!custom.value) return
  await nextTick()
  document.getElementById(`${props.idPrefix}-address-custom`)?.focus()
}

const addressError = computed(() => (validListenAddress(address.value) ? null : t('envs.lore.addressInvalid')))
const portError = computed(() => (validPublishPort(port.value) ? null : t('envs.lore.portInvalid')))
const exposed = computed(() => !addressError.value && exposesPublicly(address.value, props.addresses))
</script>

<template>
  <div class="lpf">
    <div class="lpf__two">
      <UiField :label="t('envs.lore.address')" :for="`${idPrefix}-address`" :error="touched && !custom ? addressError : null">
        <UiSelect :id="`${idPrefix}-address`" :model-value="custom ? OTHER : address" :options="options" :invalid="touched && !custom && !!addressError" @update:model-value="pick" />
      </UiField>
      <UiField :label="t('envs.lore.port')" :for="`${idPrefix}-port`" :error="touched ? portError : null">
        <UiInput :id="`${idPrefix}-port`" v-model="port" inputmode="numeric" :placeholder="String(LORE_PORT)" :invalid="touched && !!portError" autocomplete="off" />
      </UiField>
    </div>
    <UiField v-if="custom" :label="t('envs.lore.otherAddressLabel')" :for="`${idPrefix}-address-custom`" :hint="note ?? undefined" :error="touched ? addressError : null">
      <UiInput :id="`${idPrefix}-address-custom`" v-model="address" mono placeholder="100.101.7.1" :invalid="touched && !!addressError" autocomplete="off" spellcheck="false" />
    </UiField>
    <p v-else-if="note" class="lpf__hint">{{ note }}</p>
    <p v-if="exposed" class="lpf__hint is-wait" role="note">{{ t('envs.lore.publicWarning') }}</p>
  </div>
</template>

<style scoped>
.lpf { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.lpf__two { display: grid; grid-template-columns: minmax(0, 1fr) 88px; gap: 16px; }
.lpf__hint { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
.is-wait { color: var(--ripe-waiting-fg); }
</style>
