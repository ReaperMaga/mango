<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import { ENV_COMPONENTS, effectiveComponents, envComponentName, envDefaultVersion } from '~/stores/environments'
import type { EnvComponentId, EnvVersions } from '~/types/ipc'
import EnvVersionPicker from './EnvVersionPicker.vue'

/**
 * The components to install, as ticks: ticking one ticks what it needs (and that can't be unticked on
 * its own), and Node.js and Java get a version to pick. Shared by a new environment and a new machine,
 * so both install from the same catalogue. `notes` adds a line to a component's description, and
 * `descriptions` replaces one (a machine's Lore server is not the one behind Incus). `machine` offers
 * what only a single machine can have (the GPU desktop); the two desktops are either-or.
 */
const props = defineProps<{
  legend: string
  notes?: Partial<Record<EnvComponentId, string>>
  descriptions?: Partial<Record<EnvComponentId, string>>
  machine?: boolean
}>()
const picked = defineModel<Set<EnvComponentId>>('picked', { required: true })
const versions = defineModel<EnvVersions>('versions', { required: true })

const { t } = useI18n()

const shown = computed(() => ENV_COMPONENTS.filter(c => props.machine || !c.machineOnly))
const effective = computed(() => new Set(effectiveComponents(picked.value)))

/** The ticked component that needs this one, if any (then it can't be unticked on its own). */
function neededBy(id: EnvComponentId): string | null {
  for (const c of ENV_COMPONENTS) {
    if (c.id !== id && effective.value.has(c.id) && c.requires.includes(id)) return envComponentName(c.id)
  }
  return null
}

function toggle(id: EnvComponentId) {
  const next = new Set(picked.value)
  if (next.has(id)) next.delete(id)
  else {
    next.add(id)
    // The two desktops share their ports: ticking one unticks the other.
    const other = ENV_COMPONENTS.find(c => c.id === id)?.excludes
    if (other) next.delete(other)
  }
  picked.value = next
}

function setVersion(id: EnvComponentId, v: string | null) {
  const next = { ...versions.value }
  if (v) next[id] = v
  else delete next[id]
  versions.value = next
}
const versionLabel = (id: EnvComponentId) => versions.value[id] ?? envDefaultVersion(id)
</script>

<template>
  <fieldset class="cp">
    <legend class="cp__label">{{ props.legend }}</legend>
    <ul class="cp__list">
      <li v-for="c in shown" :key="c.id" class="cp__item">
        <label class="cp__comp" :class="{ 'is-locked': !!neededBy(c.id) }">
          <input
            type="checkbox"
            class="cp__check"
            :checked="effective.has(c.id)"
            :disabled="!!neededBy(c.id)"
            @change="toggle(c.id)"
          >
          <span class="cp__comp-text">
            <span class="cp__comp-name">{{ envComponentName(c.id) }}</span>
            <span class="cp__comp-desc">
              <template v-if="neededBy(c.id)">{{ t('envs.create.neededBy', { name: neededBy(c.id) }) }}</template>
              <template v-else>{{ props.descriptions?.[c.id] ?? t(`envs.components.${c.id}.description`) }}</template>
              <template v-if="props.notes?.[c.id]">{{ ` ${props.notes[c.id]}` }}</template>
            </span>
          </span>
        </label>
        <!-- Outside the label: a click on it must not tick the box. -->
        <EnvVersionPicker
          v-if="c.versioned && effective.has(c.id)"
          class="cp__ver-anchor"
          :component="c.id"
          :name="envComponentName(c.id)"
          :selected="versions[c.id] ?? null"
          allow-default
          @pick="(v) => setVersion(c.id, v)"
        >
          <template #default="{ toggle: toggleVersions, open: versionsOpen }">
            <button
              type="button"
              class="cp__ver"
              :class="{ 'is-open': versionsOpen }"
              aria-haspopup="dialog"
              :aria-expanded="versionsOpen"
              :aria-label="t('envs.create.versionLabel', { name: envComponentName(c.id), version: versionLabel(c.id) })"
              @click="toggleVersions"
            >
              <span class="cp__ver-label" :class="{ 'is-picked': !!versions[c.id] }">{{ versionLabel(c.id) }}</span>
              <ChevronDown aria-hidden="true" />
            </button>
          </template>
        </EnvVersionPicker>
      </li>
    </ul>
  </fieldset>
</template>

<style scoped>
.cp {
  margin: var(--space-5) 0 0;
  padding: var(--space-4) 0 0;
  border: 0;
  border-top: 1px solid var(--line-soft);
  min-width: 0;
}
.cp legend { float: left; width: 100%; margin-bottom: var(--space-2); }
.cp__label { font-size: var(--text-xs); font-weight: 560; color: var(--fg-muted); padding: 0; }
.cp__list {
  clear: both;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.cp__comp {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: 6px var(--space-2);
  margin: 0 calc(var(--space-2) * -1);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.cp__comp:hover { background: var(--bg-hover); }
.cp__comp.is-locked { cursor: default; }
.cp__comp.is-locked:hover { background: none; }
.cp__comp-text { display: grid; min-width: 0; }
.cp__comp-name { font-size: var(--text-sm); font-weight: 560; color: var(--fg); }
.cp__comp-desc { font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }

/* A versioned component's version, under its text (checkbox 14px + the gap). */
.cp__item { display: grid; justify-items: start; }
.cp__item > .cp__ver-anchor { margin: 0 0 6px calc(14px + var(--space-2)); max-width: calc(100% - 14px - var(--space-2)); }
.cp__ver {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  height: 24px;
  padding: 0 6px 0 var(--space-2);
  background: var(--bg-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--fg-muted);
  transition: border-color var(--dur-fast) var(--ease-out);
}
.cp__ver:hover { border-color: var(--line-strong); }
.cp__ver.is-open { border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.cp__ver:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.cp__ver-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.cp__ver-label.is-picked { color: var(--fg); }
.cp__ver svg { flex: none; width: 13px; height: 13px; color: var(--fg-subtle); }

/* 13px inset square that fills with Ripe Mango and a Mango Stone Ink tick. */
.cp__check {
  appearance: none;
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
  background: var(--bg-inset);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  cursor: inherit;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.cp__check::after {
  content: '';
  width: 7px;
  height: 4px;
  margin-top: -2px;
  border: solid var(--accent-fg);
  border-width: 0 0 1.75px 1.75px;
  rotate: -45deg;
  opacity: 0;
}
.cp__check:checked { background: var(--paint-accent); border-color: var(--accent); }
.cp__check:checked::after { opacity: 1; }
.cp__check:disabled { opacity: 0.6; }
.cp__check:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
</style>
