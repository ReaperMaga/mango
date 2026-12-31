<script setup lang="ts">
import { Check, ChevronRight } from 'lucide-vue-next'

/**
 * One line of the details. With something in its slot it opens in place; without, it leads somewhere (`press`). Its title
 * wraps, for it is all there is to read.
 */
const props = defineProps<{
  title: string
  /** The line under it, for what matters about it now. */
  note?: string
  tone?: 'is-fail' | 'is-wait'
  /** How much there is behind it, in the chevron's place. */
  count?: number
  /** A word before the chevron. */
  aside?: string
  asideTone?: 'is-fail'
  /** It is proven: a quiet check mark. */
  done?: boolean
  /** The title is a command. */
  code?: boolean
}>()
const emit = defineEmits<{ press: [] }>()
const slots = useSlots()
const { t } = useI18n()
const open = ref(false)
const id = useId()
const folds = computed(() => !!slots.default)
function press() {
  if (folds.value) open.value = !open.value
  else emit('press')
}
</script>

<template>
  <div>
    <button type="button" class="m-row m-row--flat rw" :class="{ 'is-open': open }" :aria-expanded="folds ? open : undefined" :aria-controls="open ? id : undefined" @click="press">
      <span class="m-row__m">
        <component :is="props.code ? 'code' : 'span'" class="rw__t">{{ title }}</component>
        <span v-if="note" class="m-row__s rw__s" :class="tone">{{ note }}</span>
      </span>
      <span class="m-row__e">
        <Check v-if="done" role="img" :aria-label="t('slices.side.proven')" />
        <span v-if="aside" :class="asideTone">{{ aside }}</span>
        <span v-if="count !== undefined && !aside" class="rw__n tabular">{{ count }}</span>
        <ChevronRight v-else class="rw__v" aria-hidden="true" />
      </span>
    </button>
    <div v-if="open" :id="id" class="rw__b"><slot /></div>
  </div>
</template>

<style scoped>
.rw { align-items: start; padding-block: 4px; }
.rw.is-open { color: var(--fg); }
.rw__t { display: block; overflow-wrap: anywhere; text-wrap: pretty; }
.rw__s { overflow: visible; white-space: normal; overflow-wrap: anywhere; }
.rw .m-row__e { height: 20px; }
.rw__n { font-size: var(--text-sm); }
.rw.is-open .rw__v { transform: rotate(90deg); }
/* What is behind it is a level further in. */
.rw__b { padding: 0 0 8px 16px; }
</style>
