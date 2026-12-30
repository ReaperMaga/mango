# Getting started

This page walks through the first launch: setting up an agent, opening a project and starting a chat. It assumes you have [installed Mango](./install).

## Get started

The first time Mango starts, it opens **Get started**. It lists Claude Code, Codex, OpenCode and Git, with what Mango found for each:

- **Ready**: installed and signed in. The row shows the account.
- **Installed**: Git is there.
- **Not signed in**: installed, but not signed in yet. **Sign in** runs the CLI's own login (`claude auth login` or `codex login`) in a terminal inside the dialog. Finish in your browser; if the page gives you a code, paste it into the terminal and press <kbd>Enter</kbd>.
- **Not installed**: **Install** runs the vendor's own installer in a terminal inside the dialog. The row shows the exact command before you press it:

| Tool | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` (PowerShell) | `curl -fsSL https://claude.ai/install.sh \| bash` | same as Linux |
| OpenCode | `npm install -g @opencode/cli` (PowerShell) | `curl -fsSL https://opencode.ai/v2/install \| bash` | same as Linux |
| Codex | `irm https://chatgpt.com/codex/install.ps1 \| iex` (PowerShell) | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh` | same as Linux |
| Git | `winget install --id Git.Git -e --source winget` | `sudo apt-get install -y git` (or `dnf`, `pacman`, `zypper`) | `brew install git`, or Apple's Command Line Tools |

An installer may ask you something, such as your password for `sudo` or a WinGet agreement: answer it in the terminal. On Windows the Git installer may also ask for permission in a separate window. When Mango has no installer it can run (for example on Linux without `curl`), the row links to the tool's download page instead.

One agent is enough; Git is for the [Changes](./changes) view and cloning. While an installer or a sign-in runs, the dialog stays open; **Stop** or **Cancel** ends it. Then press **Done**, or **Skip for now** if you want to set things up later. If you quit Mango before closing the dialog, it opens again on the next launch.

To open it again, choose **Get started** in the command palette (<kbd>Ctrl</kbd> <kbd>K</kbd>), or **Install…** on an agent that is not installed in **Settings > Agents**.

## The start screen

With no project open, Mango shows its start screen:

- **Open folder** (<kbd>Ctrl</kbd> <kbd>O</kbd>): work on a project that is already on disk.
- **Open folder in environment**: the same in one of your [environments](./environments), once you have one.
- **New project** (<kbd>Ctrl</kbd> <kbd>N</kbd>): create an empty folder, with git if you want it.
- **Clone repository**: clone from GitHub or any git remote.
- **Recent**: projects you opened before, with their current branch. Remove one with the **×** on its row or the <kbd>Delete</kbd> key.

If no agent CLI is installed, the footer says so and opens **Get started**.

On macOS-style keyboards <kbd>⌘</kbd> takes the place of <kbd>Ctrl</kbd> throughout Mango.

### New project

Give the project a **Name** and a **Location** (or **Browse…**). Leave **Initialize git repository** on to run `git init` in the new folder. The dialog shows the full path it will create before you press **Create project**.

### Clone repository

Paste the **Repository URL**, pick a **Destination** folder, and optionally a **Folder name** (it defaults to the repository name). Mango runs `git clone` and shows git's progress live. If the clone fails, the error and git's output stay in the dialog and the button changes to **Try again**.

Git never waits on a password prompt inside Mango. For private repositories, set up access the way you normally do (an SSH key or a credential helper).

## The workspace

Once a project is open the window has these parts:

- **Title bar**: the sidebar button, the project menu, the branch and the worktrees; at the right what needs you, the run configuration and the terminal button.
- **Sidebar** on the left: **New chat**, **Search** (the command palette), and all your open projects with their chats. Click **Plugins** below the projects to hide or show the plugin list. At the bottom are your agent with its plan and usage, Help and Settings.
- **Chats** in the middle: tabs, one pane or two side by side.
- **Tool window** on the right: Files, [Changes](./changes), GitHub or GitLab, the Orchestrator run, the project's environment and plugins, as tabs of one window. While it is closed, their icons are at the end of the tab bar.
- **Terminal** at the bottom, toggled with <kbd>Ctrl</kbd> <kbd>J</kbd>. See [Terminal](./terminal).

You can have several projects open; the sidebar lists them all, and the project menu in the title bar switches between them.

## Your first chat

An empty chat pane asks "What should we work on in *project*?" with a large message box. Below the box, three suggestions fill it in for you: explain the project's structure, run the tests and fix what fails, or review uncommitted changes.

Before you send, check the three buttons under the message box:

1. **Agent and model**: Claude Code, Codex or OpenCode, and which of its models, newest first. The one marked **Default** is what the CLI uses by itself. An agent that is not installed is marked so.
2. **Effort**: how much the model thinks before it answers. Higher levels take longer and suit harder work. See [effort](./chats#effort).
3. **Permissions**: how much the agent may do without asking. New chats start with the default from **Settings > Chats**. See [permission modes](./chats#permission-modes).

Type your request and press <kbd>Enter</kbd> to send (<kbd>Shift</kbd> <kbd>Enter</kbd> adds a line). The chat gets its title from your first message, and the agent's reply streams in: text, thinking, the files it reads and edits (with diffs), and the commands it runs (with their output).

To stop a running turn, press <kbd>Esc</kbd> in the chat or the stop button where the send button was.

## Next

- [Chats and agents](./chats): statuses, approvals, tabs and split view.
- [Changes](./changes): review and commit what the agent did.
- [Keyboard shortcuts](./shortcuts).
