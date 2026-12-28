<script lang="ts">
import {
  AppWindow, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, AudioLines, Bone, Box, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight,
  Cloud, CloudOff, Contrast, Copy, Download, Ellipsis, File, FileText, Film, Folder, FolderDown, FolderInput, FolderOpen, FolderOutput, FolderPlus, FolderSearch, FolderUp,
  Grid2x2, Grid3x3, HardDrive, Image, Info, LayoutGrid, List, ListChecks, ListFilter, Maximize, Maximize2, Minus, MousePointerClick, Package, PackageOpen, Pause,
  Pencil, Play, Plus, Puzzle, RefreshCw, Repeat, Rotate3d, RotateCcw, Search, Settings, Trash2, UserPlus, Users, Volume2, VolumeX, X,
} from 'lucide-vue-next'
import type { Component } from 'vue'

/** The icons the Asset Browser names. The desktop loads the whole library for its plugins; a phone gets only these. */
const ICONS: Record<string, Component> = {
  AppWindow, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, AudioLines, Bone, Box, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight,
  Cloud, CloudOff, Contrast, Copy, Download, Ellipsis, File, FileText, Film, Folder, FolderDown, FolderInput, FolderOpen, FolderOutput, FolderPlus, FolderSearch, FolderUp,
  Grid2x2, Grid3x3, HardDrive, Image, Info, LayoutGrid, List, ListChecks, ListFilter, Maximize, Maximize2, Minus, MousePointerClick, Package, PackageOpen, Pause,
  Pencil, Play, Plus, Puzzle, RefreshCw, Repeat, Rotate3d, RotateCcw, Search, Settings, Trash2, UserPlus, Users, Volume2, VolumeX, X,
}
const pascal = (s: string) => s.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase())
</script>

<script setup lang="ts">
import type { PluginIcon } from '~/plugin-host/types'

/** A plugin's icon by its lucide name (`folder-plus`) or as a component. One that is not listed above shows the puzzle piece, as on the desktop. */
const props = defineProps<{ icon?: PluginIcon | null }>()
const component = computed<Component>(() => {
  const { icon } = props
  if (icon && typeof icon !== 'string') return icon as Component
  const found = icon ? ICONS[pascal(icon)] : undefined
  if (icon && !found && import.meta.dev) console.warn(`No icon ${icon}: add it to shims/plugin-host/ui/PluginIcon.vue`)
  return found ?? Puzzle
})
</script>

<template>
  <component :is="component" aria-hidden="true" />
</template>
