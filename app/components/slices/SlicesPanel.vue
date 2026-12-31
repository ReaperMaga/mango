<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import { checkDetail, runDetail, sliceDetail } from '~/slices/detail'
import { useNow } from '~/utils/time'

/** Beside a run's page: what was opened there (a slice, a check, what happened), else the run itself. */
const props = defineProps<{ run: SliceRun }>()
const { t } = useSliceWords(() => props.run.projectPath)
const { page, open, close, openSlice, step } = useSliceActs(() => props.run)
const now = useNow(1000)
const asking = computed(() => sliceAsking(props.run))
/* What was opened may be gone from the plan: then the whole run is shown. */
const check = computed(() => (step.value.startsWith('check:') ? checkDetail(props.run, step.value.slice('check:'.length), asking.value) : null))
const slice = computed(() => (check.value ? null : sliceDetail(props.run, step.value, asking.value)))
const whole = computed(() => (check.value || slice.value ? null : runDetail(props.run)))
const at = computed(() => (check.value || slice.value || step.value === 'events' ? step.value : 'run'))

/** A check opens on top of the slice that is open, or of the whole run: the way back, named after where it leads. */
const under = computed(() => {
  if (!check.value) return null
  const s = props.run.slices.find(x => x.id === openSlice.value)
  return s ? { step: s.id, title: s.title } : { step: 'run', title: t('slices.side.run') }
})

const body = ref<HTMLElement>()
/** How far down each was read and what had the keyboard in it, for the way back. */
const read = new Map<string, { top: number; focus: HTMLElement | null }>()
let returning = false
let had = false
watch(at, (_, was) => {
  const focus = document.activeElement
  had = !!body.value?.contains(focus)
  read.set(was, { top: body.value?.scrollTop ?? 0, focus: had ? focus as HTMLElement : null })
}, { flush: 'pre' })
watch(at, (is) => {
  const place = returning ? read.get(is) : undefined
  returning = false
  if (!body.value) return
  body.value.scrollTop = place?.top ?? 0
  // What had the keyboard is gone with what was there before.
  if (had) (place?.focus?.isConnected ? place.focus : body.value).focus({ preventScroll: true })
}, { flush: 'post' })
function back() {
  if (!under.value) return
  returning = true
  open(under.value.step)
}
/** As on the page: back from a check, then the slice is shut, and the box has the keyboard. */
function escape(e: KeyboardEvent) {
  if (e.defaultPrevented) return
  if (under.value) back()
  else if (openSlice.value) {
    page.value.focus = true
    close()
  } else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <div class="m-tool" @keydown.esc="escape">
    <div ref="body" class="m-tool__b pn" :class="{ 'is-back': under }" tabindex="-1">
      <button v-if="under" type="button" class="m-row m-row--end0 pn__back" @click="back"><ArrowLeft aria-hidden="true" /><span class="m-cut" :title="under.title">{{ under.title }}</span></button>
      <!-- What was opened in one stays open while another is looked at. -->
      <KeepAlive :max="8">
        <SlicesPanelCheck v-if="check" :key="at" :run="run" :check="check" :now="now" />
        <SlicesPanelSlice v-else-if="slice" :key="at" :run="run" :slice="slice" :now="now" />
        <SlicesPanelEvents v-else-if="whole && at === 'events'" key="events" :run="run" :events="whole.events" :now="now" />
        <SlicesPanelRun v-else-if="whole" key="run" :run="run" :detail="whole" :now="now" />
      </KeepAlive>
    </div>
  </div>
</template>

<style scoped>
.pn { padding-block: 16px; outline: 0; }
.pn.is-back { padding-top: 8px; }
.pn__back { margin-bottom: 8px; }
</style>
