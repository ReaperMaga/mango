<script setup lang="ts">
/**
 * A slider over a few whole steps: a native `input type="range"`, so arrow keys, Page Up/Down, Home and End work and
 * screen readers get the value as words (`valueText`). The track fills with the accent up to the thumb; nothing else
 * is coloured, so a higher value never reads as an alarm. No tick marks: the value is written beside it by its user.
 */
const props = withDefaults(defineProps<{
  modelValue: number
  min?: number
  max?: number
  step?: number
  /** The value in words, for assistive tech (`aria-valuetext`). */
  valueText?: string
  label?: string
  labelledby?: string
  describedby?: string
  disabled?: boolean
}>(), { min: 0, max: 100, step: 1 })
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const fill = computed(() => `${((props.modelValue - props.min) / Math.max(1, props.max - props.min)) * 100}%`)
</script>

<template>
  <input
    class="slider"
    type="range"
    :min="min"
    :max="max"
    :step="step"
    :value="modelValue"
    :disabled="disabled"
    :aria-label="labelledby ? undefined : label"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
    :aria-valuetext="valueText"
    :style="{ '--fill': fill }"
    @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
  >
</template>

<style scoped>
/* A 4px pill track on the active wash, the part up to the thumb in the accent fill; a 14px thumb on the raised ground. */
.slider {
  --track: 4px;
  --thumb: 14px;
  width: 100%;
  height: 20px;
  margin: 0;
  background: transparent;
  appearance: none;
  -webkit-appearance: none;
  cursor: pointer;
}
.slider:disabled { opacity: 0.55; cursor: default; }
.slider::-webkit-slider-runnable-track {
  height: var(--track);
  border-radius: var(--radius-pill);
  background: linear-gradient(to right, var(--accent) var(--fill), var(--bg-active) var(--fill));
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.slider::-moz-range-track {
  height: var(--track);
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.slider::-moz-range-progress { height: var(--track); border-radius: var(--radius-pill); background: var(--accent); }
.slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: var(--thumb);
  height: var(--thumb);
  margin-top: calc((var(--track) - var(--thumb)) / 2);
  border-radius: 50%;
  /* The raised ground ringed in the accent, set off from the track by a gap of the surface it sits on: it reads
     against the filled track and the empty one alike, in both themes. */
  background: var(--bg-raised);
  border: 2px solid var(--accent);
  box-shadow: 0 0 0 2px var(--bg-island);
  transition: border-color var(--dur-fast) var(--ease-out);
}
.slider::-moz-range-thumb {
  width: var(--thumb);
  height: var(--thumb);
  border-radius: 50%;
  background: var(--bg-raised);
  border: 2px solid var(--accent);
  box-shadow: 0 0 0 2px var(--bg-island);
}
.slider:hover:not(:disabled)::-webkit-slider-thumb { border-color: var(--accent-strong); }
.slider:hover:not(:disabled)::-moz-range-thumb { border-color: var(--accent-strong); }
.slider:focus { outline: none; }
.slider:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--bg-island), 0 0 0 4px var(--focus-ring); }
.slider:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--bg-island), 0 0 0 4px var(--focus-ring); }
</style>
