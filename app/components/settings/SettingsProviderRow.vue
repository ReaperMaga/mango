<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'
import type { ProviderInfo } from '~/types/ipc'
import { openExternal } from '~/composables/useBackend'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { customDraft, customFromDraft, providerReady, siteOf } from '~/utils/providers'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsStatus from './SettingsStatus.vue'
import SettingsSwitch from './SettingsSwitch.vue'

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
const keyInput = ref<HTMLInputElement | null>(null)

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
            <input :id="`${prefix}-name`" v-model="form.name" class="input wide" :aria-labelledby="labelId" autocomplete="off" spellcheck="false" :placeholder="t('agents.providers.custom.namePlaceholder')">
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.baseUrl')" :hint="t('agents.providers.custom.baseUrlHint')">
          <template #default="{ labelId }">
            <input :id="`${prefix}-url`" v-model="form.baseUrl" class="input wide mono" :aria-labelledby="labelId" autocomplete="off" spellcheck="false" inputmode="url" placeholder="https://api.example.com/anthropic">
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.models')" :hint="t('agents.providers.custom.modelsHint')">
          <template #default="{ labelId }">
            <textarea :id="`${prefix}-models`" v-model="form.models" class="input wide models mono" :aria-labelledby="labelId" rows="3" autocomplete="off" spellcheck="false" />
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.fastModel')" :hint="t('agents.providers.custom.fastModelHint')">
          <template #default="{ labelId }">
            <input :id="`${prefix}-fast`" v-model="form.fastModel" class="input wide mono" :aria-labelledby="labelId" autocomplete="off" spellcheck="false">
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.providers.custom.apiKeyHeader')" :hint="t('agents.providers.custom.apiKeyHeaderHint')">
          <template #default="{ labelId }">
            <SettingsSwitch v-model="form.apiKeyHeader" :labelledby="labelId" />
          </template>
        </SettingsRow>
        <div v-if="dirty || formError || !setUp" class="formbar">
          <p class="formbar__text" :class="{ bad: formError }" :role="formError ? 'alert' : undefined">
            {{ formError ?? (setUp ? t('agents.providers.custom.unsaved') : t('agents.providers.custom.saveFirst')) }}
          </p>
          <UiButton v-if="dirty && setUp" variant="ghost" size="sm" type="button" :disabled="formSaving" @click="resetForm">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton variant="primary" size="sm" type="submit" :loading="formSaving">{{ t('common.actions.save') }}</UiButton>
        </div>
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
        <UiButton variant="ghost" size="sm" :disabled="removing" @click="confirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="removing" @click="removeKey">{{ t('agents.providers.removeKey') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else-if="view === 'missing'" :label="t('agents.providers.needsClaude')">
        <template #hint>
          {{ t('agents.providers.needsClaudeNote') }}
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <UiButton v-if="info.keySet" variant="ghost" size="sm" @click="askRemove">{{ t('agents.providers.removeKey') }}</UiButton>
        <UiButton variant="primary" size="sm" @click="ws.openSetup()">{{ t('agents.cli.installMore') }}</UiButton>
      </SettingsRow>

      <SettingsRow v-else :label="t('agents.providers.apiKey')">
        <template #hint>
          <template v-if="view === 'unset'">{{ t('agents.providers.custom.endpointFirst') }}</template>
          <template v-else>{{ t('agents.providers.keyNote') }}</template>
          <span v-if="view === 'ready' && isCustom && !ready" class="warn line">{{ t('agents.providers.custom.incomplete') }}</span>
          <span v-if="actionError" class="bad line selectable" role="alert">{{ actionError }}</span>
        </template>
        <template v-if="view === 'ready'">
          <SettingsStatus tone="good">{{ t('agents.providers.saved') }}</SettingsStatus>
          <template v-if="!editing">
            <UiButton variant="ghost" size="sm" @click="openKey">{{ t('agents.providers.replaceKey') }}</UiButton>
            <UiButton variant="ghost" size="sm" @click="askRemove">{{ t('agents.providers.removeKey') }}</UiButton>
          </template>
        </template>
        <template v-else-if="view === 'nokey'">
          <SettingsStatus>{{ t('agents.providers.noKey') }}</SettingsStatus>
          <template v-if="!editing">
            <UiButton v-if="info.keyUrl" variant="ghost" size="sm" :title="info.keyUrl" @click="openExternal(info.keyUrl)">
              {{ t('agents.providers.getKey') }}<ExternalLink aria-hidden="true" />
            </UiButton>
            <UiButton :variant="isCustom ? 'secondary' : 'primary'" size="sm" @click="openKey">{{ t('agents.providers.addKey') }}</UiButton>
          </template>
        </template>
      </SettingsRow>

      <!-- the key, typed once -->
      <SettingsRow v-if="editing && !confirming" stacked :label="t('agents.providers.keyLabel', { name })">
        <template #default="{ labelId }">
          <form class="keyform" @submit.prevent="saveKey" @keydown.esc.stop.prevent="closeKey">
            <div class="keyform__row">
              <input
                :id="`${prefix}-key`"
                ref="keyInput"
                v-model="key"
                class="input"
                type="password"
                :aria-labelledby="labelId"
                :aria-invalid="!!keyError || undefined"
                :aria-describedby="keyError ? `${prefix}-key-error` : undefined"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                :placeholder="t('agents.providers.keyPlaceholder')"
              >
              <UiButton variant="ghost" size="sm" type="button" :disabled="saving" @click="closeKey">{{ t('common.actions.cancel') }}</UiButton>
              <UiButton variant="primary" size="sm" type="submit" :loading="saving">{{ t('common.actions.save') }}</UiButton>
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
          <UiButton v-if="info.manageUrl && view === 'ready'" variant="ghost" size="sm" :title="info.manageUrl" @click="openExternal(info.manageUrl)">
            {{ t('agents.providers.topUp') }}<ExternalLink aria-hidden="true" />
          </UiButton>
        </SettingsRow>
        <SettingsRow
          v-else
          :label="t('agents.providers.billing.plan')"
          :hint="site ? t('agents.providers.usageOnSite', { site }) : t('agents.providers.usageElsewhere')"
        >
          <UiButton v-if="info.manageUrl && view === 'ready'" variant="ghost" size="sm" :title="info.manageUrl" @click="openExternal(info.manageUrl)">
            {{ t('agents.providers.managePlan') }}<ExternalLink aria-hidden="true" />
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
        <UiButton variant="ghost" size="sm" :disabled="remoteSaving" @click="remoteConfirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="secondary" size="sm" :loading="remoteSaving" @click="setRemote(true)">{{ t('agents.providers.remote.turnOn') }}</UiButton>
      </SettingsRow>
      <SettingsRow v-else :label="t('agents.providers.remote.label')">
        <template #hint>
          {{ t('agents.providers.remote.note') }}
          <span v-if="remoteError" class="bad line selectable" role="alert">{{ remoteError }}</span>
        </template>
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="remoteOn" :labelledby="labelId" @update:model-value="(v: boolean) => (v ? askRemote() : setRemote(false))" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.endpoint { margin-bottom: var(--space-6); }
.bad, .formbar__text.bad { color: var(--ripe-error-fg); }
.warn { color: var(--ripe-waiting-fg); }
.line { display: block; }
.input.mono { font-family: var(--font-mono); font-size: var(--text-xs); }
/* An input: a well a step below the card, as UiField draws it. */
.input {
  height: 32px;
  padding: 0 10px;
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-sm);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.input::placeholder { color: var(--fg-faint); }
.input:hover:not(:disabled):not(:focus) { box-shadow: inset 0 0 0 1px var(--line); }
.input:focus-visible { outline: none; }
.input:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.input[aria-invalid='true'] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.wide { width: 280px; max-width: 100%; }
.input.models { height: auto; min-height: 32px; padding: 6px var(--space-3); resize: vertical; line-height: var(--leading-tight); }

.formbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: 48px;
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
}
.formbar__text { flex: 1 1 200px; margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }

.keyform { width: 100%; }
.keyform__row { display: flex; align-items: center; gap: var(--space-2); }
.keyform__row .input { flex: 1; min-width: 0; }
.keyform__error { margin: var(--space-1) 0 0; font-size: var(--text-xs); text-wrap: pretty; }
:deep(.btn svg) { width: 12px; height: 12px; }
</style>
