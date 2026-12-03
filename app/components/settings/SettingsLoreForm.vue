<script setup lang="ts">
import type { LoreServer } from '~/types/ipc'
import { loreServerProblem, normalizeLoreServer } from '~/utils/lore'

/**
 * A Lore server's name and address on one line, for adding one (the last row of Settings > Version control >
 * Lore) or changing it under its row. Checks the address as it is typed the way the backend does; the
 * backend's own refusal comes in as `error`.
 */
const props = defineProps<{
  /** The entry being changed; null to add one. */
  server: LoreServer | null
  /** All saved servers, to catch a second entry for one address. */
  list: LoreServer[]
  saving: boolean
  /** What the backend said when saving failed. */
  error: string | null
}>()
const emit = defineEmits<{ save: [name: string, url: string]; cancel: []; edit: [] }>()

const { t } = useI18n()
const name = ref(props.server?.name ?? '')
const url = ref(props.server?.url ?? '')
const touched = ref(false)
const hintId = useId()
const urlInput = ref<HTMLInputElement | null>(null)

const problem = computed(() => loreServerProblem(url.value, props.list, props.server?.id ?? null))
const shown = computed(() => props.error ?? (touched.value ? problem.value : null))

function submit() {
  touched.value = true
  if (problem.value) {
    urlInput.value?.focus()
    return
  }
  emit('save', name.value.trim(), normalizeLoreServer(url.value)!)
}

/** After a save that added one: empty again. */
function reset() {
  name.value = ''
  url.value = ''
  touched.value = false
}
defineExpose({ reset, focus: () => urlInput.value?.focus() })
</script>

<template>
  <form class="lf" novalidate @submit.prevent="submit" @keydown.esc="server && emit('cancel')">
    <div class="lf__line">
      <input
        v-model="name"
        class="lf__input lf__input--name"
        type="text"
        spellcheck="false"
        autocomplete="off"
        maxlength="80"
        :placeholder="t('lore.servers.name')"
        :aria-label="t('lore.servers.name')"
        @input="emit('edit')"
      >
      <input
        ref="urlInput"
        v-model="url"
        class="lf__input lf__input--url"
        :class="{ 'has-error': !!shown }"
        type="text"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
        placeholder="lore://lore.example.com"
        :aria-label="t('lore.servers.url')"
        :aria-describedby="hintId"
        :aria-invalid="!!shown || undefined"
        @input="emit('edit')"
        @blur="url && (touched = true)"
      >
      <span class="lf__actions">
        <UiButton v-if="server" size="sm" variant="ghost" @click="emit('cancel')">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton size="sm" :variant="server ? 'secondary' : 'ghost'" type="submit" :loading="saving">{{ server ? t('lore.servers.save') : t('lore.servers.addAction') }}</UiButton>
      </span>
    </div>
    <p v-if="shown" :id="hintId" class="lf__hint lf__hint--error selectable" role="alert">{{ shown }}</p>
    <p v-else :id="hintId" class="lf__hint">{{ t('lore.servers.urlHint') }}</p>
  </form>
</template>

<style scoped>
.lf { display: grid; gap: 6px; }
.lf__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.lf__input {
  height: 30px;
  min-width: 0;
  padding: 0 10px;
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-sm);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.lf__input--name { flex: 0 1 150px; min-width: 110px; }
.lf__input--url { flex: 0 1 260px; min-width: 180px; font-family: var(--font-mono); font-size: var(--text-xs); }
.lf__input::placeholder { color: var(--fg-faint); }
.lf__input:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line); }
.lf__input:focus-visible { outline: none; }
.lf__input:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.lf__input.has-error { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.lf__actions { margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: var(--space-1); }
.lf__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); line-height: var(--leading-tight); text-wrap: pretty; }
.lf__hint--error { color: var(--ripe-error-fg); }
</style>
