<script setup lang="ts">
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { parsePluginSource } from '~/utils/pluginSource'

/**
 * A repository link, with the branch and folder it may name on their own (Add plugin, Add repository).
 * Under it stands what the link is read as; what is wrong with it shows once it was tried (`tried`).
 */
const props = defineProps<{ disabled?: boolean; tried?: boolean; folderHint: string; placeholder: string; folderPlaceholder: string }>()
const link = defineModel<string>('link', { required: true })
const branch = defineModel<string>('branch', { required: true })
const folder = defineModel<string>('folder', { required: true })

const { t } = useI18n()
const id = useId()
const more = ref(false)
const parsed = computed(() => parsePluginSource(link.value, { ref: branch.value, subpath: folder.value }))
const error = computed(() => (props.tried && !parsed.value.ok ? parsed.value.error : null))
const code = { mono: true, spellcheck: 'false', autocomplete: 'off' } as const
</script>

<template>
  <UiField :label="t('plugins.add.link')" :for="id" :error="error">
    <UiInput :id="id" v-model="link" v-bind="code" :placeholder="placeholder" :disabled="disabled" />
    <template v-if="!parsed.ok" #hint>
      <template v-if="!parsed.empty">{{ parsed.error }}</template>
      <i18n-t v-else keypath="plugins.add.hint" scope="global">
        <template #ssh><code>git@host:owner/repo.git</code></template>
        <template #suffix><code>#branch:folder</code></template>
      </i18n-t>
    </template>
  </UiField>

  <dl v-if="parsed.ok" class="psrc__read" :aria-label="t('plugins.add.readAs')">
    <div class="m-kv"><dt>{{ t('plugins.add.repository') }}</dt><dd :title="parsed.repo">{{ parsed.repo }}</dd></div>
    <div class="m-kv"><dt>{{ t('plugins.branchOrTag') }}</dt><dd>{{ parsed.source.ref ?? t('plugins.add.defaultBranch') }}</dd></div>
    <div class="m-kv"><dt>{{ t('plugins.folder') }}</dt><dd>{{ parsed.source.subpath ?? t('plugins.add.everyPlugin') }}</dd></div>
  </dl>

  <UiButton size="sm" variant="ghost" class="psrc__more" :aria-expanded="more" @click="more = !more">
    <component :is="more ? ChevronDown : ChevronRight" />{{ t('plugins.add.more') }}
  </UiButton>
  <div v-if="more" class="psrc__two">
    <UiField :label="t('plugins.add.ref')" :for="`${id}-b`" :hint="t('plugins.add.refHint')">
      <UiInput :id="`${id}-b`" v-model="branch" v-bind="code" placeholder="main" :disabled="disabled" />
    </UiField>
    <UiField :label="t('plugins.folder')" :for="`${id}-f`" :hint="folderHint">
      <UiInput :id="`${id}-f`" v-model="folder" v-bind="code" :placeholder="folderPlaceholder" :disabled="disabled" />
    </UiField>
  </div>
</template>

<style scoped>
.psrc__read { display: grid; margin: 0 -8px; }
.psrc__read dd { margin: 0; }
.psrc__more { justify-self: start; margin: 0 -8px; }
.psrc__two { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; }
</style>
