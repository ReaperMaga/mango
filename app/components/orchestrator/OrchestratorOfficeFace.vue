<script setup lang="ts">
import type { OfficeAgent } from '~/utils/officeLayout'

/** The same helmet and accessories as at the desk, without needing a WebGL context. */
defineProps<{ agent: OfficeAgent }>()
</script>

<template>
  <svg viewBox="0 0 40 40" :color="'#' + agent.color.toString(16).padStart(6, '0')" aria-hidden="true">
    <rect x="1" y="17" width="38" height="11" rx="4" :fill="agent.style === 1 ? '#647595' : 'currentColor'" />
    <rect x="4" y="9" width="32" height="26" rx="9" fill="currentColor" />
    <path d="M4 24q0 8 9 8h14q9 0 9-8v2q0 9-9 9H13q-9 0-9-9" opacity=".24" />
    <rect x="7" y="14" width="26" height="17" rx="6.5" fill="#101a30" />
    <path d="M14 21v4m12-4v4" stroke="#adffff" stroke-width="3" stroke-linecap="round" />
    <g v-if="agent.style === 0">
      <path d="M20 11V5" stroke="#8993a5" stroke-width="2.5" />
      <circle cx="20" cy="5" r="3" fill="currentColor" />
      <circle cx="19" cy="4" r="1" fill="#ffffdd" />
    </g>
    <g v-else-if="agent.style === 1">
      <path d="M4 20a16 14 0 0 1 32 0" fill="none" stroke="#687995" stroke-width="3" />
      <path d="M36 22q0 8-7 8" stroke="#8794ad" stroke-width="2" fill="none" />
      <rect x="25" y="28" width="6" height="4" rx="2" fill="#536382" />
    </g>
    <g v-else-if="agent.style === 2">
      <path d="M6 17 7 4q.6-2 2-1l9 8h4l9-8q1.4-1 2 1l1 13" fill="currentColor" />
      <path d="m9 12 .4-5 5.2 4m16.4 1-.4-5-5.2 4" fill="#ffb5c5" />
    </g>
    <g v-else-if="agent.style === 3">
      <rect x="18" y="4" width="4" height="4" rx="1.5" fill="#fff" />
      <path d="M5 15Q7 6 20 6T35 15" fill="currentColor" />
      <path d="M16 12h8" stroke="#68213a" opacity=".6" stroke-width="2" stroke-linecap="round" />
    </g>
    <g v-else-if="agent.style === 4">
      <path d="M20 11q-1-8 9-9 0 8-9 9" fill="#a5ef66" />
      <path d="M20 11q0-7-9-7 0 8 9 7" fill="#66cd6c" />
    </g>
    <g v-else fill="none" stroke="#ffcd6b" stroke-width="1.4">
      <circle cx="14" cy="23" r="4.7" /><circle cx="26" cy="23" r="4.7" />
      <path d="M18 22h4M10 22H6m24 0h4" />
    </g>
  </svg>
</template>
