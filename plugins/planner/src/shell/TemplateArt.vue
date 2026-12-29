<script setup lang="ts">
import { useId } from 'vue'
import type { TemplateId } from '../templates.ts'

/** Each miniature uses one of Mango's schemes, including its light theme. */
const schemes = { blank: 'mango', tasks: 'purple', bugs: 'red', notes: 'teal' }
defineProps<{ kind: 'blank' | Exclude<TemplateId, 'empty'> }>()
const dots = useId()
</script>

<template>
  <svg class="art" :data-scheme="schemes[kind]"
       viewBox="0 0 220 132" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <pattern :id="dots" width="10" height="10" patternUnits="userSpaceOnUse">
      <circle cx="5" cy="5" r=".8" fill="var(--accent-ink)" opacity=".29"/>
    </pattern>
    <rect width="220" height="132" :fill="'url(#'+dots+')'"/>
    <g class="drawing">
      <g v-if="kind==='blank'" transform="rotate(-9 110 75)">
        <path class="back" d="M66 143V35q0-7 7-7h78q7 0 7 7v108" transform="rotate(18 110 80)"/>
        <path class="paper" d="M58 149V28q0-7 7-7h66l23 24v104"/>
        <path class="back" d="M131 21v17q0 7 7 7h16z"/>
        <path d="M75 48h34" stroke="var(--accent)" stroke-width="5"/>
        <path class="rule" d="M75 65h61m-61 11h49m-49 11h34m-34 11h27"/>
        <g transform="translate(165 48) rotate(44)">
          <path class="solid" d="M0 0q0-4 4-4h6q4 0 4 4v57L7 71 0 57z"/>
          <path d="M0 7h14M0 56h14M7 56V8" stroke="var(--accent-fg)" opacity=".7"/>
        </g>
      </g>
      <g v-if="kind==='tasks'" transform="translate(0 1)">
        <rect x="28" y="26" width="164" height="125" rx="8" class="paper"/>
        <g v-for="(n,i) in [3,2,2]" :key="i" :transform="'translate('+(39+i*51)+',38)'">
          <circle cx="3" cy="3" r="3" :fill="['var(--fg-subtle)','var(--accent)','var(--ripe-done)'][i]"/>
          <path class="rule" d="M12 3h20"/>
          <g v-for="j in n" :key="j" :transform="'translate(0 '+(15+(j-1)*35)+')'">
            <rect width="40" height="28" rx="4" class="back"/>
            <path d="M7 9h25m-25 5h16" class="rule"/>
            <path d="M7 21h7" :stroke="i===2?'var(--ripe-done)':'var(--accent)'" stroke-width="3"/>
          </g>
        </g>
        <g transform="translate(82 61) rotate(-8)">
          <rect width="55" height="36" rx="5" class="solid"/>
          <path d="M8 10h38M8 17h27m-27 9h10" stroke="var(--accent-fg)" stroke-width="3" opacity=".65"/>
        </g>
        <path d="m122 79 9 23 4-9 10-4Z" fill="var(--fg)" stroke="var(--bg-canvas)" stroke-width="2"/>
      </g>
      <g v-if="kind==='bugs'">
        <rect x="38" y="31" width="144" height="119" rx="8" class="paper"/>
        <path d="M38 51h144" stroke="var(--edge)"/>
        <circle v-for="i in 3" :key="i" :cx="43+7*i" cy="41" r="2" fill="var(--accent)"/>
        <g v-for="(n,i) in [44,31,53,39]" :key="n" :transform="'translate(53 '+(65+i*20)+')'">
          <circle r="4" :stroke="i%2?'var(--accent)':'var(--fg-subtle)'" stroke-width="1.5"/>
          <path class="rule" :d="'M14 0h'+n"/>
          <rect x="90" y="-3" width="22" height="6" rx="3" fill="var(--accent)" :opacity="i===1?1:.4"/>
        </g>
        <g transform="translate(149 57) rotate(13)">
          <circle r="25" class="solid"/>
          <g stroke="var(--accent-fg)" stroke-width="2.4">
            <rect x="-8" y="-7" width="16" height="19" rx="8"/>
            <path d="M-5-6a5 5 0 0 1 10 0M-3-10l-3-4m9 4 3-4M-8 2h-6m22 0h6M-7-3l-6-4m20 4 6-4M8 6l5 4M-8 6l-5 4M0 3v9"/>
          </g>
        </g>
      </g>
      <g v-if="kind==='notes'" transform="rotate(9 120 80)">
        <rect x="46" y="33" width="99" height="125" class="back" rx="7" transform="rotate(-22 100 90)"/>
        <rect x="64" y="22" width="101" height="128" class="paper" rx="7"/>
        <path d="M82 23v108" stroke="var(--edge)"/>
        <path v-for="i in 6" :key="i" :d="'M58 '+(24+i*15)+'h13'" stroke="var(--accent)" stroke-width="4"/>
        <path class="solid" d="M132 22h17v37l-8.5-6-8.5 6z"/>
        <path d="M96 53h21" stroke="var(--accent)" stroke-width="5"/>
        <path class="rule" d="M96 70h52M96 81h47M96 92h50M96 103h27"/>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.art {
  --edge: color-mix(in oklab, var(--accent) 62%, var(--bg-canvas));
  --paper: color-mix(in oklab, var(--accent) 10%, var(--bg-raised));
  --wash: color-mix(in oklab, var(--accent) 23%, var(--bg-canvas));
  background: var(--wash);
  width: 100%; display: block; border-radius: var(--radius-lg);
}
.paper, .back, .solid { stroke: var(--edge); stroke-width: 1.25; fill: var(--paper); }
.back { fill: var(--wash); }
.solid { fill: var(--accent); stroke: var(--accent); }
.rule { stroke: var(--accent-ink); stroke-width: 3; opacity: .43; }
.drawing { transition: transform var(--dur-med) var(--ease-out); }
@media (prefers-reduced-motion: no-preference) {
  .drawing { transform: translateY(var(--template-lift, 0)); }
}
</style>
