import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * The design system (DESIGN.md), kept by a test: one set of controls, one type scale, one set of corners and shadows.
 * A component that needs an exception is named in `ALLOWED` with the reason, never by loosening a rule.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.(vue|css)$/.test(name)) out.push(path)
  }
  return out
}

interface Source { name: string, template: string, style: string }
/** Without comments: what a rule forbids may be named in one. */
function read(path: string): Source {
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  const css = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  const name = relative(root, path).replace(/\\/g, '/')
  if (path.endsWith('.css')) return { name, template: '', style: css(text) }
  const at = text.search(/^<template[ >]/m)
  const end = text.lastIndexOf('\n</template>')
  return {
    name,
    template: at < 0 ? '' : text.slice(at, end).replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' ')),
    style: [...text.matchAll(/^<style[^>]*>\n([\s\S]*?)^<\/style>/gm)].map(m => css(m[1]!)).join('\n'),
  }
}

const app = ['app', 'plugins/planner/src', 'plugins/asset-browser/src', 'server/dashboard/app', 'server/dashboard/shims'].flatMap(d => walk(join(root, d))).map(read)

/** File -> why it may break the rule. */
const ALLOWED: Record<string, Record<string, string>> = {
  controls: {
    'app/components/chat/ChatComposer.vue': 'the composer: it grows, takes files, pictures and mentions',
    'app/components/orchestrator/OrchestratorComposer.vue': 'the composer of a run',
    'app/components/settings/SettingsSchemePicker.vue': 'radios drawn as the colour schemes themselves',
    'plugins/planner/src/item/ItemPage.vue': 'an item\'s title, typed over where it stands',
    'plugins/planner/src/item/notes/MarkdownText.vue': 'the page\'s own text as Markdown',
    'plugins/planner/src/shell/ViewTabs.vue': 'a view\'s name, typed over in its tab',
    'plugins/planner/src/ui/ColorPicker.vue': 'the hue slider of a colour field',
    'plugins/planner/src/values/TextEditor.vue': 'typed over the value it replaces, in a cell or on the page',
    'plugins/planner/src/views/board/InlineInput.vue': 'typed in place on a board: a card\'s or a column\'s name',
  },
  colours: {
    'app/assets/css/tokens.css': 'where colours are defined',
    'plugins/planner/src/ui/ColorPicker.vue': 'a colour field is made of the spectrum itself',
  },
  sizes: {
    'app/assets/css/tokens.css': 'where sizes are defined',
    'server/dashboard/app/assets/dashboard.css': 'a phone zooms into a focused field whose text is under 16px',
  },
  shapes: {
    'app/assets/css/tokens.css': 'where shapes are defined',
  },
}

function check(rule: string, find: (s: Source) => Iterable<string>, message: string) {
  const bad = app
    .filter(s => !ALLOWED[rule]?.[s.name])
    .map(s => ({ name: s.name, hits: [...new Set(find(s))] }))
    .filter(x => x.hits.length)
  assert.equal(bad.length, 0, `${message}\n${bad.map(x => `  ${x.name}: ${x.hits.slice(0, 6).join(' | ')}`).join('\n')}`)
}

const declarations = (style: string, property: string) =>
  [...style.matchAll(new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;}]+)`, 'g'))].map(m => m[1]!.replace('!important', '').trim())

test('every field is one of the shared controls', () => {
  check('controls', s => s.name.startsWith('app/components/ui/') ? [] : [...s.template.matchAll(/<(input|textarea|select)\b/g)].map(m => m[0]),
    'Use UiInput, UiTextarea, UiSelect, UiSearch, UiCheckbox, UiRadio or UiSwitch instead of a raw control:')
})

test('text has two weights', () => {
  const ok = /^(400|var\(--strong\)|inherit|normal)$/
  check('weights', s => declarations(s.style, 'font-weight').filter(v => !ok.test(v)), 'Weights are 400 and var(--strong):')
})

test('text sizes come from the scale', () => {
  // Text an agent or a readme wrote is sized against its surroundings.
  const ok = /^(var\(--text-[\w-]+\)|inherit|[\d.]+em|0)$/
  check('sizes', s => declarations(s.style, 'font-size').filter(v => !ok.test(v)), 'Sizes are the --text-* tokens:')
})

test('corners and shadows come from tokens', () => {
  // 1px to 3px round off a mark (a bar, a caret, a drop line), not a box.
  const corner = String.raw`(var\(--radius-[\w-]+\)|0|[123]px|50%|calc\(var\(--radius-[\w-]+\)[^)]*\))`
  const radius = new RegExp(`^(inherit|${corner}( ${corner})*)$`)
  // An outline drawn as a shadow (a ring, a hairline) has no blur, and its colour is a token.
  const layer = String.raw`(var\(--shadow-[\w-]+\)|(inset )?(-?[\d.]+(px)? ){2}0(px)?( -?[\d.]+(px)?)? (var\(--[\w-]+\)|transparent|color-mix\(.*\)))`
  const shadow = new RegExp(`^(none|inherit|${layer}(,\\s*${layer})*)$`)
  check('shapes', s => [
    ...declarations(s.style, 'border-radius').filter(v => !radius.test(v)).map(v => `border-radius: ${v}`),
    ...declarations(s.style, 'box-shadow').filter(v => !shadow.test(v)).map(v => `box-shadow: ${v}`),
  ], 'Corners are --radius-*, shadows --shadow-*:')
})

test('colours come from tokens', () => {
  check('colours', s => [...s.style.matchAll(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|\b(?:rgba?|hsla?|oklch|oklab)\((?!from)/gi)].map(m => m[0]),
    'Every colour is a token:')
})

test('labels are written the way they are read', () => {
  check('labels', s => [...s.style.matchAll(/text-transform:\s*uppercase|letter-spacing:\s*0?\.[0-9]+em/g)].map(m => m[0]),
    'No upper-case or spaced-out labels:')
})

test('nothing uses what the redesign retired', () => {
  const retired = /--island[\w-]*|--tool-strip-w|\bclass="[^"]*\b(?:island|input-wrap|input-sm|select-value)\b[^"]*"|scrollbar-width:\s*thin/g
  check('retired', s => [...`${s.template}\n${s.style}`.matchAll(retired)].map(m => m[0]), 'Retired tokens and classes:')
})
