<script setup lang="ts">
import { Bell } from 'lucide-vue-next'
import { useWorkspace, type NotifyPrefs } from '~/stores/workspace'
import { sendTestNotification } from '~/composables/notify'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSwitch from './SettingsSwitch.vue'

const { t } = useI18n()

/** Settings > Notifications: which moments of a chat Mango tells you about, and how. */
const ws = useWorkspace()
const prefs = computed<NotifyPrefs>(() => ws.notify)

function set<K extends keyof NotifyPrefs>(key: K, value: NotifyPrefs[K]) {
  prefs.value[key] = value
  ws.persist()
}

/** With notifications off, the rest is shown dimmed and can't be changed. */
const off = computed(() => !prefs.value.enabled)

const testing = ref(false)
const result = ref<{ ok: boolean; text: string } | null>(null)

async function test() {
  testing.value = true
  result.value = null
  try {
    await sendTestNotification(prefs.value.sound)
    result.value = { ok: true, text: t('notifications.testSent') }
  } catch (e) {
    const text = e instanceof Error ? e.message : typeof e === 'string' ? e : t('notifications.testFailed')
    result.value = {
      ok: false,
      // A page in a Mango browser tab has no access to Mango's commands (that is by design).
      text: /not allowed by ACL/i.test(text)
        ? t('notifications.testInTab')
        : text,
    }
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <SettingsSection :title="t('settings.nav.notifications')" :description="t('notifications.description')">
    <SettingsGroup>
      <SettingsRow :label="t('notifications.enabled')" :hint="t('notifications.enabledHint')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.enabled" :labelledby="labelId" @update:model-value="v => set('enabled', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('notifications.when')">
      <SettingsRow :label="t('notifications.needsYou')" :hint="t('notifications.needsYouHint')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.needsYou" :labelledby="labelId" @update:model-value="v => set('needsYou', v)" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('notifications.done')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.done" :labelledby="labelId" @update:model-value="v => set('done', v)" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('notifications.failed')" :hint="t('notifications.failedHint')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.failed" :labelledby="labelId" @update:model-value="v => set('failed', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('notifications.how')">
      <template #actions>
        <UiButton size="sm" variant="ghost" :loading="testing" :disabled="off" @click="test"><Bell aria-hidden="true" />{{ t('notifications.testSend') }}</UiButton>
      </template>
      <SettingsRow :label="t('notifications.backgroundOnly')" :hint="t('notifications.backgroundOnlyHint')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.backgroundOnly" :labelledby="labelId" @update:model-value="v => set('backgroundOnly', v)" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('notifications.preview')" :hint="t('notifications.previewHint')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.preview" :labelledby="labelId" @update:model-value="v => set('preview', v)" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('notifications.sound')" :disabled="off" :inert="off || undefined">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="prefs.sound" :labelledby="labelId" @update:model-value="v => set('sound', v)" />
        </template>
      </SettingsRow>
      <template v-if="result" #note>
        <span :class="{ 'is-error': !result.ok }" :role="result.ok ? 'status' : 'alert'">{{ result.text }}</span>
      </template>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.is-error { color: var(--ripe-error-fg); }
</style>
