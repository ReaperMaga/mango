<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, ExternalLink } from 'lucide-vue-next'
import type { ProviderInfo } from '~/types/ipc'
import { openExternal } from '~/composables/useBackend'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { balanceText, customDraft, customFromDraft, providerReady } from '~/utils/providers'

/**
 * One Anthropic-compatible provider in Settings > Agents: how it bills, whether its key is saved, and the
 * actions that change that. The key is typed into a password field, sent to the backend once (it goes to
 * the OS keychain) and dropped from the page right after; nothing here ever reads it back. The custom
 * provider also sets up its endpoint and models here.
 */
const props = defineProps<{
  info: ProviderInfo
  /** Claude Code is what a provider runs: null while unknown. */
  claudeInstalled: boolean | null
}>()

const { t } = useI18n()
const ws = useWorkspace()
const providers = useProviders()

const id = computed(() => props.info.id)
const isCustom = computed(() => id.value === 'custom')
const name = computed(() => (isCustom.value && props.info.custom?.name) || props.info.name)
const setUp = computed(() => !isCustom.value || !!props.info.custom)
const ready = computed(() => providerReady(props.info))
const billing = computed(() => t(`agents.providers.billing.${props.info.billing}`))
const prefix = computed(() => `provider-${id.value}`)

type View = 'missing' | 'unset' | 'nokey' | 'ready'
const view = computed<View>(() => {
  if (props.claudeInstalled === false) return 'missing'
  if (!setUp.value) return 'unset'
  return props.info.keySet ? 'ready' : 'nokey'
})

/* ---------- the balance (DeepSeek) ---------- */

const balance = ref<{ text: string; low: boolean } | null>(null)
async function readBalance() {
  balance.value = null
  if (props.info.billing !== 'tokens' || !props.info.keySet || isCustom.value) return
  try {
    const b = await providers.balance(id.value)
    const text = balanceText(b)
    balance.value = text ? { text, low: b?.available === false } : null
  } catch { /* no balance shown: the provider did not answer */ }
}
watch(() => props.info.keySet, () => void readBalance(), { immediate: true })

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

/* ---------- removing the key ---------- */

const confirming = ref(false)
const removing = ref(false)
const actionError = ref<string | null>(null)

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

/* ---------- the custom endpoint ---------- */

const form = ref<ReturnType<typeof customDraft> | null>(null)
const formSaving = ref(false)
const formError = ref<string | null>(null)

function openForm() {
  formError.value = null
  form.value = customDraft(props.info.custom)
}
async function saveForm() {
  if (!form.value || formSaving.value) return
  formSaving.value = true
  formError.value = null
  try {
    await providers.saveCustom(customFromDraft(form.value))
    form.value = null
    // A new custom provider still needs its key: ask for it right away.
    if (!props.info.keySet) void openKey()
  } catch (err) {
    formError.value = err instanceof Error ? err.message : String(err)
  } finally {
    formSaving.value = false
  }
}

const manageLabel = computed(() => (props.info.billing === 'tokens' ? t('agents.providers.topUp') : t('agents.providers.managePlan')))
</script>

<template>
  <li class="prov" :class="`prov--${view}`">
    <div class="prov__head">
      <span class="prov__lead" aria-hidden="true"><UiAgentIcon :agent="info.id" class="prov__mark" /></span>
      <h4 class="prov__name">{{ name }}</h4>
      <span v-if="!isCustom" class="prov__billing">{{ billing }}</span>
      <code v-if="isCustom && info.custom" class="prov__url selectable" :title="info.custom.baseUrl">{{ info.custom.baseUrl }}</code>
      <span class="prov__grow" />
      <span v-if="balance" class="prov__balance tabular" :class="{ 'is-low': balance.low }">{{ balance.text }}</span>
    </div>

    <!-- removing the key: the question replaces the status line -->
    <div
      v-if="confirming"
      class="prov__state prov__state--confirm"
      role="group"
      :aria-label="t('agents.providers.removeKey')"
      @keydown.esc.stop.prevent="confirming = false"
    >
      <span class="prov__lead" aria-hidden="true"><CircleAlert class="prov__icon prov__icon--warn" /></span>
      <span class="prov__more prov__more--strong">{{ t('agents.providers.confirmRemove', { name }) }}</span>
      <span class="prov__actions">
        <UiButton variant="ghost" size="sm" :disabled="removing" @click="confirming = false">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" size="sm" :loading="removing" @click="removeKey">{{ t('agents.providers.removeKey') }}</UiButton>
      </span>
    </div>

    <div v-else class="prov__state">
      <span class="prov__says" role="status">
        <template v-if="view === 'missing'">
          <span class="prov__lead" aria-hidden="true"><CircleDashed class="prov__icon prov__icon--idle" /></span>
          <span class="prov__word">{{ t('agents.providers.needsClaude') }}</span>
          <span class="prov__more">{{ t('agents.providers.needsClaudeNote') }}</span>
        </template>
        <template v-else-if="view === 'unset'">
          <span class="prov__lead" aria-hidden="true"><CircleDashed class="prov__icon prov__icon--idle" /></span>
          <span class="prov__word">{{ t('agents.providers.notSetUp') }}</span>
          <span class="prov__more">{{ t('agents.providers.custom.note') }}</span>
        </template>
        <template v-else-if="view === 'ready'">
          <span class="prov__lead" aria-hidden="true"><CircleCheck class="prov__icon prov__icon--ok" /></span>
          <span class="prov__word prov__word--ok">{{ t('agents.providers.keySaved') }}</span>
          <span v-if="isCustom && !ready" class="prov__more">{{ t('agents.providers.custom.incomplete') }}</span>
        </template>
        <template v-else>
          <span class="prov__lead" aria-hidden="true"><CircleDashed class="prov__icon prov__icon--idle" /></span>
          <span class="prov__word">{{ t('agents.providers.noKey') }}</span>
        </template>
      </span>

      <span v-if="!editing && !form" class="prov__actions">
        <template v-if="view === 'missing'">
          <UiButton v-if="info.keySet" variant="ghost" size="sm" @click="actionError = null; confirming = true">{{ t('agents.providers.removeKey') }}</UiButton>
          <UiButton size="sm" @click="ws.openSetup()">{{ t('agents.cli.installMore') }}</UiButton>
        </template>
        <template v-else-if="view === 'unset'">
          <UiButton size="sm" @click="openForm">{{ t('agents.providers.custom.setUp') }}</UiButton>
        </template>
        <template v-else>
          <UiButton v-if="info.manageUrl && view === 'ready'" variant="ghost" size="sm" :title="info.manageUrl" @click="openExternal(info.manageUrl)">
            {{ manageLabel }}<ExternalLink aria-hidden="true" />
          </UiButton>
          <UiButton v-if="info.keyUrl && view === 'nokey'" variant="ghost" size="sm" :title="info.keyUrl" @click="openExternal(info.keyUrl)">
            {{ t('agents.providers.getKey') }}<ExternalLink aria-hidden="true" />
          </UiButton>
          <UiButton v-if="isCustom" variant="ghost" size="sm" @click="openForm">{{ t('common.actions.edit') }}</UiButton>
          <template v-if="view === 'ready'">
            <UiButton variant="ghost" size="sm" @click="openKey">{{ t('agents.providers.replaceKey') }}</UiButton>
            <UiButton variant="ghost" size="sm" @click="actionError = null; confirming = true">{{ t('agents.providers.removeKey') }}</UiButton>
          </template>
          <UiButton v-else size="sm" @click="openKey">{{ t('agents.providers.addKey') }}</UiButton>
        </template>
      </span>
    </div>

    <p v-if="actionError" class="prov__error selectable" role="alert">{{ actionError }}</p>

    <!-- the key, typed once -->
    <form v-if="editing" class="prov__key" @submit.prevent="saveKey" @keydown.esc.stop.prevent="closeKey">
      <UiField
        :label="t('agents.providers.keyLabel', { name })"
        :for="`${prefix}-key`"
        :error="keyError"
        :hint="t('agents.providers.keyNote')"
      >
        <div class="prov__keyrow">
          <input
            :id="`${prefix}-key`"
            ref="keyInput"
            v-model="key"
            class="input"
            type="password"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="t('agents.providers.keyPlaceholder')"
          >
          <UiButton variant="ghost" size="sm" type="button" :disabled="saving" @click="closeKey">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton size="sm" type="submit" :loading="saving">{{ t('common.actions.save') }}</UiButton>
        </div>
      </UiField>
    </form>

    <!-- the custom endpoint -->
    <form v-if="form" class="prov__form" @submit.prevent="saveForm" @keydown.esc.stop.prevent="form = null">
      <div class="prov__grid">
        <UiField :label="t('agents.providers.custom.name')" :for="`${prefix}-name`">
          <input :id="`${prefix}-name`" v-model="form.name" class="input" autocomplete="off" spellcheck="false" :placeholder="t('agents.providers.custom.namePlaceholder')">
        </UiField>
        <UiField :label="t('agents.providers.custom.baseUrl')" :for="`${prefix}-url`" :hint="t('agents.providers.custom.baseUrlHint')">
          <input :id="`${prefix}-url`" v-model="form.baseUrl" class="input mono" autocomplete="off" spellcheck="false" inputmode="url" placeholder="https://api.example.com/anthropic">
        </UiField>
        <UiField :label="t('agents.providers.custom.models')" :for="`${prefix}-models`" :hint="t('agents.providers.custom.modelsHint')">
          <textarea :id="`${prefix}-models`" v-model="form.models" class="input prov__models mono" rows="3" autocomplete="off" spellcheck="false" />
        </UiField>
        <UiField :label="t('agents.providers.custom.fastModel')" :for="`${prefix}-fast`" :hint="t('agents.providers.custom.fastModelHint')">
          <input :id="`${prefix}-fast`" v-model="form.fastModel" class="input mono" autocomplete="off" spellcheck="false">
        </UiField>
      </div>
      <label class="prov__opt">
        <input v-model="form.apiKeyHeader" type="checkbox" class="prov__check">
        <span class="prov__opt-text">
          <span class="prov__opt-name">{{ t('agents.providers.custom.apiKeyHeader') }}</span>
          <span class="prov__opt-desc">{{ t('agents.providers.custom.apiKeyHeaderHint') }}</span>
        </span>
      </label>
      <p v-if="formError" class="prov__error prov__error--form selectable" role="alert">{{ formError }}</p>
      <div class="prov__formactions">
        <UiButton variant="ghost" size="sm" type="button" :disabled="formSaving" @click="form = null">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton size="sm" type="submit" :loading="formSaving">{{ t('common.actions.save') }}</UiButton>
      </div>
    </form>
  </li>
</template>

<style scoped>
.prov {
  padding: var(--space-3) 0;
  border-top: 1px solid var(--line-soft);
}
.prov:last-child { border-bottom: 1px solid var(--line-soft); }

.prov__lead {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 14px;
  height: 14px;
}
.prov__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  min-width: 0;
}
.prov__mark { width: 14px; height: 14px; color: var(--fg-muted); }
.prov--missing .prov__mark { opacity: 0.45; }
.prov__name {
  margin: 0;
  flex: none;
  font-size: var(--text-md);
  font-weight: 600;
  letter-spacing: -0.005em;
  color: var(--fg);
}
.prov__billing { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }
.prov__url {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-xs);
  color: var(--fg-faint);
}
.prov__grow { flex: 1; }
.prov__balance { flex: none; font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.prov__balance.is-low { color: var(--ripe-error-fg); }

.prov__state {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 30px;
  min-width: 0;
  font-size: var(--text-sm);
}
.prov__state--confirm { padding: 2px 0; }
.prov__says { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-2); }
.prov__icon { width: 14px; height: 14px; stroke-width: 1.85; }
.prov__icon--ok { color: var(--ripe-queued); }
.prov__icon--warn { color: var(--ripe-waiting); }
.prov__icon--idle { color: var(--ripe-idle); }
.prov__word { flex: none; font-weight: 560; color: var(--fg-muted); }
.prov__word--ok { color: var(--ripe-queued-fg); }
.prov__more {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
}
.prov__more--strong { color: var(--fg); white-space: normal; text-wrap: pretty; }
.prov__actions {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  margin-left: auto;
  padding-left: var(--space-2);
}
.prov__actions :deep(.btn svg) { width: 12px; height: 12px; }

.prov__error {
  margin: var(--space-1) 0 0 22px;
  font-size: var(--text-xs);
  color: var(--ripe-error-fg);
  text-wrap: pretty;
}
.prov__error--form { margin: 0; }

/* Inline forms line up with the status text (lead 14px + gap). */
.prov__key,
.prov__form { margin: var(--space-2) 0 var(--space-1) 22px; }
.prov__keyrow { display: flex; align-items: center; gap: var(--space-2); }
.prov__keyrow .input { flex: 1; min-width: 0; }

.prov__form { display: grid; gap: var(--space-3); }
.prov__grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3) var(--space-4); align-items: start; }
.prov__grid :deep(.field + .field) { margin-top: 0; }
.prov__models { height: auto; min-height: 32px; padding: 6px var(--space-3); resize: vertical; line-height: var(--leading-tight); }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); }

.prov__opt { display: flex; align-items: flex-start; gap: var(--space-2); cursor: pointer; }
.prov__opt-text { display: grid; gap: 1px; }
.prov__opt-name { font-size: var(--text-sm); color: var(--fg); }
.prov__opt-desc { font-size: var(--text-xs); color: var(--fg-subtle); }
.prov__check {
  appearance: none;
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
  background: var(--bg-inset);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  cursor: inherit;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.prov__check::after {
  content: '';
  width: 7px;
  height: 4px;
  margin-top: -2px;
  border: solid var(--accent-fg);
  border-width: 0 0 1.75px 1.75px;
  rotate: -45deg;
  opacity: 0;
}
.prov__check:checked { background: var(--accent); border-color: var(--accent); }
.prov__check:checked::after { opacity: 1; }
.prov__check:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.prov__formactions { display: flex; justify-content: flex-end; gap: var(--space-1); }

@media (max-width: 900px) {
  .prov__grid { grid-template-columns: 1fr; }
}
</style>
