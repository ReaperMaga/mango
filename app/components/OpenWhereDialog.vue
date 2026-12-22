<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'

/**
 * "Open project: this window or a new one?" (`ws.chooseWhere`), asked when the user opens a project
 * in a window that already holds others. Enter opens it here, Escape cancels. "Remember my choice"
 * stops the question; Settings > General brings it back.
 */
const { t } = useI18n()
const ws = useWorkspace()
const remember = ref(false)
const here = ref<{ $el: HTMLElement } | null>(null)

watch(() => ws.openWhere, async (ask) => {
  if (!ask) return
  remember.value = false
  // After UiDialog's own focus (which would land on the checkbox): the default answer.
  await nextTick()
  await nextTick()
  here.value?.$el.focus()
})

function answer(choice: 'this' | 'new' | null) {
  ws.answerWhere(choice, remember.value)
}

/** Enter anywhere but on another button opens it here. */
function onEnter(e: KeyboardEvent) {
  if ((e.target as HTMLElement | null)?.closest('button')) return
  e.preventDefault()
  answer('this')
}
</script>

<template>
  <UiDialog :open="!!ws.openWhere" :title="t('shell.openWhere.title')" :width="440" @close="answer(null)">
    <i18n-t keypath="shell.openWhere.body" tag="p" class="ow__body" scope="global">
      <template #name><b class="m-name">{{ ws.openWhere?.name }}</b></template>
    </i18n-t>
    <div @keydown.enter="onEnter">
      <UiCheckbox v-model="remember" :label="t('shell.openWhere.remember')" :hint="t('shell.openWhere.hint')" />
    </div>
    <template #footer>
      <UiButton variant="ghost" @click="answer(null)">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton @click="answer('new')">{{ t('shell.project.newWindow') }}</UiButton>
      <UiButton ref="here" variant="primary" @click="answer('this')">{{ t('shell.openWhere.thisWindow') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.ow__body { color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
.ow__body b { color: var(--fg); }
</style>
