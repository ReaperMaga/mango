---
name: Mango
description: A desktop agent workbench where every thread visibly ripens, from queued to working to needs-you to done.
colors:
  # Dark theme (default), Mango scheme (default). Source of truth: app/assets/css/tokens.css, same names with a leading "--".
  # The other colour schemes (including the gradient schemes dusk, ripen, blush and grove) are recorded in .impeccable/design.json under extensions.schemes and painted in app/assets/css/tokens.css.
  # Islands layout (the default): bg-ground is bg-app mixed 80% toward black in oklab (resolved here); bg-island is bg-canvas.
  bg-ground: "oklch(0.132 0.008 160)"
  bg-island: "oklch(0.195 0.010 160)"
  bg-app: "oklch(0.165 0.010 160)"
  bg-canvas: "oklch(0.195 0.010 160)"
  bg-panel: "oklch(0.215 0.011 160)"
  bg-raised: "oklch(0.25 0.012 160)"
  bg-inset: "oklch(0.145 0.009 160)"
  bg-hover: "oklch(0.27 0.012 160 / 0.55)"
  bg-active: "oklch(0.30 0.014 160 / 0.7)"
  line-soft: "oklch(0.26 0.011 160)"
  line: "oklch(0.30 0.012 160)"
  line-strong: "oklch(0.38 0.014 160)"
  field-bg: "oklch(0.2038 0.01068 160)"
  field-line: "oklch(0.3304 0.01276 160)"
  fg: "oklch(0.94 0.008 150)"
  fg-muted: "oklch(0.80 0.012 150)"
  fg-subtle: "oklch(0.69 0.012 150)"
  fg-faint: "oklch(0.64 0.012 155)"
  accent: "oklch(0.79 0.16 58)"
  accent-strong: "oklch(0.83 0.165 58)"
  accent-fg: "oklch(0.22 0.04 62)"
  accent-ink: "oklch(0.82 0.15 62)"
  accent-soft: "oklch(0.80 0.155 62 / 0.14)"
  accent-line: "oklch(0.80 0.155 62 / 0.45)"
  ripe-idle: "oklch(0.58 0.015 155)"
  ripe-queued: "oklch(0.70 0.11 150)"
  ripe-running: "oklch(0.77 0.17 52)"
  ripe-waiting: "oklch(0.72 0.15 28)"
  ripe-done: "oklch(0.84 0.19 130)"
  ripe-error: "oklch(0.66 0.19 22)"
  ripe-queued-fg: "oklch(0.78 0.11 150)"
  ripe-running-fg: "oklch(0.82 0.15 62)"
  ripe-waiting-fg: "oklch(0.78 0.14 28)"
  ripe-done-fg: "oklch(0.86 0.18 130)"
  ripe-error-fg: "oklch(0.74 0.16 22)"
  diff-add-bg: "oklch(0.70 0.11 150 / 0.12)"
  diff-add-fg: "oklch(0.78 0.12 150)"
  diff-del-bg: "oklch(0.66 0.19 22 / 0.12)"
  diff-del-fg: "oklch(0.74 0.14 22)"
  focus-ring: "oklch(0.80 0.155 62 / 0.7)"
  selection: "oklch(0.80 0.155 62 / 0.28)"
  scrim: "oklch(0.08 0.01 160 / 0.55)"
  # Light theme (:root[data-theme='light']). Same token names in CSS; "-light" exists only in this file.
  bg-ground-light: "oklch(0.917 0.007 150)"
  bg-island-light: "oklch(0.985 0.004 150)"
  bg-app-light: "oklch(0.955 0.007 150)"
  bg-canvas-light: "oklch(0.985 0.004 150)"
  bg-panel-light: "oklch(1 0 0)"
  bg-raised-light: "oklch(1 0 0)"
  bg-inset-light: "oklch(0.975 0.005 150)"
  bg-hover-light: "oklch(0.90 0.010 150 / 0.55)"
  bg-active-light: "oklch(0.88 0.014 150 / 0.75)"
  line-soft-light: "oklch(0.92 0.006 150)"
  line-light: "oklch(0.88 0.008 150)"
  line-strong-light: "oklch(0.80 0.010 150)"
  fg-light: "oklch(0.24 0.015 160)"
  fg-muted-light: "oklch(0.38 0.015 160)"
  fg-subtle-light: "oklch(0.47 0.014 160)"
  fg-faint-light: "oklch(0.53 0.012 160)"
  accent-light: "oklch(0.74 0.17 60)"
  accent-strong-light: "oklch(0.70 0.17 58)"
  accent-fg-light: "oklch(0.22 0.04 62)"
  accent-ink-light: "oklch(0.52 0.15 50)"
  accent-soft-light: "oklch(0.72 0.16 60 / 0.16)"
  accent-line-light: "oklch(0.66 0.17 55 / 0.45)"
  ripe-idle-light: "oklch(0.66 0.012 155)"
  ripe-queued-light: "oklch(0.58 0.12 150)"
  ripe-running-light: "oklch(0.68 0.18 50)"
  ripe-waiting-light: "oklch(0.62 0.17 28)"
  ripe-done-light: "oklch(0.70 0.19 132)"
  ripe-error-light: "oklch(0.56 0.20 25)"
  ripe-queued-fg-light: "oklch(0.46 0.12 150)"
  ripe-running-fg-light: "oklch(0.52 0.14 50)"
  ripe-waiting-fg-light: "oklch(0.52 0.17 28)"
  ripe-done-fg-light: "oklch(0.50 0.14 135)"
  ripe-error-fg-light: "oklch(0.50 0.19 25)"
  diff-add-bg-light: "oklch(0.70 0.12 150 / 0.14)"
  diff-add-fg-light: "oklch(0.45 0.12 150)"
  diff-del-bg-light: "oklch(0.62 0.19 25 / 0.12)"
  diff-del-fg-light: "oklch(0.50 0.18 25)"
  focus-ring-light: "oklch(0.60 0.17 52 / 0.7)"
  selection-light: "oklch(0.72 0.16 60 / 0.25)"
  scrim-light: "oklch(0.30 0.02 160 / 0.25)"
typography:
  display:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "26px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.025em"
    fontFeature: "'cv11', 'ss01', 'ss03'"
  headline:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "19px"
    fontWeight: 620
    lineHeight: 1.5
    letterSpacing: "-0.015em"
    fontFeature: "'cv11', 'ss01', 'ss03'"
  title:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 620
    lineHeight: 1.5
    letterSpacing: "-0.01em"
    fontFeature: "'cv11', 'ss01', 'ss03'"
  body:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'ss03'"
  body-chat:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.62
    fontFeature: "'cv11', 'ss01', 'ss03'"
  body-sm:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'ss03'"
  label:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12.5px"
    fontWeight: 560
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'ss03'"
  caption:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "11.5px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'ss03'"
  micro:
    fontFamily: "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "10.5px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'cv11', 'ss01', 'ss03'"
  mono:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "11.5px"
    fontWeight: 400
    lineHeight: 1.5
  code:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  island: "10px"
  lg: "12px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-fg}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "30px"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-secondary:
    backgroundColor: "{colors.bg-panel}"
    textColor: "{colors.fg}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "30px"
  button-secondary-hover:
    backgroundColor: "{colors.bg-raised}"
  button-ghost:
    textColor: "{colors.fg-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "30px"
  button-ghost-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg}"
  icon-button:
    textColor: "{colors.fg-subtle}"
    rounded: "{rounded.sm}"
    size: "28px"
  icon-button-sm:
    textColor: "{colors.fg-subtle}"
    rounded: "{rounded.xs}"
    size: "22px"
  icon-button-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg}"
  icon-button-active:
    backgroundColor: "{colors.bg-active}"
    textColor: "{colors.fg}"
  input:
    backgroundColor: "{colors.field-bg}"
    textColor: "{colors.fg}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  input-compact:
    backgroundColor: "{colors.bg-inset}"
    textColor: "{colors.fg}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "32px"
  menu:
    backgroundColor: "{colors.bg-raised}"
    textColor: "{colors.fg}"
    rounded: "{rounded.md}"
    padding: "4px"
    width: "240px"
  menu-item:
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "5px 8px"
    height: "30px"
  menu-item-active:
    backgroundColor: "{colors.bg-hover}"
  dialog:
    backgroundColor: "{colors.bg-raised}"
    textColor: "{colors.fg}"
    rounded: "{rounded.lg}"
    width: "460px"
  command-palette:
    backgroundColor: "{colors.bg-raised}"
    textColor: "{colors.fg}"
    rounded: "{rounded.lg}"
    width: "600px"
  island:
    backgroundColor: "{colors.bg-island}"
    rounded: "{rounded.island}"
  composer:
    backgroundColor: "{colors.bg-panel}"
    textColor: "{colors.fg}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "10px 8px 8px 14px"
  composer-send:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-fg}"
    rounded: "{rounded.sm}"
    size: "28px"
  chat-tab:
    textColor: "{colors.fg-subtle}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "0 6px 0 10px"
    height: "28px"
  chat-tab-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg-muted}"
  chat-tab-shown:
    backgroundColor: "{colors.bg-panel}"
    textColor: "{colors.fg-muted}"
  chat-tab-active:
    backgroundColor: "{colors.bg-panel}"
    textColor: "{colors.fg}"
  thread-row:
    textColor: "{colors.fg-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "6px 6px 6px 8px"
    height: "44px"
  thread-row-current:
    backgroundColor: "{colors.bg-active}"
    textColor: "{colors.fg}"
  kbd:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg-subtle}"
    typography: "{typography.micro}"
    rounded: "{rounded.xs}"
    padding: "0 5px"
    height: "18px"
  ripeness-dot:
    size: "12px"
---

# Design System: Mango

## Overview

**Creative North Star: "The Orchard at Dusk"**

Mango is a desktop workbench for running several coding-agent threads at once, and its whole visual system is built around one idea: a thread is fruit on a branch, and you can see how ripe it is from across the room. In the default Mango scheme the ground is leaf shade, a green-black so low in chroma it reads as dark neutral until it sits next to a true grey. Against it, a single warm family (ripe mango flesh) carries action and identity, and a short ripening scale (bare stem, unripe leaf green, ripening orange, blush coral, ripe lime, bruise red) carries thread status. Nothing else is coloured.

The density is that of a tool, not a page: a 13.5px base, 12.5px and 11.5px for most chrome, rows of 28 to 44px, a 40px custom titlebar. The window is a set of islands: each part (the chats, each chat pane, the tool window, the bottom panel, the account) is a softly rounded block of one ground, floating on a darker window ground, and the parts are set apart by a few pixels of space rather than by lines. Inside an island, surfaces are told apart by small steps of lightness and hairlines one step lighter than the ground; shadows are kept for layers that actually float. A Classic layout, chosen in Settings, puts the same parts edge to edge again with hairline seams. Motion is short and decelerating (120ms state changes, 220ms for panels and dialogs), and the only thing that moves on its own is work in progress: the half-filled fruit whose level breathes, a "Thinking…" label, a streaming caret, a spinner.

The light theme is the same orchard in daylight: pale leaf-tinted paper, white panels, the accent fill kept bright while accent text and status text are deepened to hold contrast. Dark is the default; the theme is switched by `data-theme` on the root, and every component reads tokens only, so no component has a theme branch.

A colour scheme, chosen in Settings and set by `data-scheme` on the root, retints the grounds and swaps the accent family: Mango (the default, everything described here), the nine gradient schemes Dusk (cool teal shade and a mango-to-blush fill), Fjord (ocean blue and cyan), Midnight (navy and sapphire), Iris (violet and lilac), Ember (umber and coral), Fern (forest and mint), Ripen (unripe gold through mango to coral, like the fruit itself), Blush (a red-blushed mango on plum-warm grounds) and Grove (deep green with a gold light and a leaf-to-mango fill), then Blue, Purple, Pink, Graphite (neutral grey grounds with the mango accent kept), and the two-tone Ink (monochrome), Cocoa (brown and oatmeal), Neon (indigo and magenta) and Solar (teal and gold). The ripening scale and the diff colours are the same in every scheme, so a thread's status reads the same whatever the room is painted.

**Key Characteristics:**
- Islands on a ground: the window's parts float as 10px-cornered blocks on a darker ground, 6px apart and 6px from the window's edge; space, not lines, divides them.
- Leaf-shade grounds (hue 160, chroma about 0.01, in the default Mango scheme) in four lightness steps above the window ground, plus an inset well.
- One accent family per scheme (ripe mango by default), split by job: a fill with its own ink, and a separate ink for accent-coloured text and icons. The gradient schemes paint the window ground, the islands and the accent fills while keeping the flat tokens for mixing and small marks.
- Status as ripeness: colour plus fill level, in a fruit-shaped mark used in the sidebar, tabs, pane headers and the titlebar counter.
- Inter Variable at tool density with fractional weights; JetBrains Mono only where the content is machine text.
- Radius grows with the size of the surface: 4, 6, 8, 10 (islands), 12px.
- Chrome is not selectable and uses the default cursor; content is selectable.
- Lucide line icons at 1.75 stroke, 16px in a 28px target, 14px in a 22px target.

## Colors

A near-neutral green-black ground, one warm accent family, and a ripening scale for status. All values are authored in OKLCH in `app/assets/css/tokens.css`; the frontmatter mirrors the default Mango scheme, with light-theme values under a `-light` suffix. The names below are Mango's; other schemes keep the roles and change the values. The nine gradient schemes also set the paint tokens (`--paint-app`, `--paint-ground`, `--paint-island`, `--paint-accent`, `--paint-accent-hover`) to one matte, close-toned two-colour OKLCH linear-gradient laid over the flat ground; those tokens stay as the flat colours in every other scheme.

### Primary
- **Ripe Mango** (`accent`): the accent as a fill. The primary button, the composer's send button, the on-state of a switch, progress bar fill, the streaming caret, the app mark.
- **Ripe Mango Bright** (`accent-strong`): hover state of an accent fill. Lighter in dark, deeper in light.
- **Mango Stone Ink** (`accent-fg`): the dark ink that sits on an accent fill (button label, send arrow). The same value in both themes.
- **Mango Ink** (`accent-ink`): the accent as text or icon colour on a ground: links, the check mark of a selected menu item, matched characters in the command palette, the New chat icon, the active terminal tab's icon. Deepened sharply in the light theme.
- **Mango Wash** (`accent-soft`) surrounds focused fields, marks the composer during a file drag and backs the primary welcome action. **Mango Line** (`accent-line`) outlines the focused chat composer and marks a resize handle on hover.

### Secondary
The ripening scale. Each status has a mark grade (the fruit, small dots, tinted borders and washes) and, except idle, a text grade for words.

- **Bare Stem** (`ripe-idle`): idle threads, and an agent CLI that is not installed.
- **Unripe Leaf Green** (`ripe-queued`, `ripe-queued-fg`): queued. Also the small "available" dot beside an installed agent and the icon of an approval that was allowed.
- **Ripening Mango** (`ripe-running`, `ripe-running-fg`): working. A touch redder than the accent so a running thread and a button are not the same orange.
- **Blush Coral** (`ripe-waiting`, `ripe-waiting-fg`): needs you. The pending approval card takes a 55% border and a 7% wash of it.
- **Ripe Lime** (`ripe-done`, `ripe-done-fg`): done.
- **Bruise Red** (`ripe-error`, `ripe-error-fg`): failed, and destructive or invalid states in controls (danger button, field error, error banners at a 10 to 12% wash).
- **Diff green and red** (`diff-add-*`, `diff-del-*`): the leaf and bruise hues again, as a 12% row wash with text-grade ink, for added and removed lines.

### Neutral
- **Window Ground** (`bg-ground`): under everything in the Islands layout: the titlebar, the tool stripe, the focus rail and the gaps between islands. Derived from the app ground (80% toward black in dark, 96% in light), so every scheme, and a plugin's, gets one without a value of its own.
- **Island** (`bg-island`): the ground of every island (the sidebar's two, each chat pane, the tool window, the bottom panel, Settings' two, the welcome hub). The same value as the Work Canvas. Also the small chip that marks the open tool in the stripe, the current chat in the focus rail and the titlebar's search.
- **Island Seam** and **Island Edge** (`--island-seam`, `--island-edge`): what shows between islands (the window ground; the soft line in Classic) and an island's own outline (none in dark; a 1px `line-soft` ring in light, where a near-white island on light grey needs an edge).
- **Leaf-Shade Ground** (`bg-app`): the window ground of the Classic layout, and the sidebar's, the account's and the tab strip's ground there.
- **Work Canvas** (`bg-canvas`): the work area: one step above the app ground, the colour islands take.
- **Panel Lift** (`bg-panel`): surfaces that sit on the canvas: composer, user message bubble, secondary button, approval card.
- **Raised Layer** (`bg-raised`): floating layers: menus, dialogs, command palette.
- **Inset Well** (`bg-inset`): darker than every ground but the window's. Code blocks, command previews, compact inputs and the terminal in the Classic layout.
- **Fields** use `field-bg`, a blend of Panel Lift and Inset Well, under the label and value. The `field-line` edge sits between `line` and `line-strong`.
- **Hover Wash** and **Active Wash** (`bg-hover`, `bg-active`): translucent, so they work on any ground. Hover and "shown" use the first; pressed, current and selected use the second.
- **Lines** (`line-soft`, `line`, `line-strong`): hairlines. Soft for dividers between regions, regular for the outline of a panel or control, strong for hover outlines and scrollbar thumbs.
- **Ink** (`fg`, `fg-muted`, `fg-subtle`, `fg-faint`): four steps. Primary text; secondary text and resting row titles; meta, hints and resting icons; timestamps and placeholders. The faintest step still clears 4.5:1 on every ground in both themes.
- **Terminal palette** (`--term-*` in tokens.css): a 16-colour ANSI set per theme, read by xterm at runtime. Also the Actions job log's ANSI colours and the editor's syntax and completion-kind icon colours; nowhere else in the chrome. Its background and foreground follow the scheme; the ANSI colours do not. Outside Classic, `--term-bg` is the island colour, so the bottom panel's terminal reads as part of its island rather than as a well cut into it; Classic keeps the inset value.

### Color Schemes
Three root variables drive every neutral: `--hue-ground` (grounds, lines, shadows, scrim, idle stem; 160 in Mango), `--hue-ink` (text; 150 in Mango) and `--ground-tint` (a chroma multiplier; 1 in Mango, 0 is pure grey). The light theme swaps the two hues between grounds and ink. A scheme sets those three and, unless it keeps the mango accent, its own accent family (`accent`, `accent-strong`, `accent-fg`, `accent-ink`, `accent-soft`, `accent-line`, `selection`, `focus-ring`) for each theme. The per-scheme values are in the sidecar under `extensions.schemes`.

- **Mango** (default): ground hue 160, ink hue 150, tint 1; ripe-mango accent.
- **Dusk, Fjord, Midnight, Iris, Ember, Fern, Ripen, Blush, Grove** (gradients): one soft two-colour OKLCH linear-gradient in each of `--paint-app`, `--paint-ground`, `--paint-island`, `--paint-accent` and `--paint-accent-hover`, with flat `--bg-*` and `--accent` values underneath for mixing and small marks. Dark Dusk fades from muted teal to charcoal across the panels and window frame; Ripen runs green leaf ground toward sunlit gold with a gold-to-mango fill; Blush turns the grounds plum-warm with a coral-to-mango fill; Grove uses deep green grounds and a leaf-to-mango fill. Islands layout lets the window's gradient ground show through behind the chrome; Classic keeps its hairline seams.
- **Blue:** hue 255, tint 1.3; accent at hue 252 to 260.
- **Purple:** hue 295, tint 1.3; accent at hue 295.
- **Pink:** hue 350, tint 1.1; accent at hue 350 to 355.
- **Graphite:** tint 0 (neutral grey grounds and text); mango accent kept.

Every scheme keeps `accent-fg` on `accent` at 4.5:1 or better and `accent-ink` at 5:1 or better on every ground. Any element carrying `data-scheme` re-derives the theme tokens from its own scheme, which is how a preview can show a scheme other than the current one.

### Named Rules
**The Fill-or-Ink Rule.** Mango has two jobs and two tokens. As a fill it is `accent` and the text on it is `accent-fg`. As text or an icon on a ground it is `accent-ink`. Never set text in `accent`, and never fill with `accent-ink`; in the light theme the two are far apart and the wrong one fails contrast.

**The Two-Grade Rule.** A status colour drawn as a mark (the fruit, a dot, a border, a wash) uses `ripe-*`. The same status written as words uses `ripe-*-fg`.

**The Ripeness Rule.** Status is never colour alone. It is colour plus fill level, in the ripeness dot, and wherever it matters it is also a word ("Working…", "Needs your approval", "Stopped with an error").

**The Scheme Rule.** A scheme may change the grounds and the accent family (including painting them with gradients through the `--paint-*` tokens), never the status (`ripe-*`) or diff colours. Components still read tokens only; no component knows which scheme is on.

## Typography

**Display Font:** Inter Variable (with Inter, ui-sans-serif, system-ui)
**Body Font:** Inter Variable (same stack)
**Label/Mono Font:** JetBrains Mono Variable (with JetBrains Mono, ui-monospace, SF Mono, Menlo)

**Character:** One sans at tool density, tuned with the variable axis rather than with size: emphasis is a step of weight (560, 600, 620) more often than a step of scale. Inter runs with `cv11`, `ss01` and `ss03` (single-storey a, open digits, round quotes). The mono is a working face, not a flavour.

### Hierarchy
- **Display** (650, 26px, 1.25, -0.025em): the product name on the welcome hub. One per screen at most.
- **Headline** (620, 19px, -0.015em): the question in an empty chat pane.
- **Title** (620, 15px, -0.01em): dialog titles; headings inside agent prose (640); the command palette input (regular weight at this size).
- **Body** (400, 13.5px, 1.5): the base size. Field values, welcome action titles, palette results, pane titles (600).
- **Body, chat** (400, 13.5px, 1.62): agent prose and user messages. Thinking text is capped at 68ch; the chat column at 1020px.
- **Body, small** (400, 12.5px): the workhorse of the chrome: menu items, compact inputs, thread titles, tabs, tool lines.
- **Label** (560, 12.5px): field and button labels and emphasised control text; 600 for names (project switcher, group headers at 11.5px).
- **Caption** (400, 11.5px): meta lines, hints, optional field notes, status words (560).
- **Micro** (400, 10.5px): timestamps, keycaps (500), footers.
- **Mono** (JetBrains Mono, 11.5px): paths, branch names, tool targets, diff lines, command previews; 10.5px inside chips and logs.
- **Code** (JetBrains Mono, 12.5px, 1.55): code blocks in agent prose. The terminal runs at 12.5px, line height 1.25, with a blinking bar cursor.

Labels are sentence case throughout. Numbers that line up (counts, timestamps, durations) use tabular figures.

### Named Rules
**The Geometric Precision Rule.** `text-rendering: geometricPrecision` on the root is required, not a preference. Without it Linux webviews round Inter's narrow semibold word space down to 3px and words run together.

**The Machine Text Rule.** Monospace is for code, paths, branches and the terminal. Never for labels, numbers in the chrome, or decoration.

## Layout

A fixed application frame, not a page. The window is a two-row grid: a 40px titlebar over the body, both on the window ground. The body (`AppWorkspace`) is a row of islands spaced by `--island-gap` (6px; Tight 4px, Roomy 10px) and held `--island-pad` (the same gap) from the window's left and bottom edges; the titlebar above and the tool stripe at the right are not islands and sit straight on the ground. Left to right:

- **Sidebar:** two islands stacked by the gap, the chats (growing) over a 52px account island. Resizable (264px by default, 200 to 420px). In focus mode it is replaced by the focus rail, a 44px column on the ground.
- **Main column:** the chat area and the tool window side by side, with the bottom panel under both of them. The chat area is transparent: each chat pane is an island of its own with its 38px tab strip on top, and two panes (a split, 25 to 75%) are two islands with the gap between them. The tool window (Files, Changes, Pull requests, Releases, Actions; 340px by default, 260 to 640px, capped so the chats keep about 400px) is one island. The bottom panel (terminal and panel tabs) is one island across the chat area and the tool window, 34% of the column by default (14 to 80%).
- **Tool stripe:** 40px, on the ground, at the far right edge.

A chat pane is its tab strip, a scrolling message column capped at 1020px and centred, and a composer docked at the bottom on the same 1020px measure; the pane's own tools sit at the end of its tab strip rather than in a header of their own. Settings is framed the same way: a section rail island where the sidebar is and the section on a second island. With no project open, the welcome hub is one island inside the window margin, its content a single centred column of 560px a little above the optical middle.

Islands open and close by sliding their own size plus the gap they leave (sidebar from the left, tool window from the right, bottom panel up from the column's foot) over 220ms, so neighbours never jump at the end.

**Layout settings** (Settings > Appearance > Layout, set as `data-layout`, and `data-island-gap` on the root): Islands (the default) or Classic; Space between islands (Tight, Regular, Roomy) and "Outline the focused island" (on by default), both shown only with Islands. Classic sets the gap to 1px, the window margin and island radius to 0, the window ground back to the app ground and the seam to `line-soft`, so the same frame draws the old edge-to-edge window with hairline seams, and the sidebar, account and tab strips go back to the app ground.

Spacing steps on a 4px grid (`spacing.1` to `spacing.12`). Padding inside a region is 12 to 24px; gaps between sibling controls are 2 to 8px; list rows are separated by 1 to 2px so hover washes do not touch. Rows inside an island sit inset from its edges by padding (tree rows 6 to 8px in). Row heights do the rhythm: 22 and 28px for icon targets, 26 to 32px for controls, 30 to 34px for menu and list rows, 44px for a two-line thread row. A tool window's header is a quiet 38px row with no rule under it, its title in line with the rows below.

Spacing steps on a 4px grid (`spacing.1` to `spacing.12`). Padding inside a region is 12 to 24px; gaps between sibling controls are 2 to 8px; list rows are separated by 1 to 2px so hover washes do not touch. Row heights do the rhythm: 22 and 28px for icon targets, 26 to 32px for controls, 30 to 34px for menu and list rows, 44px for a two-line thread row.

There are no viewport breakpoints. The window has a minimum of 960 by 600px and the layout holds there by truncating: every title, path and label ellipsises rather than wrapping. The one adaptive rule is a container query on the composer: under 400px wide it hides the permissions label and the attach button and keeps the agent and model pickers.

Resize handles are invisible 6px strips that show a 1 to 2px Mango Line on hover and while dragging; double-click resets. Between islands they live in the gap, centred on it, so an island's own edge stays clean; the split pane's divider is the gap itself, its accent hairline stopping short of the islands' rounded corners.

### Named Rules
**The Island Rule.** Every part of the window a person works in is an island: the `.island` class (Island ground, 10px corners, Island Edge, content clipped). The titlebar, the tool stripe and the focus rail are chrome on the ground, not islands. Classic is the same islands with the space, corners and margin taken away, never a second frame.

**The Gap-Not-Line Rule.** Islands are divided by the window ground showing through `--island-gap`, never by a border or a rule. A hairline between parts exists only as Classic's 1px seam.

**The Frame Spaces Rule.** The frame (`AppWorkspace`, Settings, the welcome hub) owns all space between and around islands through `--island-gap` and `--island-pad`. An island and anything inside it add no outer margin to push off its edge or its neighbours; they pad inward.


**The Native Inset Rule.** A native view (a browser tab's webview) is square cornered and drawn over all HTML, so it never reaches into a rounded corner: its island insets it by 30% of the island radius at the sides and bottom (nothing in Classic).

## Elevation & Depth

Depth is tonal first. In the Islands layout the ladder is ground, island, panel, raised: the window ground sits a step below the old app ground, so islands read as raised without a shadow; panels (the composer, a shown tab, the user's message) step up again inside an island; floating layers are raised. An inset well steps down for machine text, and hairlines one or two steps lighter than the ground outline panels and controls. Shadows are a second, sparing signal reserved for layers that are lifted off the islands. In Classic the ladder is the old one: app, canvas, panel, raised.

In the light theme the island and panel are near-white and white on a light grey ground, so islands carry the Island Edge (a 1px `line-soft` ring) and panels an inset `line-soft` hairline; panel and raised are both white, so the top two rungs are told apart by their outline and shadow rather than by lightness.

Stacking is fixed: resize handles 5, titlebar 20, menus 50, dialogs 60, command palette 70. Dialogs and the palette sit over a scrim (`scrim`; the palette's is thinner, at 70%).

### Shadow Vocabulary
- **Pop** (`--shadow-pop`; dark: `0 12px 32px -8px oklch(0.05 0.01 160 / 0.6), 0 2px 6px oklch(0.05 0.01 160 / 0.35)`): menus, dialogs, the command palette, the editor's floating widgets. Always paired with a `line` border and the raised ground.
- **Soft** (`--shadow-soft`; dark: `0 4px 14px -6px oklch(0.05 0.01 160 / 0.5)`): the "jump to latest" pill that floats over the transcript once the view stops following the output.
- **Focus halo** uses a 2px `accent-soft` outline around a focused field. The chat composer keeps its 3px wash during a file drag.

Both shadows are tinted with the ground hue and are much lighter in the light theme (see the sidecar for those values).

### Named Rules
**The Lightness Ladder Rule.** A surface that is closer to the user is lighter: ground, then island, then panel, then raised (app, canvas, panel, raised in Classic). Never lift a surface with a border alone, and never put a darker surface above a lighter one, except the inset well, which reads as a cut into its parent.

**The Floating Shadow Rule.** Shadows belong to layers that float: menus, dialogs, the palette, the jump-to-latest pill. Islands, the composer, rows, cards in the flow, tabs and rails are flat; an island is lifted by the ground falling away under it, never by a shadow. The editor's completion, hover and parameter widgets float too: raised ground, `line` border, 8px corners, Pop shadow.

## Shapes

Corners are softly rounded and the radius follows the size of the thing: 4px for the smallest pieces (keycaps, chips, small icon buttons, inline code, the focus ring), 6px for controls and rows (buttons, menu items, thread rows), 8px for panels inside content and for tabs (menus, code blocks, tool output, approval cards, welcome rows, chat and terminal tabs, standard and compact fields), 10px for islands, 12px for the largest surfaces inside them and above them (dialogs, the palette, the composer, the user message bubble, the commit message and the new run fields). Every step, the island's included, follows the Corners setting (`--radius-scale`: Sharp 0.4, Round 1.5); Classic sets the island radius to 0. Full pills are used only for small counters and tags, the switch and the progress track.

Borders are 1px hairlines in the line tokens, never heavier. Tinted borders are made by mixing a status colour toward transparent (35 to 60%). The user's message bubble has one squared corner (4px, bottom right) so it reads as spoken from the right; that is the only deliberately asymmetric radius. An island that lets a resize handle out past its edge (the tool window, the bottom panel) does not clip, so its body keeps the island's lower corners itself.

The system's figurative shapes are mangoes. The ripeness dot is a slightly lopsided mango silhouette with a small leaf, drawn on a 12-unit grid with a 1.2 stroke. The app mark is **Ripe**: one solid mango silhouette and a detached leaf, drawn as two paths on a 120-unit grid. The desktop (`app/components/ui/MangoMark.vue`) and mobile (`mobile/src/ui/MangoMark.tsx`) marks share that geometry and use the theme's Ripe Mango (`accent`) for the fruit and Unripe Leaf Green (`ripe-queued`) for the leaf. The static source is `assets/icon.svg`, with orange fruit (#ff9d43) and green leaf (#69b27a); `pnpm icons:generate` runs `scripts/icons.ts` to regenerate the desktop, web, docs and mobile icon assets, including the white Android monochrome mark. Everything else is rectangles and circles (the settled state of the ripeness dot is a circle with a check cut out).

## Components

Controls are quiet until touched: resting chrome has no fill, hover adds the Hover Wash, pressed and current states add the Active Wash, and every state change runs 120ms on the decelerating ease.

**The Chrome and Content Rule.** Chrome text is not selectable and keeps the default cursor, like a native app. Anything a person would read closely or copy (messages, thinking text, tool output, command previews, path previews, logs) carries `.selectable`. Inputs and the terminal are always selectable.

### Ripeness Dot
The signature. A fruit-shaped mark, 12px by default (11px in tabs, 9px in the titlebar counter), whose outline is always drawn and whose flesh fills from the bottom as the thread ripens.

- **Idle:** hollow, Bare Stem, leaf in the same grey.
- **Queued:** hollow, Unripe Leaf Green.
- **Working:** half filled, Ripening Mango, and the fill level breathes between roughly a third and two thirds on a 1.8s loop.
- **Needs you:** full, Blush Coral.
- **Done:** the fruit gives way to a success mark: a full Ripe Lime disc with a check cut out of it, so the ground shows through.
- **Failed:** full, Bruise Red, leaf dimmed.
- **Unseen:** a done or needs-you result the user has not looked at gets a 1.5px halo ring in the status colour, 3px outside the fruit, at 45% opacity. The row's title goes to primary ink at 560 at the same time.

Colour changes over 220ms and the fill level over 420ms, so a status change is seen as ripening rather than as a swap. Each dot carries a text label for assistive tech and as a tooltip.

### Buttons
- **Shape:** gently rounded (6px), 30px tall with 12px side padding; 26px and 36px sizes. Label at 12.5px, weight 550. Icons 15px at 1.85 stroke.
- **Primary:** Ripe Mango fill with Mango Stone Ink. One per view: the dialog's confirm, "Allow once".
- **Secondary:** Panel Lift fill with a `line` border; hover goes to the raised ground and a strong line.
- **Ghost:** no fill, muted ink; hover adds the Hover Wash and primary ink. Used for cancel and deny.
- **Danger:** no fill, error-coloured label and a 40% error border; hover adds a 12% error wash.
- **States:** pressed nudges down half a pixel; disabled is 55% opacity; loading shows a 12px ring spinner before the label.
- **Icon button:** a 28px square (22px small) with a 16px (14px) icon in subtle ink. Hover: Hover Wash and primary ink. Toggled on: Active Wash and primary ink, with `aria-pressed`.
- **Composer send:** a 28px Ripe Mango square with an up arrow. Empty input: Active Wash with faint ink. While the agent works a Bruise Red stop button (canvas-coloured square) sits beside it; the send arrow stays for queueing the next message once there is text to send.

### Chips
- **Picker chip (composer):** 26px tall, no fill, 11.5px at 540 in subtle ink, a 12px chevron; hover and open add the Hover Wash. The agent chip leads with an 8px identity dot (a mango square for Claude Code, a grey circle for Codex).
- **Branch chip:** 18px tall, mono 10.5px, Hover Wash fill with a soft line, 4px corners.
- **Tag pill:** 10.5px at 560 inside a dashed strong-line pill, for a qualifier such as "Simulated".
- **Attention counter (titlebar):** a 22px pill with a 9px ripeness dot and a tabular count.
- **Keycap:** 18px tall, 10.5px at 500, Hover Wash fill, soft line, 4px corners. Shortcuts are shown as separate keycaps, never as "Ctrl+K" text.

### Cards / Containers
- **Island:** the frame's unit (`.island` in base.css). Island ground, 10px corners, the Island Edge, content clipped, no margin and no shadow. It paints itself and nothing else; the frame places it. With the outline setting on, the one holding focus takes the Island focus hairline (see Elevation & Depth).
- **Composer:** a block one step up from the island: Panel Lift, an inset `line-soft` hairline, 12px corners, no shadow. Focus inside it turns the hairline to Mango Line; a file dragged over it adds the focus halo as well. Its pickers are three small chips over the one run menu (agent and model, effort, permissions with the mode's icon), each opening the menu at its own row. The input grows from one line to 280px; the new-chat screen's composer is a size larger.
- **User message:** Panel Lift bubble with a soft line, right aligned, at most 620px or 88% of the column. Agent replies have no container at all; they are prose on the canvas.
- **Tool line:** a 28px row of icon, verb, mono target and a right-aligned tabular summary; expandable ones open an Inset Well panel (8px corners) with a diff or output. A running tool shows a ring spinner in Ripening Mango.
- **Image viewer (file tab):** a picture opens fitted to the pane on the Inset Well, over a checkerboard of Hover Wash on the canvas, ringed by a 1px soft line. Raster pictures are never upscaled to fit; SVG may grow to 4×. A 32px footer bar on the canvas under a soft line holds dimensions and file size (11.5px, subtle, tabular) and zoom controls: zoom out, a tabular percentage that toggles fit and 100%, zoom in, fit. SVG files get a Preview / Code segmented switch in the file header (the diff layout switch's Inset Well style, here with icon and label); the preview follows unsaved edits. Video and sound open in the same footer-framed viewer: video fits the pane with the webview's controls, sound sits in a canvas card with a 28px subtle-ink Music glyph and the player; the footer holds length, size and video dimensions.
- **Approval card:** Panel Lift, 8px corners, command shown in an Inset Well. While pending it takes the Blush Coral border and wash and holds the one primary button; once resolved it drops to a plain line and subtle ink.
- **Dialog:** raised ground, `line` border, 12px corners, Pop shadow, 460px wide by default (a task that needs room sets its own width, as "Get started" does at 600px), placed 14vh from the top. The panel is a column capped at `calc(86vh - 24px)`: a 15px title, a body with 20px padding that scrolls inside the panel when it runs tall, and a footer set off by a soft line and a slightly darker ground with actions right aligned. While the body is scrolled, the head takes a 1px `line` bottom edge, faded in over 120ms, so cut-off content reads as scrolled rather than broken. Escape and a scrim click close it, except while something runs that closing would cut off (the dialog is then not dismissible), and Escape inside an embedded terminal belongs to the program. On open, focus goes to the first field or the `data-autofocus` button, else to the panel itself. Enters by fading and settling 6px down from 98.5% scale over 220ms.
- **Tool rows (in a dialog):** a status icon in a 14px lead column, the name (600) with a subtle version beside it, a status word (560, in the status's text grade) followed by a subtle meta line, and the row's one action at the right. Rows are split by `line` rules, with no container around the list.
- **Embedded terminal (job panel):** an installer or a CLI sign-in running in place. An outlined group with a `line` border and 8px corners: a 38px header with a status ring (or a warning icon once failed), a title, and ghost actions (Stop, Cancel, Copy link); then the terminal, inset on `--term-bg` under a rule; then one line of subtle hint. Focus inside it turns the border to Mango Line; a failed run turns it to the error colour mixed 45% toward transparent and keeps the output. Its ground follows the Lightness Ladder Rule: on the canvas (Settings > Agents) it sits on Panel Lift, inside a raised dialog it stays transparent, because a panel ground there would be a darker surface above a lighter one.
- **Pull request panel (tool window):** the pull requests and issues linked to the chat in the active pane. Several show as a list of two-line rows (state icon, title in muted ink at 520; state word, number and repository in caption size), one opens straight away. The open item reads top down with no card around it: the title at 15px, 620, then a byline (a 16px avatar, who opened it and when, the comment count, and the repository when it is another one). A pull request then gets a full-width verdict band between soft rules, toned by the ripening scale: the state and merge verdict (Ready to merge into the base, Can’t merge yet, Merged, Closed), the checks and review summary, the branch and diff facts on a soft rule, and the merge control with its method when there is one. The band is the one place a pull request is merged; a merged or closed one keeps the outcome and its time there instead. Outlined label pills follow (a 7px dot in the label's own colour, data, not chrome); then the description as GitHub renders it, in the chat's prose styles a step smaller, pictures at full column width on the Inset Well with an 8px radius, and task-list boxes drawn as 13px Inset Well squares that fill with Ripe Mango and a Mango Stone Ink tick when checked. A checks section under the description has a folding header (the provider's word, the one-line summary, failed first) and one row per check: its icon in the status's mark grade, the name, Required, and the workflow in faint ink; each row opens its log. A footer pinned under the scrolling item, set off by a soft rule, holds Open on GitHub (secondary), Refresh and Unlink (ghost), so a long description never hides them. Linking by hand is an inline standard field (label, 32px control, hint) under the header, never a dialog.
- **Releases panel (tool window):** the project's GitHub releases. The list has two folding groups with 28px headers, In progress then Releases, of two-line rows like the pull request list: a 15px mark (a turning dashed ring in Ripening Mango while building, a cross in Bruise Red for a failed draft, a tag in faint ink, the Latest release's tag in Ripe Lime), the name in muted ink at 520 with qualifier pills (Latest outlined in Ripe Lime, Pre-release in Unripe Leaf Green, Draft dashed in strong line), and a caption line of status word, the tag in 10.5px mono and counts; a tabular time at the right. A building row adds its jobs as a line of 14 by 3px pill segments (Ripe Lime done, Ripening Mango breathing while running, Bruise Red failed, line colour waiting). An open release reads like an open pull request: caption line with state and pills, the name at 15px, 620, a byline, then a facts block between soft rules (Tag and Commit chips, the Workflow summary toggle) with the jobs listed under it, failed and running first; a failed build adds an error banner that says what it means for the release. Files follow under 12.5px, 600 subheads, grouped by platform, each a 26px row of mono name, a faint check for a folded signature, and a tabular size, with a download icon on hover; the notes take the pull request description's prose styles. The footer holds the one way forward: Re-run failed jobs (secondary) when the build failed, otherwise Open on GitHub, and Cancel run (ghost, at the right) while it builds, which turns into a danger "Cancel the run?" for four seconds before it acts. A job opens its log in place, with the header turned into a back button.
- **Changes window (tool window)** has a quiet 38px header with the file count, version control system, sync and tool buttons. A compact path filter sits above the scrolling file list. A soft rule separates the commit box at the bottom. Its 12px corners and 12px padding enclose a persistent label and a two-line message that grows as you type. A hint below it uses the appropriate text grade for warnings and locks. Commit fills the action row alongside Commit and push and a More button for amend and shelve.
- **Command palette:** the same floating treatment at 600px wide: a 50px search row at 15px, grouped results in 34px rows, the selected row in Active Wash, matched characters in Mango Ink at 600.

### Inputs / Fields
- **Labelled fields** keep the label and value inside one border with 8px corners, 8px vertical padding and 12px horizontal padding. Place the muted label (12.5px, 560) 4px above the value (13.5px). Optional notes sit beside the label in subtle ink (11.5px). Place hints below the outline and leave 12px between fields. A path and its browse button share the field. A group of separate controls keeps a shared label above individual focus targets.
- **Compact inputs** use the Inset Well for searches, filters and settings rows. A standard single-line input is 32px tall with 8px corners and 12.5px text. Environment variables have column labels, 36px rows and a reveal button inside each masked value.
- **Orchestrator** uses 12px corners and 15px values for the run name, workflow and goal. The goal expands from its label row. Goal and message editors, including Ask Mango, group attachment and dictation controls below a fine rule. A tabular character count sits at the right when there is room.
- **Dropdowns** share the field outline and keep it highlighted while the menu is open. The chevron turns up in accent ink. Keep a single line for settings rows (32px) and toolbar filters (28px). Long values truncate before the chevron.
- **Focus** strengthens the 1px edge from `field-line` at rest to `line-strong` on hover and `focus-ring` when a control inside has focus. The focused field takes Panel Lift, the 2px Mango Wash outline and an accent-ink label. Placeholders use subtle ink. The caret is Ripe Mango.
- **Error** uses `ripe-error` for the edge and `ripe-error-fg` for the label and explanatory text. A form field replaces its hint with an alert.
- **Everything else** uses a 2px `focus-ring` outline at 1px offset for keyboard focus.
- **Switch:** a 30 by 18px pill; off is Active Wash with a strong inset line and a muted thumb, on is Ripe Mango with a Mango Stone Ink thumb.
- **Scheme picker** (Settings > Appearance, "Color scheme", a stacked row): one radio group split into titled groups (Tinted, Gradient, Bold, then plugins' schemes), each title in `text-xs` subtle ink. Each choice is a 46px-tall miniature workspace painted in its own scheme through `data-scheme` and the `--paint-*` tokens (the window ground, an app-ground rail, an island with two faint text lines and an accent button), with the scheme name in `text-xs` subtle ink below. The grid holds a group's nine in one line, else rows of five or three (a container query), so no tile is left alone on a line. Hover strengthens the preview's border; the selected one is ringed with a 2px `accent` outline at 2px offset and its name goes to primary ink at 560; keyboard focus rings it in `focus-ring`.
- **Layout picker** (Settings > Appearance, "Layout"): a radio group of two cards side by side (Panel Lift, 8px corners, an inset `line-soft` ring, `line-strong` on hover), each a 2:1 drawing of the window (Islands: rounded island boxes on the window ground, the chat box with the focus hairline; Classic: the same parts edge to edge with line seams) over a caption of a radio, the name (12.5px, 600) and a hint in subtle ink. The selected card is ringed inside with 1.5px of `accent` and its radio fills; keyboard focus rings the card in `focus-ring` at 2px offset.
- **Path preview:** an Inset Well row showing the resulting path in mono, truncated from the left so the final folder (primary ink, 600) always stays visible.

### Navigation
- **Titlebar (40px):** app mark, sidebar toggle, project switcher (600, with a chevron, opens a menu), branch in mono, then plugins' project marks (a 14px icon and a caption-size label in muted ink, the icon alone under 1180px); a centred command search styled as a quiet field with two keycaps; attention counter, terminal toggle, theme toggle, then 44px-wide window controls whose close button fills with the error colour on hover. The whole bar is a window drag region, on the window ground; the command search is a small chip of island on it (Island ground and edge).
- **Sidebar:** threads only, with no view tabs: a full-width "New chat" button (Panel Lift, soft line, Mango Ink icon, keycaps), then the current project's threads in three sections: the open chats ("Working"), then Settled and Archived, which fold away. The open section grows to fill the list, so Settled and Archived always sit at the bottom of the sidebar. Group headers are 28px, 11.5px at 600, with a rotating caret and a faint count; their actions appear on hover. A thread row is 44px: ripeness dot, title over a one-line status, timestamp at the right that gives way to a "more" button on hover. A chat linked to a pull request (or only to an issue) leads its title with a 13px pull request (or issue) icon in the ripening scale's mark grade for its state, and ends its status line with `#42` at 10.5px in subtle ink at the right, `+1` in faint ink when more are linked; the status word keeps the lead and truncates first. Shown in a pane: Hover Wash. Current: Active Wash and primary ink. The footer is the sidebar's second island (52px, under the chats' island by the gap; in Classic the 1px gap is its top hairline): an account button, then Help and Settings icon buttons. The account button fills the row: the agent mark of the chat on screen, its name (12.5px, 500) over a 10.5px line of plan, one 22 by 4px pill meter and the tightest limit ("84% weekly"). The line and meter are subtle ink and muted fill while there is room, the running grades from 80%, the error grades once used up ("Limit · back in 42m"), and "Not installed" or "Signed out" in the waiting text grade (with a small Sign in button beside it). A narrow sidebar drops the plan name. Help carries a 6px Ripe Mango dot ringed in the rail ground while the running version's changelog is unread.
- **Focus rail (44px):** focus mode's stand-in for the sidebar, on the window ground: a button that leaves focus mode, a short `line` rule, one 32px button per chat in play holding its ripeness dot (the current one on a chip of island), another rule, then New chat. Buttons take the Hover Wash; names and statuses are in each button's label and tooltip.
- **Tool stripe (40px):** the IDE-style tool-window rail at the right edge of the body, on the window ground. 30px icon buttons (Files, Changes, and one for the forge window: GitHub or GitLab, holding Pull requests, Releases and Actions as tabs) stacked from the top in faint ink; Hover Wash on hover; the open tool's button sits on a chip of island (Island ground and edge) with primary ink, as if the window it opened reached out to it (the Active Wash in Classic). Changes carries a small accent-fill pill with the changed-file count, Pull requests one with the number of items linked to the chat in front. Releases carries no count: only while there is news, the environment button's corner mark on the app ground, a turning ring in Ripening Mango while a release builds or a cross in Bruise Red when its build failed. A click opens the tool beside the chats, a second click closes it; Ctrl/Cmd+Shift+E, Ctrl/Cmd+Shift+G, Ctrl/Cmd+Shift+P and Ctrl/Cmd+Shift+R do the same.
- **Tool window:** the open tool beside the chat area, one island, with its own quiet header from the panel inside. The forge window (`AppForgePanel.vue`) is one island whose header holds the forge's name and pill tabs (Pull requests, Releases, Actions; each with its count or running/failed mark); the tab is `toolPanel` itself, so each tool's shortcut opens its tab. Resized from its left edge by the standard handle, which sits in the gap. Slides in from the right over 220ms (margin and opacity).
- **Chat tabs (38px strip, on top of each pane's island):** 28px pill tabs (8px corners, 2px apart) holding a ripeness dot for a chat or a file-type icon for a file or diff, the title, and a close button in faint ink that shows on hover and on the shown tab. Resting tabs are flat in subtle ink; hover takes the Hover Wash and muted ink. The tab a pane shows is lifted onto Panel Lift with an inset `line-soft` hairline; in the pane with the keyboard its title goes to primary ink, in the other it stays a shade quieter in muted ink. In Classic the strip sits on the app ground over a soft hairline.
- **File-type tints:** file icons in tabs and the Files tree take a `--file-*` tint (blue, yellow, orange, green, purple, red) by extension, so a language reads at a glance. Tints are for icons only, never text; unknown types keep subtle ink. A plugin may give file types and special folders its own icons: line glyphs on the same 24-unit grid at 1.75 stroke, tinted only from these tokens; special folders keep the folder outline with a small glyph inside, in plain ink.
- **Bottom panel tabs:** the same 28px pill tabs as the chat strip, on the panel's island: resting flat in subtle ink, the active one on Panel Lift with an inset `line-soft` hairline, primary ink and its icon at full strength (75% at rest). A running configuration's play mark takes the Ripe Lime text grade.
- **Menus:** raised ground, 8px corners, Pop shadow, 4px padding; 30px items at 12.5px with an optional icon column, a second hint line, and either a Mango Ink check or a faint shortcut at the right. The active item gets the Hover Wash. Opens 6px from its trigger, scaling from 97% in 120ms.

## Do's and Don'ts

### Do:
- **Do** take every colour, size, space, radius and duration from `app/assets/css/tokens.css`. Components read tokens only; that is what makes the light theme and the colour schemes work without a single theme or scheme branch.
- **Do** use `accent` with `accent-fg` for fills and `accent-ink` for accent-coloured text and icons (The Fill-or-Ink Rule).
- **Do** use `ripe-*` for marks, borders and washes and `ripe-*-fg` for status words (The Two-Grade Rule).
- **Do** show thread status with the ripeness dot wherever a thread is named, and back it with a status word where there is room.
- **Do** lift surfaces by lightness: ground, island, panel, raised (app, canvas, panel, raised in Classic), with the inset well for code and compact inputs.
- **Do** make a new part of the window an `.island` placed by the frame, and space it with `--island-gap` and `--island-pad` only (The Island Rule, The Frame Spaces Rule).
- **Do** put resize handles and splitters in the gap between islands, centred on it.
- **Do** inset a native webview from its island's rounded corners (The Native Inset Rule), and check every frame change in both Islands and Classic.
- **Do** keep `text-rendering: geometricPrecision` on the root.
- **Do** mark readable or copyable content with `.selectable`; leave chrome unselectable.
- **Do** truncate with an ellipsis and keep a `title` on the element; the frame must hold at 960 by 600px.
- **Do** keep state transitions at 120ms and panel or dialog movement at 220ms on `--ease-out`, and honour `prefers-reduced-motion` (the base stylesheet already collapses durations; "Full" overrides it for the editor caret).
- **Do** let the editor caret glide over `--dur-med` on `--ease-out` whenever the user moves it, typing included, and never on a file switch or a reload. The Smooth caret setting turns it off, and so does Mango's Animations setting when reduced ("Full" overrides the OS).
- **Do** write labels in sentence case and show shortcuts as keycaps.

### Don't:
- **Don't** set text in `accent` or fill with `accent-ink`.
- **Don't** signal status with colour alone, and don't draw status as a plain round dot where the ripeness dot belongs.
- **Don't** introduce a second accent hue within a scheme outside the hue range of its own accent gradient. Colour outside the scheme's accent family (including a gradient scheme's accent ramp) and the ripening scale is reserved for the terminal's ANSI palette, which the Actions job log and the editor's syntax and completion-kind icons also use.
- **Don't** let a scheme touch `ripe-*` or `diff-*` (The Scheme Rule).
- **Don't** put shadows on islands, the composer, rows, tabs, rails or cards in the flow; shadows are for menus, dialogs, the palette, the editor's floating widgets and the jump-to-latest pill.
- **Don't** divide islands with a border or rule; the ground in the gap divides them (The Gap-Not-Line Rule).
- **Don't** give an island, or anything inside one, an outer margin to space it from its edge or its neighbours.
- **Don't** separate surfaces with a border alone when they are at different depths; change the ground.
- **Don't** use monospace for anything that is not code, a path, a branch or terminal output.
- **Don't** write a raw colour, pixel font size or duration in a component when a token exists.
- **Don't** animate anything that is not a state change, work in progress or the editor caret's glide.
