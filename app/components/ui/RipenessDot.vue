<script setup lang="ts">
import type { ThreadStatus } from '~/types/chat'

/**
 * Mango's status mark, always in a 16px box so it lines up with icons. A small fruit whose colour and fill say how
 * ripe a chat is: open (and queued, idle, archived) is a hollow gray one, working is half full and breathes, waiting
 * is full and yellow (needs you), failed full and red. Settled leaves the fruit behind: a green disc with a check.
 */
/** `idle`: someone with nothing to do right now (an Orchestrator persona between jobs): hollow and quiet, like archived. */
type DotStatus = ThreadStatus | 'archived' | 'idle'
const props = withDefaults(defineProps<{ status: DotStatus; size?: number; unseen?: boolean }>(), { size: 16, unseen: false })

const { t } = useI18n()
const clipId = useId()
const maskId = useId()
const body = 'M6.6 1.6c2.6.3 4.1 2.6 3.7 5.1-.4 2.4-2.4 3.9-4.6 3.7C3.3 10.2 1.6 8.3 1.8 6c.3-2.6 2.3-4.6 4.8-4.4Z'

const label = computed(() => t(`shell.status.${props.status}`))
</script>

<template>
  <span
    class="ripe"
    :class="[`ripe--${props.status}`, { 'ripe--unseen': props.unseen }]"
    :style="{ '--s': `${props.size}px` }"
    role="img"
    :aria-label="label"
    :title="label"
  >
    <!-- Settling swaps the fruit for the lime disc: the two cross-fade in one grid cell. -->
    <Transition name="ripe-swap">
      <svg v-if="props.status === 'done'" key="done" viewBox="0 0 12 12" aria-hidden="true">
        <defs>
          <mask :id="maskId">
            <rect width="12" height="12" fill="#fff" />
            <path class="ripe__tick" d="M3.6 6.2 5.3 7.9 8.5 4.4" />
          </mask>
        </defs>
        <!-- settled: a full lime disc with the check cut out so the ground shows through -->
        <circle class="ripe__done" cx="6" cy="6" r="5.2" :mask="`url(#${maskId})`" />
      </svg>
      <svg v-else key="fruit" viewBox="0 0 12 12" aria-hidden="true">
        <defs>
          <clipPath :id="clipId">
            <rect class="ripe__level" x="0" y="0" width="12" height="12" />
          </clipPath>
        </defs>
        <!-- mango body: outline always, flesh fills up as the thread ripens -->
        <path class="ripe__skin" :d="body" />
        <path class="ripe__flesh" :d="body" :clip-path="`url(#${clipId})`" />
        <path class="ripe__leaf" d="M6.9 1.9c.3-.9 1.1-1.5 2.2-1.5-.2 1-1 1.6-2.2 1.5Z" />
      </svg>
    </Transition>
  </span>
</template>

<style scoped>
.ripe { position: relative; display: inline-grid; place-items: center; flex: none; width: var(--s); height: var(--s); padding: calc(var(--s) / 16); --c: var(--ripe-idle); --level: 12px; /* y of the fill line: 12 = empty, 0 = full */ }
.ripe svg { display: block; grid-area: 1 / 1; width: 100%; height: 100%; overflow: visible; }
.ripe__skin { fill: none; stroke: var(--c); stroke-width: 1.2; }
.ripe__flesh, .ripe__done { fill: var(--c); }
.ripe__level { transform: translateY(var(--level)); }
.ripe__leaf { fill: var(--c); }
.ripe__tick { fill: none; stroke: black; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.ripe--running { --c: var(--ripe-running); --level: 6px; }
.ripe--running .ripe__level { animation: ripen 1.8s var(--ease-in-out) infinite; }
.ripe--waiting { --c: var(--ripe-waiting); --level: 0px; }
.ripe:is(.ripe--running, .ripe--waiting) .ripe__leaf { fill: var(--leaf); }
.ripe--error { --c: var(--ripe-error); --level: 0px; }
.ripe--done { --c: var(--ripe-done); }
.ripe-swap-enter-active, .ripe-swap-leave-active { transition: opacity var(--dur-med) var(--ease-out); }
.ripe-swap-enter-from, .ripe-swap-leave-to { opacity: 0; }
/* Running: the level rises and settles, like fruit filling out. */
@keyframes ripen { 0%, 100% { transform: translateY(8px); } 50% { transform: translateY(4px); } }
</style>
