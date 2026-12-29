<div align="center">

<img src="assets/icon.svg" width="72" height="72" alt="Mango logo">

# Mango

**A desktop workbench for coding agents.**<br>
Run several Claude Code, Codex and OpenCode chats side by side, review and commit what they change,<br>
and keep a real terminal docked at the bottom.

[![Latest release](https://img.shields.io/github/v/release/ReaperMaga/mango?label=release)](https://github.com/ReaperMaga/mango/releases/latest)
[![CI](https://github.com/ReaperMaga/mango/actions/workflows/ci.yml/badge.svg)](https://github.com/ReaperMaga/mango/actions/workflows/ci.yml)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-informational)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[**Download**](https://reapermaga.github.io/mango/guide/install) ·
[**Documentation**](https://reapermaga.github.io/mango/) ·
[**Changelog**](https://reapermaga.github.io/mango/changelog) ·
[**Write a plugin**](docs/plugins.md)

<br>

<img src="docs/public/screenshot.png" width="900" alt="Mango on the desktop, with the same chat in the phone app beside it">

</div>

## Why Mango

Mango is not another agent. It is a calm, keyboard-first workspace around the agent CLIs you already use:
every chat runs your own installed `claude` or `codex`, signed in with that tool's own sign-in. Mango never
sees or stores those credentials. Another model provider's API key (DeepSeek, a coding plan) goes into your
system's keychain, and only to the Claude Code runs that use it.

## Features

- **Parallel chats.** As many chats per project as you like, in tabs or split side by side, grouped by status
  (Open, Settled, Archived) so you can see which ones need you.
- **Other model providers.** DeepSeek, the GLM, Kimi and MiniMax coding plans or any Anthropic-compatible
  endpoint, each as an agent of its own beside your Claude subscription.
- **You decide what an agent may do.** Plan, Ask first, Accept edits or Full auto per chat, with approvals inline.
- **Orchestrator.** Give it a goal that is too big for one chat. It plans small slices, builds them side by side,
  tests each one, has a second model review it, and lands what passes on your branch.
- **Worktrees.** Give a chat its own git worktree and branch, so parallel agents never step on each other.
- **Review and commit in place.** Changes view, side-by-side diffs, branch popup, merge conflict help and a
  commit graph. Works with Git, Unity Version Control (Plastic SCM) and Epic Games' Lore.
- **A real editor and terminal.** Monaco with language servers, a Files view, and a PTY terminal with any shell
  on your machine.
- **GitHub and GitLab built in.** Linked pull requests and issues with their checks, releases, and workflow runs
  or pipelines, through your own `gh` / `glab` sign-in.
- **A browser for agents.** Real web pages in tabs that agents can drive through built-in MCP tools.
- **Remote environments.** Run agents in Incus containers or VMs on your own server over SSH, and pick the
  chats up from another computer or your phone.
- **And more:** voice input with local speech models, MCP servers, plugins, multiple windows, usage limits,
  notifications, self-updates, and English, German and Russian.

Every feature in detail: [Feature reference](https://reapermaga.github.io/mango/guide/features).

## Install

Download the installer for your system from the
[latest release](https://github.com/ReaperMaga/mango/releases/latest):

| Platform | Package |
| --- | --- |
| Windows (x64) | `.exe` installer or `.msi` |
| macOS 11+ (Apple Silicon, Intel) | `.dmg` |
| Linux (x64) | `.AppImage`, `.deb` or `.rpm` |

On first launch, **Get started** checks for Claude Code, Codex, OpenCode and Git, installs what is missing and signs you in.
Platform notes (SmartScreen, FUSE, Gatekeeper) are in the [install guide](https://reapermaga.github.io/mango/guide/install).

## Quick start

1. Open a folder, clone a repository or create a project from the project menu in the title bar.
2. Press `Ctrl/⌘ N` for a new chat, pick Claude Code, Codex or OpenCode, and send a message.
3. Review the result in **Changes** (`Ctrl/⌘ Shift G`) and commit.

`Ctrl/⌘ K` opens the command palette, which reaches everything else. All shortcuts:
[Keyboard shortcuts](https://reapermaga.github.io/mango/guide/shortcuts).

## Phone app

[`mobile/`](mobile/) is a companion app for iPhone, iPad and Android: read, continue and start chats in your remote
environments, review and commit changes, and follow an Orchestrator run on the go. It speaks SSH itself and syncs chats with every computer that opens the same environment.
On Android, download the APK from the [docs](https://reapermaga.github.io/mango/guide/ios#android) (not on Google Play).
See [`mobile/AGENTS.md`](mobile/AGENTS.md) to build it.

## Plugins

Plugins add slash commands, tool windows, colour schemes, checks before a message is sent and more. Install them in
**Settings > Plugins** from the official catalog, any git repository or a local folder. The official ones, such as
[Unity](plugins/unity/), [Planner](plugins/planner/) for documents, databases and optional AI notes, and the [Asset Browser](plugins/asset-browser/), live in [`plugins/`](plugins/). A plugin is trusted code
with the same rights as Mango, so install only ones you trust. To write one, read [docs/plugins.md](docs/plugins.md).

## Development

Mango is Rust + [Tauri 2](https://tauri.app) with a [Nuxt 4](https://nuxt.com) SPA frontend.
You need Node 24, pnpm, stable Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm dev          # UI only at http://localhost:1420, with a mock backend and simulated agents
pnpm app          # the desktop app
pnpm app:build    # release build and installers
pnpm test         # unit tests
```

- [Building from source](https://reapermaga.github.io/mango/development/building): every command,
  cross-compiling the Windows installer, testing agent adapters against the real CLIs
- [Architecture](https://reapermaga.github.io/mango/development/architecture): how the pieces fit
- [AGENTS.md](AGENTS.md): the rules for contributors, human or agent (read it before changing anything)
- [Releasing](https://reapermaga.github.io/mango/development/releasing): versions, tags and the changelog

## Contributing

Issues and pull requests are welcome. Use [Conventional Commits](https://www.conventionalcommits.org/) for
commit messages, branch names and pull request titles (`feat(git): …`, `fix: …`), and run the checks listed in
[AGENTS.md](AGENTS.md#verifying-a-change) before opening a pull request.

## Roadmap

- Multiple-choice questions from agents
- "Always allow" rules for approvals

## License

[MIT](LICENSE) © 2026 ReaperMaga
