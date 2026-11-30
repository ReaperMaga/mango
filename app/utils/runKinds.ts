import type { Component } from 'vue'
import { Box, Braces, Code, Coffee, Container, Gem, Hammer, Hash, Package, SquareTerminal } from 'lucide-vue-next'
import type { RunKind } from '~/types/run'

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
