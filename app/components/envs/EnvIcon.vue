<script setup lang="ts">
import type { Component } from 'vue'
import {
  Box, Coffee, Container, Database, GitBranch, Github, Gitlab, Globe, HardDrive, Hexagon, KeyRound, Layers, Monitor, MonitorPlay, Network,
} from 'lucide-vue-next'
import type { EnvComponentId } from '~/types/ipc'
import type { ServerStep } from '~/utils/envProgress'

/** The mark of a tool in an environment, or of a part of setting a server up; an agent has its vendor's own. */
const props = defineProps<{ id: EnvComponentId | ServerStep }>()

const ICONS: Partial<Record<EnvComponentId | ServerStep, Component>> = {
  base: Box, node: Hexagon, java: Coffee, gh: Github, glab: Gitlab, lore: GitBranch, 'lore-server': Database, chromium: Globe,
  desktop: Monitor, 'gpu-desktop': MonitorPlay, docker: Container, tailscale: Network, incus: Layers, network: HardDrive, access: KeyRound,
}
const agent = computed(() => (props.id === 'claude' || props.id === 'codex' || props.id === 'opencode' ? props.id : null))
</script>

<template>
  <UiAgentIcon v-if="agent" :agent="agent" />
  <svg v-else-if="id === 'unity'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5zM3.5 7.25L12 12l8.5-4.75M12 12v9.5" />
  </svg>
  <component :is="ICONS[id]" v-else aria-hidden="true" />
</template>
