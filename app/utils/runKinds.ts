import type { Component } from 'vue'
import { Box, Braces, Code, Coffee, Container, Gem, Hammer, Hash, Layers, Package, SquareTerminal } from 'lucide-vue-next'
import type { RunConfig, RunKind } from '~/types/run'
import { isCompound, type RunGroupKind } from '~/utils/runConfigs'

/** The mark a configuration shows in the picker and the dialog: what kind of tool runs it. */
const ICONS: Record<RunKind, Component> = {
  npm: Package,
  deno: Package,
  cargo: Box,
  go: Code,
  python: Braces,
  make: Hammer,
  just: Hammer,
  compose: Container,
  gradle: Coffee,
  maven: Coffee,
  dotnet: Hash,
  ruby: Gem,
  php: Braces,
  shell: SquareTerminal,
}

export const runKindIcon = (kind: RunKind): Component => ICONS[kind] ?? SquareTerminal

/** A group of the dialog's tree: its kind's mark, or stacked layers for configurations with several commands. */
export const runGroupIcon = (kind: RunGroupKind): Component => (kind === 'compound' ? Layers : runKindIcon(kind))

/** A configuration's own mark: its kind's, or stacked layers when it starts several commands. */
export const runConfigIcon = (c: RunConfig): Component => (isCompound(c) ? Layers : runKindIcon(c.kind))

/** The names the dialog's groups go by: the tools' own names, which no language translates. */
export const RUN_KIND_NAMES: Record<RunKind, string> = {
  npm: 'npm',
  deno: 'Deno',
  cargo: 'Cargo',
  go: 'Go',
  python: 'Python',
  make: 'Make',
  just: 'just',
  compose: 'Docker Compose',
  gradle: 'Gradle',
  maven: 'Maven',
  dotnet: '.NET',
  ruby: 'Ruby',
  php: 'Composer',
  shell: '',
}
