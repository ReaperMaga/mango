<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { checkDetail, runDetail, sliceDetail } from '~/slices/detail'
import { useSlices } from '~/stores/slices'
import { useNow } from '~/utils/time'

/** Beside a run's page: everything about the slice or the check that is chosen there, or about the run itself. */
const props = defineProps<{ run: SliceRun }>()
const slices = useSlices()
const { t } = useSliceWords(() => props.run.projectPath)
const now = useNow(1000)
const asking = computed(() => sliceAsking(props.run))
const chosen = computed(() => slices.selected[props.run.id])
/* What was chosen may be gone from the plan: then the next larger thing is shown. */
const check = computed(() => checkDetail(props.run, chosen.value?.check, asking.value))
const slice = computed(() => (check.value ? null : sliceDetail(props.run, chosen.value?.slice, asking.value)))
const whole = computed(() => (check.value || slice.value ? null : runDetail(props.run)))
const at = computed(() => (check.value ? `check ${check.value.id}` : slice.value ? `slice ${slice.value.id}` : ''))

const body = ref<HTMLElement>()
watch(at, () => { if (body.value) body.value.scrollTop = 0 }, { flush: 'post' })
function back() {
  slices.select(props.run.id, null)
  // What had the keyboard is gone with the details.
  body.value?.focus({ preventScroll: true })
}
function escape(e: KeyboardEvent) {
  if (!at.value || e.defaultPrevented) return
  e.preventDefault()
  e.stopPropagation()
  back()
}
</script>

<template>
  <div class="m-tool" @keydown.esc="escape">
    <div ref="body" class="m-tool__b pn" tabindex="-1">
      <button v-if="at" type="button" class="m-row m-row--end0 pn__back" @click="back"><ArrowLeft aria-hidden="true" /><span>{{ t('slices.side.run') }}</span></button>
      <SlicesPanelCheck v-if="check" :key="at" :run="run" :check="check" :now="now" />
      <SlicesPanelSlice v-else-if="slice" :key="at" :run="run" :slice="slice" :now="now" />
      <SlicesPanelRun v-else-if="whole" :run="run" :detail="whole" :now="now" />
    </div>
  </div>
</template>

<style scoped>
.pn { outline: 0; }
.pn__back { margin-bottom: 8px; }
</style>
