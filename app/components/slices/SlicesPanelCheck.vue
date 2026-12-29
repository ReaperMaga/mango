<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import type { CheckDetail } from '~/slices/detail'
import { plain } from '~/slices/words'

/** One thing that must be true: whether it is, and how that is known. */
const props = defineProps<{ run: SliceRun; check: CheckDetail; now: number }>()
const { t, proof, trouble, hollow, result, row, button } = useSliceWords(() => props.run.projectPath)
const { go, open } = useSliceActs(() => props.run)
/** What its last run was on, when that was not what landed. */
const on = computed(() => (props.check.on === 'slice' ? t('slices.side.onSlice', { title: props.check.slice!.title }) : props.check.on === 'before' ? t('slices.side.before') : ''))
</script>

<template>
  <div class="pc">
    <header class="pc__h">
      <UiRipenessDot :status="check.row.dot" aria-hidden="true" />
      <h2 class="pc__t selectable">{{ check.text }}</h2>
      <p class="pc__s" :class="{ 'is-fail': check.row.dot === 'error', 'is-wait': check.row.proof.code === 'accepted' }"><SlicesText :said="proof(check.row, now)" /></p>
      <p v-if="check.already" class="pc__s">{{ t('slices.side.already') }}</p>
      <p v-if="check.trouble" class="pc__s is-wait">{{ trouble(check.trouble) }}</p>
      <p v-if="check.hollow" class="pc__s"><SlicesText :said="hollow(check.hollow)" /></p>
    </header>
    <ChatAttachmentList v-if="check.pictures.length" class="pc__p" :attachments="check.pictures" />
    <div v-if="check.buttons.length" class="m-acts pc__a"><UiButton v-for="b in check.buttons" :key="b.label" size="sm" @click="go(b.does)">{{ button(b) }}</UiButton></div>

    <SlicesPanelPart v-if="check.command" :title="t('slices.side.command')">
      <div class="pc__c">
        <code class="selectable">{{ check.command }}</code>
        <p v-if="check.run" class="m-small m-second">{{ [result({ run: check.run }, now), on].filter(Boolean).join(', ') }}</p>
        <SlicesOutput v-if="check.run" :run="check.run" />
        <p v-if="check.planned" class="m-small m-quiet">{{ t('slices.side.agreed') }} <code class="selectable">{{ check.planned }}</code></p>
      </div>
    </SlicesPanelPart>
    <SlicesPanelPart v-if="check.slices.length" :title="t('slices.side.makes')">
      <button v-for="s in check.slices" :key="s.id" type="button" class="m-row is-two m-row--end0" @click="open({ slice: s.id })">
        <UiRipenessDot :status="s.dot" aria-hidden="true" />
        <span class="m-row__m"><span class="m-cut pc__n" :title="s.title">{{ s.title }}</span><span class="m-row__s tabular">{{ plain(row(s, now)) }}</span></span>
      </button>
    </SlicesPanelPart>
  </div>
</template>

<style scoped>
.pc { padding-bottom: 16px; }
.pc__h { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: 8px; align-items: start; padding: 0 8px; }
.pc__h > .ripe { margin-top: 3px; }
.pc__t { margin: 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); overflow-wrap: anywhere; text-wrap: pretty; }
.pc__s { grid-column: 2; margin: 0; overflow-wrap: anywhere; }
.pc__s:not(.is-fail, .is-wait) { color: var(--fg-muted); }
.pc__p { padding: 12px 8px 0 32px; }
.pc__a { flex-wrap: wrap; padding: 12px 8px 0 32px; }
.pc__c { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 4px 8px; }
.pc__c p { margin: 0; overflow-wrap: anywhere; }
.pc__c code { overflow-wrap: anywhere; }
.pc__n { display: block; color: var(--fg); }
</style>
