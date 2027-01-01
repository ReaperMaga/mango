---
name: Mango
description: A desktop agent workbench on one sheet of neutral gray, where the only colour says what to do next and how a chat is doing.
colors:
  # Dark theme (default), Mango scheme (default). Source of truth: app/assets/css/tokens.css, same names with a leading "--".
  # Neutrals are written there with a tint multiplier that is 0 in this scheme; the values here are resolved.
  # The other colour schemes are painted in tokens.css and listed in .impeccable/design.json under extensions.schemes.
  bg-app: "oklch(0.1913 0 0)"
  bg-canvas: "oklch(0.2221 0 0)"
  bg-raised: "oklch(0.2603 0 0)"
  bg-inset: "oklch(0.1822 0 0)"
  bg-quote: "oklch(0.2603 0 0)"
  bg-code: "oklch(0.2603 0 0)"
  bg-hover: "oklch(1 0 0 / 0.05)"
  bg-active: "oklch(1 0 0 / 0.09)"
  line-soft: "oklch(0.2850 0 0)"
  line: "oklch(0.3523 0 0)"
  line-strong: "oklch(0.4532 0 0)"
  fg: "oklch(0.9461 0 0)"
  fg-muted: "oklch(0.7316 0 0)"
  fg-subtle: "oklch(0.6434 0 0)"
  accent: "#ff9f43"
  accent-strong: "#ffb063"
  accent-fg: "#261400"
  accent-ink: "#ffb266"
  accent-soft: "rgb(255 159 67 / 0.14)"
  accent-line: "rgb(255 159 67 / 0.45)"
  ripe-idle: "oklch(0.5348 0 0)"
  ripe-running: "#ff9f43"
  ripe-waiting: "#f4d04e"
  ripe-done: "#62bf79"
  ripe-error: "#f0706c"
  ripe-running-fg: "#ffb266"
  ripe-waiting-fg: "#f4d04e"
  ripe-done-fg: "#7fcc92"
  ripe-error-fg: "#f58d89"
  diff-add-bg: "rgb(98 191 121 / 0.13)"
  diff-add-fg: "#7fcc92"
  diff-del-bg: "rgb(240 112 108 / 0.13)"
  diff-del-fg: "#f58d89"
  focus-ring: "#ff9f43"
  scrim: "rgb(0 0 0 / 0.5)"
  # Light theme (:root[data-theme='light']). Same token names in CSS; "-light" exists only in this file.
  bg-app-light: "oklch(0.9581 0 0)"
  bg-canvas-light: "oklch(1 0 0)"
  bg-raised-light: "oklch(1 0 0)"
  bg-inset-light: "oklch(0.9791 0 0)"
  bg-quote-light: "oklch(0.964 0 0)"
  bg-code-light: "oklch(0.954 0 0)"
  bg-hover-light: "oklch(0 0 0 / 0.045)"
  bg-active-light: "oklch(0 0 0 / 0.08)"
  line-soft-light: "oklch(0.9219 0 0)"
  line-light: "oklch(0.8514 0 0)"
  line-strong-light: "oklch(0.7155 0 0)"
  fg-light: "oklch(0.2221 0 0)"
  fg-muted-light: "oklch(0.4495 0 0)"
  fg-subtle-light: "oklch(0.5243 0 0)"
  accent-light: "#ff9f43"
  accent-strong-light: "#f5922f"
  accent-fg-light: "#261400"
  accent-ink-light: "#a34f08"
  ripe-idle-light: "oklch(0.6764 0 0)"
  ripe-running-light: "#ee8420"
  ripe-waiting-light: "#dba800"
  ripe-done-light: "#3a9a54"
  ripe-error-light: "#d54541"
  ripe-running-fg-light: "#964706"
  ripe-waiting-fg-light: "#775b00"
  ripe-done-fg-light: "#25733b"
  ripe-error-fg-light: "#b02c28"
  focus-ring-light: "#dd7518"
  scrim-light: "rgb(0 0 0 / 0.22)"
typography:
  title:
    fontFamily: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "20px"
    fontWeight: 550
    lineHeight: "28px"
  reading:
    fontFamily: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "22px"
  body:
    fontFamily: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "20px"
  name:
    fontFamily: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 550
    lineHeight: "20px"
  second:
    fontFamily: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
  code:
    fontFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: "20px"
rounded:
  xs: "4px"
  sm: "6px"
  lg: "10px"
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
  sheet:
    backgroundColor: "{colors.bg-canvas}"
    rounded: "{rounded.lg}"
  row:
    textColor: "{colors.fg-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "28px"
  row-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg}"
  row-selected:
    backgroundColor: "{colors.bg-active}"
    textColor: "{colors.fg}"
  row-two-lines:
    padding: "6px 8px"
    height: "48px"
  field:
    backgroundColor: "{colors.bg-inset}"
    textColor: "{colors.fg}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 7px"
    height: "32px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-fg}"
    typography: "{typography.name}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-secondary:
    backgroundColor: "{colors.bg-raised}"
    textColor: "{colors.fg}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "32px"
  button-ghost:
    textColor: "{colors.fg-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "32px"
  button-ghost-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg}"
  icon-button:
    textColor: "{colors.fg-subtle}"
    rounded: "{rounded.sm}"
    size: "28px"
  icon-button-hover:
    backgroundColor: "{colors.bg-hover}"
    textColor: "{colors.fg}"
  tab:
    textColor: "{colors.fg-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "28px"
  tab-selected:
    backgroundColor: "{colors.bg-active}"
    textColor: "{colors.fg}"
  menu:
    backgroundColor: "{colors.bg-raised}"
    rounded: "{rounded.lg}"
    padding: "8px"
  dialog:
    backgroundColor: "{colors.bg-raised}"
    rounded: "{rounded.lg}"
    padding: "24px"
  composer:
    backgroundColor: "{colors.bg-inset}"
    typography: "{typography.reading}"
    rounded: "{rounded.lg}"
    padding: "12px 23px"
  message:
    backgroundColor: "{colors.bg-quote}"
    typography: "{typography.reading}"
    rounded: "{rounded.lg}"
    padding: "12px 24px"
  ripeness-dot:
    size: "12px"
---

# Design System: Mango

## Overview

**Creative North Star: "One Sheet"**

Mango is a desktop workbench for running several coding agents at once. The window is a ground with one sheet on it. The title bar and the sidebar stand on the ground; everything that is being worked on (chats, files, diffs, tool windows, the terminal, settings) lies on the sheet, edge to edge, with hairlines between the parts. Nothing is in a card because it is a part of the window; a box is drawn only around something a person writes in, reads as code, or decides on.

The interface is gray. Colour has two jobs: the mango accent marks the one thing to do next, and the status colours say how a chat is doing. Because nothing else is coloured, a yellow line in the sidebar is seen from across the room.

Consistency is the design. There is one row, one field, one tab, one heading, one box, one menu and one dialog, on one grid of edges and four heights. A surface is laid out by choosing among them, not by drawing. `app/assets/css/parts.css` and `app/components/ui/` hold them, and `tests/design.test.ts` fails when a component draws its own.

**Key Characteristics:**
- One sheet (10px corners, a soft hairline, 8px from the window's edges) on a darker ground; parts inside it are divided by 1px lines, never by gaps, cards or shadows.
- Neutral grays with no tint, in three grounds: window, sheet, raised. Fields, code and the composer are cut in.
- The same left edges in every panel: boxes at 8px, icons and headings at 16px, text after an icon at 40px.
- Four heights: 28, 32, 40, 48px. Three corners: 4, 6, 10px. Four text sizes and two weights.
- Status as ripeness: a mango-shaped mark, colour plus fill level, and a word wherever it matters.
- Geist for the interface; Geist Mono only for code, paths, branches and the terminal.

## Colors

Neutral grounds, one accent, a ripening scale. Values live in `tokens.css`; the frontmatter mirrors the default scheme.

### Primary
- **Ripe Mango** (`accent`): a fill. The one primary button of a surface, a ticked box, a switch that is on, the mark on a selected radio, the caret.
- **Ripe Mango Bright** (`accent-strong`): that fill under the pointer.
- **Mango Stone Ink** (`accent-fg`): text and icons on the fill.
- **Mango Ink** (`accent-ink`): the accent as text or an icon: links, the check at the end of a chosen menu row, matched letters in the palette.

### Secondary
The ripening scale. Each status has a mark grade (`ripe-*`: the fruit, a border) and a text grade (`ripe-*-fg`: words).

- **Bare Stem** (`ripe-idle`): an open chat nothing is happening in. **Ripening Mango** (`ripe-running`): working. **Yellow** (`ripe-waiting`): needs you; nothing else in Mango is yellow. **Ripe Green** (`ripe-done`): settled, passed, merged. **Bruise Red** (`ripe-error`): failed, and what destroys something.
- **Diff green and red** (`diff-*`): a quiet row wash with text-grade ink.

### Neutral
- **Ground** (`bg-app`): the window under everything: title bar, sidebar, the 8px around the sheet.
- **Sheet** (`bg-canvas`): the work.
- **Raised** (`bg-raised`): what floats (menus, dialogs, the palette) and secondary buttons.
- **Inset** (`bg-inset`): fields, the composer, code blocks, diffs.
- **Quote** (`bg-quote`) and **Code** (`bg-code`): your own messages on the sheet, and code inside a sentence.
- **Hover** and **Active** (`bg-hover`, `bg-active`): translucent, so they work on every ground. Under the pointer, and selected.
- **Lines:** soft between parts, regular around a box, strong for that box under the pointer and for tree lines.
- **Ink** in three grades: `fg` for what is read first, `fg-muted` for rows at rest, `fg-subtle` for icons, second lines and ages. All clear 4.5:1 on every ground in both themes. On a selected row the third grade steps up to the second.
- **Terminal palette** (`--term-*`): 16 ANSI colours per theme, also used by the Actions log and the editor's syntax. **File tints** (`--file-*`): icons of files only.

### Color Schemes
Settings > Appearance offers other schemes. One sets the hue and tint of the grounds and its own accent family, some paint the grounds with a soft gradient through `--paint-app`, `--paint-sheet` and `--paint-accent`; plugins can add more. No scheme touches a status or diff colour, and no component knows which scheme is on. The picker shows each scheme as a small window with its name, solid ones and gradients under their own heading; a gradient is drawn stronger there than in the window (`--swatch-app`, `--swatch-sheet`), or it would look flat at that size.

### Named Rules
**The Two Jobs Rule.** Colour is either "do this next" (the accent) or "this is how it is going" (a status). An icon, a heading, a count, a category or a selected row is gray.

**The Fill-or-Ink Rule.** `accent` is a fill with `accent-fg` on it. Accent-coloured text and icons are `accent-ink`. In the light theme the wrong one fails contrast.

**The Two-Grade Rule.** A status as a mark is `ripe-*`; the same status as a word is `ripe-*-fg`.

**The Words Rule.** Status is never colour alone and never a filled badge: it is the fruit, and a word in the status ink where there is room.

## Typography

**Interface:** Geist Variable. **Code:** Geist Mono Variable. Both can be changed in Settings.

### Hierarchy
- **Title** (550, 20/28): a page's title, an empty chat's question. One per surface.
- **Reading** (400, 14/22): agent prose, your messages, the composer, a dialog's title (550).
- **Body** (400, 13/20): the interface. Rows, fields, buttons, menus, tabs, settings.
- **Name** (550, 13/20): what a thing is called where it leads a row or a group; the primary button.
- **Second** (400, 12/16): second lines, counts, ages, help under a field, headings in a panel (550).
- **Code** (400, 12.5/20): code, commands, paths, branches.

### Named Rules
**The Two Weights Rule.** 400 and `var(--strong)` (550). Emphasis is a grade of ink before it is weight, and never size.

**The Sentence Rule.** Labels are written the way they are read: sentence case, no spacing, no upper case, no small line above a heading.

**The Machine Text Rule.** Monospace is for code, paths, branches and terminals. Not for labels, numbers or decoration.

**The Quiet Keys Rule.** A shortcut is plain subtle text ("Ctrl N") at the end of its row or in a tooltip. No key caps.

## Layout

The title bar (40px) and the sidebar (304px, 256px in a narrow window, resizable) are on the ground. The sheet holds the chat panes, the tool window at its right (360px, resizable) and the bottom panel under both. Settings takes the same sheet with its own sidebar. The window works from 960 by 600px.

**In a panel** (sidebar, tool window, menu): boxes and hover fills start 8px in, icons and headings 16px, text after an icon 40px; each level of a tree is 16px further in, on tree lines. **In a reading column** (776px: chat, settings, environments): boxes at 0, icons and text at 24px, text after an icon at 48px, the details of a known thing at 208px. **In a dialog:** 24px on both sides.

**Heights:** 28px for a row, tab, icon button or button in a bar; 32px for a field or button in a form; 40px for every bar; 48px for a row with a second line.

### Named Rules
**The Edge Rule.** Every left edge is one of the edges above, and an icon starts exactly where the text above and below it starts: nothing hangs outside its column. The right edge counts too. What ends a row ends on one line, and an icon button is measured by its icon, not its target.

**The One Line Rule.** A row is one line. A second line is for what matters now: what is running, what is missing, what it waits for. Meta is joined with " · ". What is secondary goes into the tooltip or the menu before a name is cut off.

**The Next Step Rule.** A row shows at most one action, the next one. The rest appears under the pointer or in one ⋯ menu. A tool window's own actions sit beside its search.

**The No Empty Column Rule.** Space is not kept for something that is not there: no blank icon column in a menu, and the check of a chosen row is at its end.

## Elevation & Depth

Ground, sheet, raised. Inset is a cut into any of them. Depth is a step of lightness; in the light theme sheet and raised are both white and a floating layer is told apart by its line and shadow.

**The Floating Shadow Rule.** Only what floats has a shadow (`--shadow-pop`): menus, dialogs, the palette, the editor's own popups, something being dragged.

**The Hairline Rule.** Parts of the sheet are divided by one 1px `line-soft`. Never two lines, never a line and a gap, never a coloured side of a box.

## Shapes

6px for controls, rows and tabs; 10px for boxes (the sheet, menus, dialogs, the composer, messages, code blocks); 4px for what sits inside another control. Circles are for radios, avatars and counts on an icon. There are no pills. A person can switch corners off or rounder in Settings (`--radius-scale`).

Icons are Lucide line icons at 16px and 1.75 stroke (14px in panel headings and tab closers). A folder, and a project, is always the same small flat gray folder (`UiFolderIcon`). The system's own shape is the mango: the ripeness dot and the app mark.

## Components

Everything here is a class in `parts.css` or a component in `app/components/ui/`. Resting controls have no fill, the pointer adds Hover, selection adds Active; changes run 120ms.

### Ripeness Dot
The signature (`RipenessDot`, 12px). A lopsided mango whose outline is always drawn and whose flesh fills as the chat ripens: hollow for an open chat, half full and breathing while it works, full yellow when it needs you, a green disc with a check when it is settled, full red when it failed. A result nobody has looked at makes the chat's name strong. Each dot has a text label.

### Rows (`m-row`)
Icon, text, end. `is-two` adds a second line, `is-on` selects, `is-kid` puts it on tree lines (`UiTreeLines`), `m-row__hover` swaps the end for buttons under the pointer. The sidebar, file trees, changes, lists of pull requests, menus and settings lists are all this row.

### Fields
**There is one field.** `UiInput`, `UiSearch`, `UiSelect` and `UiTextarea` share one box (`m-box`): Inset, a `line` border, 6px corners, 32px, text 8px in. The border is `line-strong` under the pointer, `focus-ring` with focus and `ripe-error` when wrong; nothing else changes. In a bar it is 28px. `UiField` puts the label above and the help or the error below. Fields in a form are full width or two equal columns, 16px apart.

Choosing: `UiSegmented` for two to four short words, `UiSelect` for a list, `UiRadio` when each choice needs a sentence. On and off: `UiSwitch` on a settings row, `UiCheckbox` in a form. A native control is never styled by hand.

### Buttons (`UiButton`, `UiIconButton`)
Primary is one per surface. Secondary is Raised with a line; ghost has no fill; danger is red text in a red line, with a quiet red wash under the pointer. 32px in forms, 28px in bars and rows. Icon buttons are 28px, always with a label, which is their tooltip.

### Bars, tabs and headings
`m-bar` is every 40px header. `m-tab` is every tab: 28px, no underline, the chosen one filled with Active. `m-head` is a heading inside a panel, 12px and strong, with its count and actions.

### Tool window (`m-tool`)
Text tabs in the bar (Files, Changes 9, GitHub, Run, a plugin's), then after a separator where the project runs, with its icon and name because it is a place and not a tool; then one row with a search and the tool's icons, then the content, then an optional foot. While it is closed its tools are icons at the end of the last pane's bar.

### Reading page (`m-col`, `m-page`, `m-set`, `m-it`)
A title, groups with a heading, settings as a row with the control at the end (200px for fields, up to 440px for a model and its effort, two fields side by side or, with less room, one over the other), and known things as rows that open in place. Agent prose has no container; your message is a Quote box across the column.

### Composer (`m-comp`)
The Inset box at the bottom of a chat: text at 24px, below it the model with its agent's mark ("Fable 5.2"), the effort ("High effort") and the permission mode ("Ask first") as text, each opening its own menu, then attachments, dictation and send. In a narrow pane the effort is its level alone ("High"), then the three stand on a line of their own. What a chat waits for sits on top of it as one strip with its buttons (`m-strip`): an approval, a question, a plan, a pause.

### Menus and dialogs
Menus open under their control, or over it where there is too little room, do not jump, and stay while the text behind them scrolls: Raised, 10px corners, rows at 28px. A second line only when it says something; it wraps and is never cut, and the icon, the quiet words and the check stay level with the name. What a choice means right now is one line at the foot, under a hairline ("Starts a new conversation"). Dialogs are Raised, 24px inside, actions at the right with the primary last. Both register with `useOverlay`, because native browser views would cover them.

### Model picker (`ModelPicker`, `EffortButton`, `ModelField`)
Wherever a model is chosen it is these two menus side by side: the agents (264px), and beside them the models of one (304px), at first those of the agent in use. Pointing at another agent shows its models and picks nothing; the row they belong to keeps Hover while the pointer or the keys are in them. An agent's row ends with the model in use, or with what is missing ("Install…"); where that is too long it is cut, never the agent's name. A model has a second line on what it is for; older versions and the models of OpenCode's providers are single lines under a heading. More than 12 models get a search on top. A list that goes on ends in the middle of a name, never between two rows.

The effort is a menu of its own beside the model, each level with a second line; a model without levels has none. The model the agent runs by itself says "Default" at its row's end, and so does the level. In settings both are fields, "Default" is the first row, and the field says what it comes to: "Default (Opus 5.6)".

### Orchestrator run
Setup and the plan share one reading column. Setup is a question, the box for the goal, and a line of quiet choices under it. The plan has a title, one gray line of facts and a plain list in plan order. While the planner works, the goal stands over the list as a Quote box. Changing the plan by hand takes the list's place, each line edited where it stands.

On the desktop a run with slices opens on the Map by default during the build and when done. The title, project and branch stand beside a line of progress marks, one per slice, the count done and the time. What needs an answer and Pause are at the right. The ⋯ menu switches between Map and list and offers the Office during a live build.

Dependencies run left to right on a faint 20px dot grid on Inset, top to bottom when the drawing has less than 736px across. A slice has an icon and up to two lines of title, then a ripeness dot, the state in its text grade and the time where it fits. A slice yet to start has a dashed outline and dashed lines coming in. Hover or keyboard focus brings out the lines both ways. Selection holds a solid outline and a little of the same colour inside. Activity folds up under the drawing and can follow just the selected slice.

The Map keeps the details at the right across a hairline, with the question box at their foot. Below 660px of page width the details take the drawing's place on request, with a way back. If the Run tab of the tool window is already in view, it alone shows the details and the box goes under the map. The list and the Office open details in Run. A slice has Overview, Files and Chat tabs. Problems, checks and dependencies belong in Overview.

In the list, text and dots start at 24px, text after a dot at 48px, row fills at 12px. A row is 40px, or 60px with a second line: the title at 14px, the line at 13px. In the plan the line is gray and says what a slice brings. Later it stands only under a slice at work, in gray, and under one that waits for the person, in `ripe-waiting-fg` ("Waiting for you"); one that was left out says so. For done and not begun the dot is enough. Titles are `fg` in the plan, at work, waiting or open, else `fg-muted`.

The box asks one question at a time: its name at 14px and strong, a gray sentence, pictures if there is something to look at, and "1 of 2" at the right when there are more. The answers stand at the end of the text's line, the best one last, and under it when the box is 600px or less. At most one button is filled: the best answer, or Send once something is written, which takes the answers' place. One that is no advice ("New goal", "Let the agent decide") is Raised. The empty field says whom the words are for.

What happened, the whole run and the review rules (a dialog) are in the ⋯ menu beside the title. Runs with a team, the earlier kind, still open and keep their graph page (`OrchestratorRun.vue`); nobody can start one.

## Do's and Don'ts

### Do:
- **Do** build from `parts.css` and `components/ui/`; scoped CSS is for what they cannot know (a graph, a diff, an image viewer).
- **Do** take every colour, size, weight, corner, shadow and duration from a token.
- **Do** measure edges: icons in one column share one x, and so do the ends of rows.
- **Do** write an empty state as one sentence and, if it helps, one button.
- **Do** check both themes at 1440 by 900 and 960 by 600px, with long names.
- **Do** mark what a person may copy as `.selectable`; the rest of the interface is not selectable.
- **Do** honour `prefers-reduced-motion`; motion shows a change of state or work going on, nothing else.

### Don't:
- **Don't** write a raw `<input>`, `<textarea>` or `<select>`, or draw a checkbox, switch, dropdown or tab strip.
- **Don't** put a section into a card, tint a panel, or add a chip, pill, badge or coloured side.
- **Don't** colour an icon because it looks empty, and don't put a dot beside one.
- **Don't** outline the pane that has focus.
- **Don't** animate folding: things open at once.
- **Don't** explain a label with a paragraph.
