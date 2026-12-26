<script setup lang="ts">
import type { NewAccount } from '@/composables/useNewAccount'

/** Name and handle of a new account. The handle is for good, and says so. */
defineProps<{ account: NewAccount }>()
const { t } = useI18n()
</script>

<template>
  <UiField :label="t('dashboard.fields.name')" for="name" :hint="t('dashboard.fields.nameHint')" :error="account.nameError">
    <UiInput id="name" v-model.trim="account.name" autocomplete="name" maxlength="64" :invalid="!!account.nameError" />
  </UiField>
  <UiField :label="t('dashboard.fields.handle')" for="handle" :hint="t('dashboard.fields.handleHint')" :error="account.handleError">
    <UiInput id="handle" v-model.trim="account.handle" autocomplete="username" autocapitalize="none" maxlength="32" :invalid="!!account.handleError" @input="account.own = true" />
  </UiField>
</template>
