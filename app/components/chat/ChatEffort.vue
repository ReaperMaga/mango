<script setup lang="ts">
import { EFFORT_LABELS } from '~/types/chat'

/**
 * Reasoning effort as a slider: one stop per level the model accepts, lowest on the
 * left. "Default" leaves it to the CLI; the slider then shows the CLI's own level
 * (when it says), and moving it picks a level explicitly. Only a placeholder
 * position (the CLI never said) is drawn in a muted tone.
 * The body of the composer's effort menu (ChatRunMenu), on its `.pop` surface: the line
 * at the bottom explains the level under the pointer, else the one chosen.
 */
const props = defineProps<{
  efforts: string[]
  /** null: the CLI's default */
  modelValue: string | null
  /** The level the CLI uses by default, when known. */
  fallback?: string
  agentName: string
}>()
const emit = defineEmits<{
  'update:modelValue': [effort: string | null]
  /** The narrowest the menu can be with every level's name on one line, padding included. */
  measured: [width: number]
}>()

const { t, locale } = useI18n()
const root = ref<HTMLElement | null>(null)
const range = ref<HTMLInputElement | null>(null)
const track = ref<HTMLElement | null>(null)

const THUMB = 14
/** The least space between two neighbouring level names under the stops. */
const TICK_GAP = 6
const last = computed(() => Math.max(1, props.efforts.length - 1))
const isDefault = computed(() => !props.modelValue)
/** Default with no level from the CLI: the thumb is only a placeholder. */
const isUnknown = computed(() => isDefault.value && !props.efforts.includes(props.fallback ?? ''))
/** Where the thumb sits: the chosen level, else the CLI's default, else the middle. */
const index = computed(() => {
  const at = props.efforts.indexOf(props.modelValue ?? props.fallback ?? '')
  return at >= 0 ? at : Math.floor(last.value / 2)
})
const fraction = computed(() => index.value / last.value)

const effortLabel = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)
const valueText = computed(() => {
  if (!isDefault.value) return effortLabel(props.modelValue!)
  return props.fallback ? t('chat.effort.defaultLevel', { level: effortLabel(props.fallback).toLowerCase() }) : t('chat.effort.default')
})

/** The level under the pointer on the track (null: the pointer is elsewhere). */
const hovered = ref<number | null>(null)
function onTrackMove(e: PointerEvent) {
  const r = range.value?.getBoundingClientRect()
  if (!r || r.width <= THUMB) return
  const f = (e.clientX - r.left - THUMB / 2) / (r.width - THUMB)
  hovered.value = Math.max(0, Math.min(props.efforts.length - 1, Math.round(f * last.value)))
}

const detail = computed(() => {
  const level = hovered.value != null ? props.efforts[hovered.value] : props.modelValue
  if (level) return { title: effortLabel(level), text: EFFORT_LABELS[level] ? t(`chat.effort.hints.${level}`) : '' }
  return {
    title: valueText.value,
    text: props.fallback ? t('chat.effort.usual', { agent: props.agentName }) : t('chat.effort.configured', { agent: props.agentName }),
  }
})

function set(i: number) {
  const level = props.efforts[i]
  if (level && level !== props.modelValue) emit('update:modelValue', level)
}
const onInput = (e: Event) => set(Number((e.target as HTMLInputElement).value))

/**
 * The width the menu needs for every level's name to sit on its stop without touching its
 * neighbour. Measured from the rendered names (they depend on the language), then handed to
 * the menu, which sizes itself to it.
 */
function measuredWidth(): number {
  const pop = root.value?.parentElement
  const el = track.value
  if (!pop || !el) return 0
  // The names are positioned inside the tick row: its width is the distance the stops span.
  const row = el.querySelector<HTMLElement>('.ef__ticks')
  if (!row) return 0
  const ticks = Array.from(row.querySelectorAll<HTMLElement>('.ef__tick'))
  if (ticks.length < 2) return 0
  const width = (i: number) => ticks[i]?.offsetWidth ?? 0
  let spacing = 0
  for (let i = 0; i < ticks.length - 1; i++) {
    const a = width(i)
    const b = width(i + 1)
    // The first and last names hang from the row's ends, not from a stop's centre.
    const edge = i === 0 ? a : i === ticks.length - 2 ? b : 0
    spacing = Math.max(spacing, (a + b) / 2 + TICK_GAP + Math.max(0, (edge - THUMB) / 2))
  }
  return Math.ceil(pop.offsetWidth - row.offsetWidth + THUMB + (ticks.length - 1) * spacing)
}

let measured = -1
function reportWidth() {
  const width = measuredWidth()
  if (!width || width === measured) return
  measured = width
  emit('measured', width)
}

onMounted(() => {
  reportWidth()
  // The names are measured in the interface face: look again once it has loaded.
  document.fonts?.ready.then(reportWidth).catch(() => {})
})
watch([() => props.efforts.join('\u0000'), locale], async () => {
  await nextTick()
  measured = -1
  reportWidth()
})

defineExpose({ focus: () => range.value?.focus({ preventScroll: true }) })
</script>

<template>
  <div
    ref="root"
    class="ef"
    :class="{ 'is-unknown': isUnknown }"
    role="group"
    :aria-label="t('chat.effort.reasoning')"
    :style="{ '--f': fraction, '--thumb': `${THUMB}px` }"
  >
    <div class="pop-head ef__head">
      <span>{{ t('chat.effort.title') }}</span>
      <span class="ef__value" aria-live="polite">{{ valueText }}</span>
    </div>
    <div ref="track" class="ef__track" @pointermove="onTrackMove" @pointerleave="hovered = null">
      <input
        ref="range"
        class="ef__range"
        type="range"
        min="0"
        :max="efforts.length - 1"
        step="1"
        :value="index"
        :aria-valuetext="valueText"
        :aria-label="t('chat.effort.level')"
        @input="onInput"
      >
      <div class="ef__ticks">
        <button
          v-for="(level, i) in efforts"
          :key="level"
          type="button"
          tabindex="-1"
          class="ef__tick"
          :class="{ 'is-on': !isDefault && i === index, 'is-first': i === 0, 'is-last': i === efforts.length - 1 }"
          :style="{ '--at': i / last }"
          @click="set(i)"
        >
          {{ effortLabel(level) }}
        </button>
      </div>
    </div>
    <div class="pop-detail ef__detail">
      <span class="ef__hint"><b>{{ detail.title }}</b><template v-if="detail.text"> · {{ detail.text }}</template></span>
      <button
        type="button"
        class="ef__default"
        :aria-pressed="isDefault"
        :title="t('chat.effort.letDecide', { agent: agentName })"
        @click="emit('update:modelValue', null)"
      >
        {{ t('chat.effort.default') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.ef {
  --fill: var(--accent);
  display: flex;
  flex-direction: column;
}
.ef.is-unknown { --fill: var(--fg-faint); }
.ef__head { justify-content: space-between; }
.ef__value { font-weight: 500; color: var(--fg-muted); }
.ef:not(.is-unknown) .ef__value { color: var(--accent-ink); }

.ef__track { padding: var(--space-1) var(--space-2) var(--space-2); }
.ef__range {
  -webkit-appearance: none;
  appearance: none;
  display: block;
  width: 100%;
  height: 20px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.ef__range:focus-visible { outline: none; }
/* Filled up to the thumb's centre, which travels between half a thumb from either end. */
.ef__range::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: var(--radius-pill);
  background: linear-gradient(
    to right,
    var(--fill) 0 calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--f)),
    var(--line-strong) calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--f)) 100%
  );
}
.ef__range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: var(--thumb);
  height: var(--thumb);
  margin-top: calc((4px - var(--thumb)) / 2);
  border-radius: 50%;
  background: var(--fill);
  border: 2px solid var(--bg-raised);
  box-shadow: 0 0 0 1px var(--fill), 0 1px 3px rgb(0 0 0 / 0.25);
  transition: transform var(--dur-fast) var(--ease-out);
}
.ef__range:active::-webkit-slider-thumb { transform: scale(1.12); }
.ef__range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 1px var(--fill), 0 0 0 4px var(--focus-ring); }
.ef__range::-moz-range-track { height: 4px; border-radius: var(--radius-pill); background: var(--line-strong); }
.ef__range::-moz-range-progress { height: 4px; border-radius: var(--radius-pill); background: var(--fill); }
.ef__range::-moz-range-thumb { width: var(--thumb); height: var(--thumb); border-radius: 50%; background: var(--fill); border: 2px solid var(--bg-raised); }

.ef__ticks { position: relative; height: 18px; margin-top: 2px; }
.ef__tick {
  position: absolute;
  top: 0;
  left: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--at));
  transform: translateX(-50%);
  padding: 0 2px;
  border-radius: var(--radius-xs);
  font-size: var(--text-2xs);
  white-space: nowrap;
  color: var(--fg-subtle);
  transition: color var(--dur-fast) var(--ease-out);
}
.ef__tick.is-first { left: 0; transform: none; }
.ef__tick.is-last { left: auto; right: 0; transform: none; }
.ef__tick:hover { color: var(--fg); }
.ef__tick.is-on { color: var(--accent-ink); font-weight: 560; }

.ef__detail { display: flex; align-items: center; gap: var(--space-2); }
/* Two lines' room whatever it says, so the menu never changes size under the pointer. */
.ef__hint {
  flex: 1;
  min-width: 0;
  height: 3em;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}
.ef__default {
  flex: none;
  height: 22px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.ef__default:hover { background: var(--bg-hover); color: var(--fg); }
.ef__default[aria-pressed='true'] { background: var(--bg-active); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line-strong); }
.ef__default:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }

@media (prefers-reduced-motion: reduce) {
  .ef__range::-webkit-slider-thumb, .ef__tick, .ef__default { transition: none; }
}
</style>
