<script setup lang="ts">
import type { SliceRun } from '~/types/slices'
import type { Need } from '~/slices/view'

/** What needs the person, one strip each: what happened, in a sentence, and its one or two ways out. */
const props = defineProps<{ run: SliceRun; needs: Need[]; now: number; /** The first way out is the next step of the page. */ first: boolean }>()
const { t, need, button } = useSliceWords(() => props.run.projectPath)
const { go, open, items } = useSliceActs(() => props.run)
const rows = computed(() => props.needs.map(n => ({ n, ...need(n, props.now) })))
const quiet = computed(() => props.needs.every(n => n.quiet))
/** The one filled button: the first strip's, when that strip asks for something. */
const lead = computed(() => (props.first ? props.needs.find(n => !n.quiet)?.key : undefined))
</script>

<template>
  <ul class="ne" :aria-label="t(quiet ? 'slices.goesOn' : 'slices.needsYou')">
    <li v-for="r in rows" :key="r.n.key" class="ne__r">
      <UiRipenessDot :status="r.n.quiet ? 'idle' : 'waiting'" />
      <div class="ne__m">
        <button v-if="r.n.title && r.n.slice" type="button" class="ne__t m-name" @click="open({ slice: r.n.slice })">{{ r.n.title }}</button>
        <span v-else-if="r.n.title" class="ne__t m-name">{{ r.n.title }}</span>
        <p class="ne__s" :class="{ 'm-second': r.n.title }" :title="r.detail"><SlicesText :said="r.said" /></p>
        <p v-if="r.detail" class="ne__d m-small m-quiet selectable" :title="r.detail">{{ r.detail }}</p>
        <ChatAttachmentList v-if="r.n.pictures.length" class="ne__p" :attachments="r.n.pictures" />
      </div>
      <div class="ne__b">
        <UiButton v-for="(b, i) in r.n.buttons" :key="b.label" size="sm" :variant="i === 0 && r.n.key === lead ? 'primary' : 'secondary'" @click="go(b.does)">{{ button(b) }}</UiButton>
        <OrchestratorMore v-if="r.n.more.length" :items="items(r.n.more)" :label="t('slices.moreFor', { title: r.n.title ?? '' })" />
      </div>
    </li>
  </ul>
</template>

<style scoped>
.ne { margin: 16px 0 0; padding: 0; list-style: none; }
.ne__r { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: start; padding: 12px 24px; }
.ne__r::before { content: ''; position: absolute; top: 0; left: 24px; right: 24px; height: 1px; background: var(--line-soft); }
.ne__r > .ripe { margin-top: 2px; }
.ne__t { display: block; max-width: 100%; text-align: left; overflow-wrap: anywhere; }
button.ne__t:hover { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.ne__s { margin: 0; text-wrap: pretty; overflow-wrap: anywhere; }
.ne__s, .ne__d { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.ne__d { -webkit-line-clamp: 2; margin: 4px 0 0; overflow-wrap: anywhere; }
.ne__p { margin-top: 8px; }
.ne__b { display: flex; align-items: center; gap: 8px; margin-left: 16px; }
.ne__b > .menu:last-child { margin: 0 -6px 0 -4px; }
/* No room beside the sentence: the ways out go under it. */
@container run (max-width: 600px) {
  .ne__r { grid-template-columns: 16px minmax(0, 1fr); }
  .ne__b { grid-column: 2; flex-wrap: wrap; margin: 8px 0 0; }
}
</style>
