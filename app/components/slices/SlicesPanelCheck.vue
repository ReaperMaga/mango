<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import type { CheckDetail } from '~/slices/detail'

/** One thing that must be true: whether it is, and how that is known. */
const props = defineProps<{ run: SliceRun; check: CheckDetail; now: number }>()
const { t, proof, trouble, hollow, result, button } = useSliceWords(() => props.run.projectPath)
const { go, open } = useSliceActs(() => props.run)
const tone = computed(() => (props.check.row.dot === 'error' ? 'is-fail' : props.check.row.proof.code === 'accepted' ? 'is-wait' : undefined))
/** What its last run was on, when that was not what is done: then its result is another one than how it stands. */
const ran = computed(() => {
  const { run: last, on, slice, row } = props.check
  if (!last || !on || on === 'landed' || row.proof.code === 'failed') return ''
  return `${result({ run: last }, props.now)}, ${on === 'slice' ? t('slices.side.onSlice', { title: slice!.title }) : t('slices.side.before')}`
})
/** That it is right, or gets fixed, is what the box asks. */
const buttons = computed(() => props.check.buttons.filter(b => b.does.do === 'write'))
</script>

<template>
  <div>
    <SlicesPanelHead :title="check.text" :dot="check.row.dot">
      <p :class="tone"><SlicesText :said="proof(check.row, now)" /></p>
      <p v-if="check.already">{{ t('slices.side.already') }}</p>
      <p v-if="check.trouble" class="is-wait">{{ trouble(check.trouble) }}</p>
      <p v-if="check.hollow"><SlicesText :said="hollow(check.hollow)" /></p>
    </SlicesPanelHead>
    <ChatAttachmentList v-if="check.pictures.length" class="pc__p" :attachments="check.pictures" />
    <div v-if="buttons.length" class="m-acts pc__a"><UiButton v-for="b in buttons" :key="b.label" size="sm" @click="go(b.does)">{{ button(b) }}</UiButton></div>

    <SlicesPanelPart v-if="check.command" :title="t('slices.side.command')">
      <div class="pc__c">
        <code class="selectable">{{ check.command }}</code>
        <p v-if="ran" class="m-small m-second">{{ ran }}</p>
        <SlicesOutput v-if="check.run" :run="check.run" />
        <p v-if="check.planned" class="m-small m-quiet">{{ t('slices.side.agreed') }} <code class="selectable">{{ check.planned }}</code></p>
      </div>
    </SlicesPanelPart>
    <SlicesPanelPart v-if="check.slices.length" :title="t('slices.side.makes')">
      <button v-for="s in check.slices" :key="s.id" type="button" class="m-row pc__r" @click="open(s.id)"><UiRipenessDot :status="s.dot" /><span class="pc__n">{{ s.title }}</span><span class="m-row__e"><ChevronRight aria-hidden="true" /></span></button>
    </SlicesPanelPart>
  </div>
</template>

<style scoped>
.pc__p, .pc__a { padding: 12px 8px 0 32px; }
.pc__c { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 4px 8px; }
.pc__c p { margin: 0; overflow-wrap: anywhere; }
.pc__c code { overflow-wrap: anywhere; }
.pc__r { align-items: start; padding-block: 4px; }
.pc__r > .ripe { margin-top: 2px; }
.pc__r > .m-row__e { height: 20px; }
.pc__n { overflow-wrap: anywhere; text-wrap: pretty; }
</style>
