---
version: 1
slug: "app-app-vue"
primary_target: "app/app.vue"
related_targets: []
---

# Workspace shell (app/)

Scope: the whole Mango desktop app: title bar, sidebar, chats, tool windows, terminal, settings, environments, the Orchestrator, plugins. Visitor mode: Operate.

Audience/job: one developer running several coding agents in parallel across local and remote projects; long sessions, mostly dark room, sometimes daylight. Task: start and switch between chats, answer what waits, review and commit changes, use a real shell without leaving the app. Constraints: Tauri webview, custom title bar, keyboard-first, dark and light themes, 960x600 at the least.

The owner asked for a complete redesign with an exact mockup first and approved that mockup on 2026-12-22. It is the authority for layout, measures and wording.

## Direction contract

THESIS: Consistency is the design. One sheet, one row, one field, one tab, one set of edges; a surface is laid out by choosing among them. Refuses the look of assembled parts: cards in cards, tinted panels, controls that differ from screen to screen, icons that hang off their text.
OWN-WORLD: Neutral grays without a tint. A darker ground carries the title bar and the sidebar; everything else lies on one sheet divided by hairlines. The mango accent marks the one next step, status colours say how a chat is doing, and nothing else is coloured. Geist at 13/20, Geist Mono for machine text. Corners 4/6/10, shadows only on what floats.
STORY: The user sees what needs them in one glance at the sidebar, answers it where the chat's composer is, and finds every tool (files, changes, forge, run, environment) as text tabs in one window at the right.
FIRST VIEWPORT: Title bar 40px (sidebar button, mark, project, branch, worktrees; at the right what needs you, run, terminal). Sidebar 304px: New chat, Search, all projects as folders with their chats on tree lines, plugins, account. The sheet: chat tabs, a 776px reading column, the composer. Tool window 360px at the right when open.
FORM: the approved mockup (`.impeccable/mocks/redesign/`, not in git).
SIGNATURE: the ripeness dot, a small mango whose colour and fill level change as a chat ripens, in the sidebar, tabs and menus.
FINISH: finish review, both themes at 1440x900 and 960x600, DESIGN.md and its sidecar in step with the code.
