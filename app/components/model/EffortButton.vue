<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type UiMenu from '~/components/ui/UiMenu.vue'
import { useEffortLevels } from '~/composables/effortLevels'
import { useWorkspace } from '~/stores/workspace'
import type { AgentId } from '~/types/chat'

/** The effort of a model as quiet text that opens its levels. A model without levels has no button. */
const props = defineProps<{
  where: string | null
  agent: AgentId
  model: string
  effort: string | null
  /** The level alone, where what stands beside it says that it is one. */
  short?: boolean
  /** One line at the menu's foot. */
  note?: string
  /** The action whose key opens it (utils/shortcuts), for its tooltip. */
  shortcut?: string
}>()
const emit = defineEmits<{ pick: [effort: string | null]; chosen: [keys: boolean] }>()

const { t } = useI18n()
const ws = useWorkspace()
const { rows, word, text, short: brief } = useEffortLevels(() => props, effort => emit('pick', effort))
const label = computed(() => t('chat.effort.is', { level: word.value }))
const menu = ref<InstanceType<typeof UiMenu> | null>(null)
defineExpose({ show: () => menu.value?.show(), close: (refocus?: boolean) => menu.value?.close(refocus), isOpen: computed(() => !!menu.value?.isOpen) })
</script>

<template>
  <UiMenu v-if="rows.length" ref="menu" class="eb" :class="{ 'is-short': short }" :items="rows" :width="304" :label="t('chat.effort.title')" :note="note" @chosen="keys => emit('chosen', keys)">
    <template #default="{ toggle, open }">
      <UiButton
        variant="ghost"
        size="sm"
        :title="open ? undefined : shortcut ? ws.withKey(label, shortcut) : label"
        :aria-label="label"
        aria-haspopup="menu"
        :aria-expanded="open"
        @click="toggle"
        @keydown.down.up.prevent="menu?.show()"
      >
        <span class="m-cut eb__text">{{ text }}</span><span class="m-cut eb__word">{{ brief }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
      </UiButton>
    </template>
  </UiMenu>
</template>

<style>
/* Not scoped: what it stands in decides by these two whether there is room for "High effort" or for "High". */
.eb .btn { flex: 0 1 auto; min-width: 0; }
.eb__text { display: var(--effort-text, block); }
.eb__word { display: var(--effort-word, none); }
.eb.is-short { --effort-text: none; --effort-word: block; }
</style>
