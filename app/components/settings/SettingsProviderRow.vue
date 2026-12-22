<script setup lang="ts">
import type { ProviderInfo } from '~/types/ipc'
import { openExternal } from '~/composables/useBackend'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { customDraft, customFromDraft, providerReady, siteOf } from '~/utils/providers'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'

/**
 * One Anthropic-compatible provider's page in Settings > Agents: how it bills, whether its key is saved, and
 * the actions that change that. The key is typed into a password field, sent to the backend once (it goes to
 * the OS keychain) and dropped from the page right after; nothing here ever reads it back. The custom
 * provider also sets up its endpoint and models here.
 */
const props = defineProps<{
  info: ProviderInfo
  /** Claude Code is what a provider runs: null while unknown. */
  claudeInstalled: boolean | null
  /** The balance read for the list (a provider billed per token), null when there is none to show. */
  balance: { text: string; low: boolean } | null
}>()

const { t } = useI18n()
const ws = useWorkspace()
const providers = useProviders()

/** Named here: vue-tsc trips over the slashes inside a slot. */
const EXAMPLE = 'https://api.example.com/anthropic'
const id = computed(() => props.info.id)
const isCustom = computed(() => id.value === 'custom')
const name = computed(() => (isCustom.value && props.info.custom?.name) || props.info.name)
const setUp = computed(() => !isCustom.value || !!props.info.custom)
const ready = computed(() => providerReady(props.info))
const prefix = computed(() => `provider-${id.value}`)

const crumbs = computed(() => [{ label: t('settings.nav.agents'), onClick: () => { ws.settingsPage = null } }])
const description = computed(() => isCustom.value
  ? t('agents.providers.custom.note')
  : `${t('agents.providers.against', { name: name.value })} ${t(props.info.billing === 'tokens' ? 'agents.providers.tokensNote' : 'agents.providers.planNote', { name: name.value })}`)

type View = 'missing' | 'unset' | 'nokey' | 'ready'
const view = computed<View>(() => {
  if (props.claudeInstalled === false) return 'missing'
  if (!setUp.value) return 'unset'
  return props.info.keySet ? 'ready' : 'nokey'
})

const site = computed(() => siteOf(props.info.manageUrl))

/* ---------- the key ---------- */

const editing = ref(false)
/** Only while the field is open: emptied on save and on cancel, never kept elsewhere. */
const key = ref('')
const saving = ref(false)
const keyError = ref<string | null>(null)
const keyInput = ref<{ focus: () => void } | null>(null)

async function openKey() {
  confirming.value = false
  actionError.value = null
  keyError.value = null
  key.value = ''
  editing.value = true
  await nextTick()
  keyInput.value?.focus()
}
function closeKey() {
  key.value = ''
  keyError.value = null
  editing.value = false
}

async function saveKey() {
  if (saving.value) return
  const value = key.value.trim()
  if (!value) {
    keyError.value = t('agents.providers.keyEmpty')
    return
  }
  saving.value = true
  keyError.value = null
  try {
    await providers.saveKey(id.value, value)
    closeKey()
  } catch (err) {
    keyError.value = err instanceof Error ? err.message : String(err)
  } finally {
    saving.value = false
  }
}

// Leaving the page drops a key typed and not saved.
onBeforeUnmount(() => { key.value = '' })

/* ---------- removing the key ---------- */

const confirming = ref(false)
const removing = ref(false)
const actionError = ref<string | null>(null)

function askRemove() {
  actionError.value = null
  closeKey()
  confirming.value = true
}

async function removeKey() {
  if (removing.value) return
  removing.value = true
  try {
    await providers.clearKey(id.value)
    confirming.value = false
  } catch (err) {
    const why = (err instanceof Error ? err.message : String(err)).replace(/\.$/, '')
    actionError.value = t('agents.providers.removeFailed', { name: name.value, why })
    confirming.value = false
  } finally {
    removing.value = false
  }
}

/* ---------- remote environments: the key sent over SSH when an agent starts there; off until chosen ---------- */
const remoteOn = computed(() => !!props.info.remote)
const remoteConfirming = ref(false)
const remoteSaving = ref(false)
const remoteError = ref<string | null>(null)
/** Turning it on asks once (what it means for the key); turning it off does not. */
function askRemote() {
  remoteError.value = null
  remoteConfirming.value = true
}
async function setRemote(on: boolean) {
  if (remoteSaving.value) return
  remoteSaving.value = true
  remoteError.value = null
  try {
    await providers.setRemote(id.value, on)
    remoteConfirming.value = false
  } catch (err) {
    remoteError.value = err instanceof Error ? err.message : String(err)
    remoteConfirming.value = false
  } finally {
    remoteSaving.value = false
  }
}

/* ---------- the custom endpoint ---------- */

const form = ref(customDraft(props.info.custom))
const formSaving = ref(false)
const formError = ref<string | null>(null)
const saved = computed(() => JSON.stringify(customDraft(props.info.custom)))
const dirty = computed(() => JSON.stringify(form.value) !== saved.value)
// Saved elsewhere (or loaded late): follow it unless there are edits.
watch(saved, (now, before) => { if (JSON.stringify(form.value) === before) form.value = JSON.parse(now) })

function resetForm() {
  formError.value = null
  form.value = customDraft(props.info.custom)
}
async function saveForm() {
  if (formSaving.value) return
  formSaving.value = true
  formError.value = null
  try {
    await providers.saveCustom(customFromDraft(form.value))
    form.value = customDraft(props.info.custom)
    // A new custom provider still needs its key: ask for it right away.
    if (!props.info.keySet) void openKey()
  } catch (err) {
    formError.value = err instanceof Error ? err.message : String(err)
  } finally {
    formSaving.value = false
  }
}
</script>

<template>
  <SettingsSection :title="name" :description="description" :crumbs="crumbs">
    <!-- the custom endpoint -->
    <form v-if="isCustom" class="endpoint" @submit.prevent="saveForm" @keydown.esc.stop.prevent="resetForm">
      <SettingsGroup :title="t('agents.providers.endpoint')">
        <SettingsRow :label="t('agents.providers.custom.name')">
          <template #default="{ labelId }">
            <UiInput :id="`${prefix}-name`" v-model="form.name" :aria-labelledby="labelId" :placeholder="t('agents.providers.custom.namePlaceholder')" />
          </template>
        </SettingsRow>
        <SettingsRow stacked :label="t('agents.providers.custom.baseUrl')" :hint="t('agents.providers.custom.baseUrlHint')">
          <template #default="{ labelId }">
            <UiInput :id="`${prefix}-url`" v-model="form.baseUrl" class="is-wide" mono :aria-labelledby="labelId" inputmode="url" :placeholder="EXAMPLE" />
          </template>
        </SettingsRow>
        <SettingsRow stacked :label="t('agents.providers.custom.models')" :hint="t('agents.providers.custom.modelsHint')">
          <template #default="{ labelId }">
            <UiTextarea :id="`${prefix}-models`" v-model="form.models" class="is-wide" mono :aria-labelledby="labelId" :rows="3" autocomplete="off" />
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.fastModel')" :hint="t('agents.providers.custom.fastModelHint')">
          <template #default="{ labelId }">
            <UiInput :id="`${prefix}-fast`" v-model="form.fastModel" mono :aria-labelledby="labelId" />
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.apiKeyHeader')" :hint="t('agents.providers.custom.apiKeyHeaderHint')">
          <template #default="{ labelId }">
            <UiSwitch v-model="form.apiKeyHeader" :labelledby="labelId" />
          </template>
        </SettingsRow>
        <SettingsRow v-if="dirty || formError || !setUp" :label="formError ?? (setUp ? t('agents.providers.custom.unsaved') : t('agents.providers.custom.saveFirst'))">
          <template #label><span :class="formError ? 'bad' : 'm-second'" :role="formError ? 'alert' : undefined">{{ formError ?? (setUp ? t('agents.providers.custom.unsaved') : t('agents.providers.custom.saveFirst')) }}</span></template>
          <UiButton v-if="dirty && setUp" variant="ghost" type="button" :disabled="formSaving" @click="resetForm">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton variant="primary" type="submit" :loading="formSaving">{{ t('common.actions.save') }}</UiButton>
        </SettingsRow>
      </SettingsGroup>
    </form>

    <SettingsGroup :title="t('agents.providers.key')">
      <!-- removing the key: the question replaces the key's row -->
      <SettingsRow
        v-if="confirming"
        :label="t('agents.providers.confirmRemove', { name })"
        role="group"
        :aria-label="t('agents.providers.removeKey')"
        @keydown.esc.stop.prevent="confirming = false"
      >
        <UiButton variant="ghost" :disabled="removing" @click="confirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" :loading="removing" @click="removeKey">{{ t('agents.providers.removeKey') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else-if="view === 'missing'" :label="t('agents.providers.needsClaude')">
        <template #hint>
          {{ t('agents.providers.needsClaudeNote') }}
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <UiButton v-if="info.keySet" variant="ghost" @click="askRemove">{{ t('agents.providers.removeKey') }}</UiButton>
        <UiButton variant="primary" @click="ws.openSetup()">{{ t('agents.cli.installMore') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else :label="t('agents.providers.apiKey')">
        <template #hint>
          <template v-if="view === 'unset'">{{ t('agents.providers.custom.endpointFirst') }}</template>
          <template v-else>{{ t('agents.providers.keyNote') }}</template>
          <span v-if="view === 'ready' && isCustom && !ready" class="warn line">{{ t('agents.providers.custom.incomplete') }}</span>
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <template v-if="view === 'ready'">
          <UiStatus tone="good">{{ t('agents.providers.saved') }}</UiStatus>
          <template v-if="!editing">
            <UiButton variant="ghost" @click="openKey">{{ t('agents.providers.replaceKey') }}</UiButton>
            <UiButton variant="ghost" @click="askRemove">{{ t('agents.providers.removeKey') }}</UiButton>
          </template>
        </template>
        <template v-else-if="view === 'nokey'">
          <UiStatus>{{ t('agents.providers.noKey') }}</UiStatus>
          <template v-if="!editing">
            <UiButton v-if="info.keyUrl" variant="ghost" :title="info.keyUrl" @click="openExternal(info.keyUrl)">
              {{ t('agents.providers.getKey') }}
            </UiButton>
            <UiButton :variant="isCustom ? 'secondary' : 'primary'" @click="openKey">{{ t('agents.providers.addKey') }}</UiButton>
          </template>
        </template>
      </SettingsRow>

      <!-- the key, typed once -->
      <SettingsRow v-if="editing && !confirming" stacked :label="t('agents.providers.keyLabel', { name })">
        <template #default="{ labelId }">
          <form class="keyform" @submit.prevent="saveKey" @keydown.esc.stop.prevent="closeKey">
            <div class="keyform__row">
              <UiInput
                :id="`${prefix}-key`"
                ref="keyInput"
                v-model="key"
                type="password"
                :invalid="!!keyError"
                :aria-labelledby="labelId"
                :aria-describedby="keyError ? `${prefix}-key-error` : undefined"
                autocapitalize="off"
                :placeholder="t('agents.providers.keyPlaceholder')"
              />
              <UiButton variant="ghost" type="button" :disabled="saving" @click="closeKey">{{ t('common.actions.cancel') }}</UiButton>
              <UiButton variant="primary" type="submit" :loading="saving">{{ t('common.actions.save') }}</UiButton>
            </div>
            <p v-if="keyError" :id="`${prefix}-key-error`" class="keyform__error bad selectable" role="alert">{{ keyError }}</p>
          </form>
        </template>
      </SettingsRow>

      <!-- how it bills: the balance, or the plan -->
      <template v-if="!isCustom">
        <SettingsRow v-if="info.billing === 'tokens'" :label="t('agents.providers.balance')">
          <template #hint>
            <template v-if="balance">
              <span class="tabular" :class="{ bad: balance.low }">{{ balance.text }}</span>
              <span v-if="balance.low" class="bad line">{{ t('agents.providers.balanceLow') }}</span>
            </template>
            <template v-else>{{ t('agents.providers.perToken') }}</template>
          </template>
          <UiButton v-if="info.manageUrl && view === 'ready'" variant="ghost" :title="info.manageUrl" @click="openExternal(info.manageUrl)">
            {{ t('agents.providers.topUp') }}
          </UiButton>
        </SettingsRow>
        <SettingsRow
          v-else
          :label="t('agents.providers.billing.plan')"
          :hint="site ? t('agents.providers.usageOnSite', { site }) : t('agents.providers.usageElsewhere')"
        >
          <UiButton v-if="info.manageUrl && view === 'ready'" variant="ghost" :title="info.manageUrl" @click="openExternal(info.manageUrl)">
            {{ t('agents.providers.managePlan') }}
          </UiButton>
        </SettingsRow>
      </template>
    </SettingsGroup>

    <!-- remote environments: off until chosen, asked once, said plainly what it means for the key -->
    <SettingsGroup v-if="info.keySet" :title="t('agents.providers.remote.title')">
      <SettingsRow
        v-if="remoteConfirming"
        :label="t('agents.providers.remote.confirm', { name })"
        :hint="t('agents.providers.remote.confirmNote')"
        role="group"
        :aria-label="t('agents.providers.remote.label')"
        @keydown.esc.stop.prevent="remoteConfirming = false"
      >
        <UiButton variant="ghost" :disabled="remoteSaving" @click="remoteConfirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="secondary" :loading="remoteSaving" @click="setRemote(true)">{{ t('agents.providers.remote.turnOn') }}</UiButton>
      </SettingsRow>
      <SettingsRow v-else :label="t('agents.providers.remote.label')">
        <template #hint>
          {{ t('agents.providers.remote.note') }}
          <span v-if="remoteError" class="bad line selectable" role="alert">{{ remoteError }}</span>
        </template>
        <template #default="{ labelId }">
          <UiSwitch :model-value="remoteOn" :labelledby="labelId" @update:model-value="(v: boolean) => (v ? askRemote() : setRemote(false))" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.bad { color: var(--ripe-error-fg); }
.warn { color: var(--ripe-waiting-fg); }
.line { display: block; }
.is-wide { width: 100%; }
.keyform { width: 100%; }
.keyform__row { display: flex; align-items: center; gap: 8px; }
.keyform__row .m-box { flex: 1; min-width: 0; }
.keyform__error { margin: 4px 0 0; font-size: var(--text-xs); line-height: var(--lh-xs); text-wrap: pretty; }
</style>
