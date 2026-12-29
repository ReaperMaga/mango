<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { CommandRun } from '~/types/slices'
import type { Dot } from '~/slices/view'

/**
 * How something went that a command decides: a sentence (or the command itself) and its result. The command, the one that
 * was planned, and what it printed fold out.
 */
const props = defineProps<{ dot: Dot; says: string; command: string; text?: string; planned?: string; run?: CommandRun}>()
const { t } = useI18n()
const open = ref(false)
const tone = computed(() => ({ error: 'is-fail', waiting: 'is-wait' } as Partial<Record<Dot, string>>)[props.dot])
</script>

<template>
  <div>
    <button type="button" class="m-row is-two" :aria-expanded="open" @click="open = !open">
      <UiRipenessDot :status="dot" aria-hidden="true" />
      <span class="m-row__m"><span v-if="text" class="pr__t">{{ text }}</span><code v-else class="pr__c m-cut">{{ command }}</code><span class="m-row__s pr__s" :class="tone">{{ says }}</span></span>
      <span class="m-row__e"><ChevronRight class="pr__v" :class="{ 'is-open': open }" aria-hidden="true" /></span>
    </button>
    <div v-if="open" class="pr__b">
      <code class="pr__cmd selectable">{{ command }}</code>
      <p v-if="planned" class="m-small m-quiet">{{ t('slices.side.agreed') }} <code class="pr__cmd selectable">{{ planned }}</code></p>
      <SlicesOutput v-if="run" :run="run" />
    </div>
  </div>
</template>

<style scoped>
.pr__t { display: block; color: var(--fg); overflow-wrap: anywhere; text-wrap: pretty; }
.pr__c { display: block; }
.pr__s { white-space: normal; overflow-wrap: anywhere; }
.m-row__e > .pr__v { width: 14px; height: 14px; }
.pr__v.is-open { transform: rotate(90deg); }
.pr__b { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 0 8px 12px 32px; }
.pr__b p { margin: 0; overflow-wrap: anywhere; }
.pr__cmd { overflow-wrap: anywhere; }
</style>
