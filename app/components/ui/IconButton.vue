<script setup lang="ts">
/**
 * An icon to press: 28px, the icon 16. `label` is its name and tooltip. In a field (UiInput's `trail`) it is 24px.
 * `count` is a small number on it; `sm` stays for plugins and is the same size as in a field.
 */
withDefaults(defineProps<{ label: string; active?: boolean; size?: 'sm' | 'md'; shortcut?: string; count?: number }>(), { active: false, size: 'md' })
</script>

<template>
  <button
    type="button"
    class="icon-btn"
    :class="[`icon-btn--${size}`, { 'is-active': active }]"
    :aria-label="label"
    :aria-pressed="active || undefined"
    :title="shortcut ? `${label} (${shortcut})` : label"
  >
    <slot />
    <span v-if="count" class="icon-btn__n" aria-hidden="true">{{ count > 99 ? '99+' : count }}</span>
  </button>
</template>

<style>
/* Not scoped: rows and fields line the icon up with their edge (parts.css). */
.icon-btn { position: relative; display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: var(--radius-sm); color: var(--fg-subtle); transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out); }
.icon-btn--sm { width: 24px; height: 24px; border-radius: var(--radius-xs); }
.icon-btn svg:not(.ripe svg) { width: 16px; height: 16px; stroke-width: 1.75; }
.icon-btn:hover { background: var(--bg-hover); color: var(--fg); }
.icon-btn.is-active { background: var(--bg-active); color: var(--fg); }
.icon-btn:focus-visible { border-radius: var(--radius-sm); }
.icon-btn:disabled { opacity: 0.45; background: none; color: var(--fg-subtle); }
.icon-btn__n { position: absolute; right: 0; top: 1px; min-width: 13px; padding: 0 3px; border-radius: var(--radius-pill); background: var(--fg-muted); color: var(--bg-ground); font: var(--strong) 10px/13px var(--font-ui); text-align: center; }
</style>
