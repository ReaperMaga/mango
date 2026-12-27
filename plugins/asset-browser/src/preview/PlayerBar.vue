<script setup lang="ts">
import { computed } from 'vue'
import Icon from '../ui/Icon.vue'
import { useHost } from '../ui/host.ts'
import { formatTime } from '../ui/format.ts'
import type { Player } from './player.ts'
import Scrubber from './Scrubber.vue'
import { strings } from './strings.ts'

/** The bar under a sound or a video. A sound has its waveform to seek in; a video gets a line (`line`). */
const props = defineProps<{ player: Player; mode: 'side' | 'page'; line?: boolean; about?: string }>()
const { IconButton } = useHost().components
// eslint-disable-next-line vue/no-setup-props-reactivity-loss -- made once with its preview
const { playing, time, duration, loop, volume, muted, auto } = props.player

const fine = computed(() => duration.value < 10)
const now = computed(() => formatTime(time.value, fine.value))
const all = computed(() => formatTime(duration.value, fine.value))
const silent = computed(() => muted.value || volume.value === 0)

function toggleMute() {
  // Turned down to nothing: there is nothing to unmute to but full.
  if (volume.value === 0) { volume.value = 1; muted.value = false }
  else muted.value = !muted.value
}
function setVolume(v: number) {
  volume.value = Math.round(v * 100) / 100
  muted.value = false
}
</script>

<template>
  <footer class="ab-foot is-play">
    <component :is="IconButton" :label="playing ? strings.pause : strings.play" shortcut="Space" @click="player.toggle()"><Icon :name="playing ? 'pause' : 'play'" /></component>
    <Scrubber
      v-if="line"
      class="ab-pbar__line"
      :model-value="time"
      :max="duration"
      :step="Math.max(duration / 50, 0.1)"
      :label="strings.position"
      :text="strings.positionOf(now, all)"
      @update:model-value="player.seek"
      @start="player.hold"
      @end="player.release"
    />
    <span class="ab-foot__time tabular">{{ now }} / {{ all }}</span>
    <span v-if="!line || mode === 'page'" class="ab-pbar__about m-cut tabular" :class="{ 'm-grow': !line }" :title="about">{{ mode === 'page' ? about : '' }}</span>
    <component :is="IconButton" :label="strings.loop" :active="loop" @click="loop = !loop"><Icon name="repeat" /></component>
    <component :is="IconButton" :label="strings.playWhenSelected" :active="auto" @click="auto = !auto"><Icon name="mouse-pointer-click" /></component>
    <component :is="IconButton" :label="muted ? strings.unmute : strings.mute" @click="toggleMute"><Icon :name="silent ? 'volume-x' : 'volume-2'" /></component>
    <Scrubber
      v-if="mode === 'page'"
      class="ab-pbar__volume"
      quiet
      :model-value="muted ? 0 : volume"
      :max="1"
      :step="0.05"
      :label="strings.volume"
      :text="`${Math.round((muted ? 0 : volume) * 100)}%`"
      @update:model-value="setVolume"
    />
  </footer>
</template>

<style scoped>
.ab-pbar__line { flex: 1; min-width: 48px; margin-left: 8px; }
.ab-pbar__about { padding-right: 8px; }
.ab-pbar__volume { flex: none; width: 64px; margin: 0 8px 0 4px; }
</style>
