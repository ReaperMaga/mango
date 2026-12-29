# Settings

Open Settings with <kbd>Ctrl</kbd> <kbd>,</kbd>, the **Settings** button at the bottom of the sidebar, or the command palette. Press <kbd>Ctrl</kbd> <kbd>,</kbd> again or <kbd>Esc</kbd> to close it. **Back to your chats** at the top of the list closes it too. Workspace shortcuts pause while Settings is open.

The list on the left holds every page, in four groups: **App** (General, Appearance, Editor, Terminal, Shortcuts, Notifications, Voice); **AI** (Agents, Chats, MCP servers); **Code** (Projects, Version control, Environments, Mango Cloud); and **Mango** (Plugins, Archive, Maintenance). Plugins with settings of their own follow under **From plugins**. <kbd>↑</kbd> and <kbd>↓</kbd> move between pages. At the bottom are the version you run and **What's new**, the changelog.

Every page looks the same: a title, then groups of settings with the setting on the left and its control on the right. Lists of things (agents, projects, servers, plugins) are rows too; a row with an arrow opens that thing's own page, and the line above its title leads back.

**Search settings** at the top of the list (<kbd>Ctrl/⌘</kbd> <kbd>F</kbd>) finds settings by their name and description. The results show the matching settings with their controls, so you can change them right there; a page's name in the results opens the page. Pages that are lists (Agents, Projects, Version control, Environments, Plugins, Archive) come up as links. <kbd>Esc</kbd> clears the search.

## General

- **Interface language**: System, English, Deutsch or Русский. Agent replies and terminal output are not translated.
- **Confirmations**: ask before a chat is archived (off by default) and before it is deleted (on by default).
- **Open a project in**: when the window already has other projects open, ask each time, use this window, or open a new window.

## Appearance

With a project open, choose **Settings > Appearance > Edit layout**. Settings closes and the layout builder previews changes in the current window. Drag a panel to an edge or use the controls beside the preview. Place the sidebar and the tool window on either side. Move the terminal panel above or below the main area. Closed panels appear as placeholders. **Reset layout** previews the original positions. **Save** keeps the arrangement for this window. **Cancel** or **Esc** discards the preview.

Under **Status bar**, tick what it shows, then choose **Top** or **Bottom**. With nothing ticked there is no bar. **Usage** shows the active agent’s most-used limit or balance and opens usage details. **Context** shows how full the current chat is. **Changes** counts changed files in the current working copy and opens the Changes view. **Terminals** counts running terminals in this window. **Clock** shows local time.

- **Theme**: Dark, Light or System (follows your computer's light or dark setting). The command palette switches it too.
- **Color scheme**: a swatch for each scheme; the name of the one under the pointer shows beside the label. Mango, the default, is neutral gray. The others tint the background and set the accent color, some with a soft gradient, and plugins can add more. Status colors stay the same.
- **Interface font**: Geist (the default), Inter, DM Sans, Manrope or your system font.
- **Code font**: Geist Mono (the default), JetBrains Mono, Fira Code, Source Code Pro or your system monospace font. It applies to code, paths, the editor and the terminal straight away.
- **Text size**: Small, Default, Large or Extra large. Scales the interface text; the terminal keeps its own size.
- **Corners**: Sharp, Default or Round.
- **Animations**: System (follows your computer's setting), Full or Reduced.

## Terminal

- **Shell for new terminals**: every shell Mango found on this computer. The system default is marked. **Look again** searches again, for example after installing a shell. Terminals that are already open keep their shell. If the shell you picked is no longer installed, new terminals use the system default and the section says so.
- **Font size**: from 9 to 22 px in half-pixel steps. Applies to open terminals straight away.
- **Cursor**: Bar, Block or Underline.
- **Blinking cursor**: on or off.

See [Terminal](./terminal) for the panel itself.

## Shortcuts

Every shortcut in the [shortcut list](./shortcuts) can be changed. Select a key, then press the new combination: it must include <kbd>Ctrl/⌘</kbd>, and Mango refuses a combination that another action has, or that the system and text fields use (copy, paste, undo and the like). <kbd>Backspace</kbd> clears a shortcut, <kbd>Esc</kbd> cancels, the arrow button beside a changed key puts the default back, and **Reset all** at the top undoes every change. Tooltips, menus and the command palette show the keys you chose. <kbd>Ctrl/⌘</kbd> <kbd>1</kbd> to <kbd>9</kbd> (switch tab) and <kbd>Ctrl/⌘</kbd> <kbd>J</kbd> (terminal) stay as they are.

## Notifications

Mango can tell you about a chat while you are in another window, so you can leave an agent to work.

- **Desktop notifications** is the master switch. Off, nothing below applies.
- **Notify me when**: a chat **needs you** (an approval is waiting), **finishes**, or **fails**. If the reply is ready while background tasks are still running, the finish notification gives their count. A new reply can trigger another notification. A sub-agent's chat never sends its own; its parent speaks for it, and stopping a run yourself is not a failure. An [Orchestrator run](./orchestrator) counts like a chat: it tells you when a slice waits for you, and when the run is done.
- **Only when Mango is in the background** keeps quiet while the window is in front. Switched off, you still hear nothing about the chat you are looking at.
- **Show the chat and its reply**: the notification carries the chat's title and the start of the agent's last reply or the command it wants to run. Off, it only says that a chat finished, which keeps your work off a shared screen.
- **Play a sound** uses the system's notification sound.
- **Send a test** shows a notification right away and tells you if the system refused it. On macOS and Windows, notifications must also be allowed for Mango in the system settings.

## Agents

**Mango Orchestrator in chats** controls [starting a run from a chat](./orchestrator#from-somewhere-else) in every project. Choose **Off** (default), **Ask** to look at a draft first or **Automatic** to start planning on direct requests. A run uses agent quota.

Mango runs the agent CLIs installed on your computer, and you sign in with each tool's own sign-in, so your credentials stay with it. Each agent has a row with its state, its plan and how much of its weekly limit is used; the row opens the agent's page, with its version and path, its account and plan, and its usage limits and when they reset.

- **Not found on this computer**: **Install…** opens [Get started](./getting-started#get-started), which runs the vendor's installer for you. If you installed it yourself, press **Check again**.
- **Update**: next to the CLI's version, runs the vendor's installer again in a terminal on the page, which fetches the latest release. Running chats keep going; the next turn starts the new CLI, and the model picker asks it for its models again.
- **Not signed in**: **Sign in** runs the CLI's own login (`claude auth login` or `codex login`) in a terminal right on its page. Finish in your browser; **Open sign-in page** and **Copy link** help when the CLI prints a link. If the page gives you a code, paste it into the terminal and press <kbd>Enter</kbd> (the code may stay hidden as you paste). Mango checks the sign-in again when the command ends.
- **Signed in**: shows the account when the CLI reports one. **Switch account** runs the login again; **Sign out** asks first, then runs the CLI's own sign-out. Chats that use that agent stop working until you sign in again.
- **OpenCode** works as soon as it is installed, with its free models, so it is never "not signed in", and it is billed per provider. Its page lists the connected providers. **Sign in to OpenCode Go** runs the CLI's own login for the OpenCode Go subscription (**Subscribe to OpenCode Go** opens the page to get one; its models are listed as `opencode-go/…` and come first in the model picker), and **Connect another provider** runs `opencode auth login`, which asks which; choose **OpenCode account** to sign in with the account that reports the Go allowance and Console budgets in Usage limits (a Go API key alone reports none). There is no sign-out button: `opencode auth logout` asks per provider, so run it in a terminal. In a remote environment OpenCode is its own component, signed in from the environment's page.

The refresh button next to the CLI checks the agent again, for example after you installed or updated it from your own terminal.

The agent, model and effort new chats start with are set in **Chats**.

### Other providers

Claude Code can also run against another model provider with your API key, as an agent of its own: **DeepSeek** (pay as you go), the **GLM Coding Plan** (Z.ai), **Kimi Code**, **MiniMax**, or a **Custom provider**: any endpoint that speaks Anthropic's Messages API. Your Claude subscription keeps working beside them, so a Claude chat and a DeepSeek chat can run side by side.

- **Add key** opens a password field; **Get a key** opens the page where the provider makes one. The key is kept in your system's keychain (Windows Credential Manager, macOS Keychain, Secret Service on Linux) and Mango never shows it again. **Replace key** and **Remove key** change it.
- **Custom provider** asks for a name, the base URL (`https://`, or `http://` on this computer; without `/v1`, which Claude Code adds), the models (the first is the default), an optional fast model for background work and sub-agents, and whether the endpoint wants the key as `x-api-key` instead of a bearer token.
- DeepSeek's page shows its balance and a **Top up** link; a coding plan's page links to the provider's site, where its usage is shown.

A provider shows up in a chat's agent menu once its key is saved. Providers need Claude Code installed and run in projects on this computer.

- **Use in remote environments** (on a provider's page, off by default, shown once its key is saved) lets the provider run in remote projects too: in chats there, in `/ask`, and in Orchestrator runs. Turning it on asks once. The key is sent over the SSH connection each time an agent starts in the environment and is never stored on the server, but it lives in that agent's process while it runs, so anyone who shares the environment can read it. Use it only on servers of your own. While it is off, a remote project's agent menus leave the provider out and say where to turn it on.

## Chats

- **New chats**: the **Agent and model** an empty chat starts with, effort included, in the same picker as in a chat (each agent keeps its own model and effort, so switching agent brings back that agent's own), and the [permission mode](./chats#permission-modes) every new chat starts with: Plan, Ask first, Accept edits or Full auto. You can still change them in any chat, and a project can set its own.
- **[Approval rules](./chats#approval-rules)** apply to requests across all projects. Add, change or remove an allow or deny rule here. A deny takes priority, including over a project rule. The form says what a rule covers and what it can't.
- **Send with**: Enter sends and <kbd>Shift</kbd> <kbd>Enter</kbd> breaks the line (the default), or <kbd>Ctrl/⌘</kbd> <kbd>Enter</kbd> sends and Enter breaks the line. While the agent works, the same key [queues ordinary messages](./chats#queueing-messages) and sends [quoted replies](./chats#reply-to-a-message) directly when supported.
- **Tool calls**: **Show all**, **Hide successful** (failures stay), **Hide all**, or **Zen** (only the final answers). Approvals, questions and errors always show.
- **Long breaks**: after about an hour, a large Claude Code chat's next message has the whole conversation read again. Mango can ask to compact it first when you return, compact it by itself, or leave it (Off); **Above** sets how large a chat has to be.

## Projects

A list of your projects, open ones first. A project's row opens its page, and the project menu in the title bar ("Project settings") opens the current project's page directly.

- **Name**: shows the project under another name in Mango. The folder is not renamed.
- **Pin**: pinned projects come first in the project lists.
- **Archive**: hides the project from the Recent list and closes it. Its chats and folder are kept, and opening the project again brings it back.
- **New chats**: the **Agent and model** (with its effort) and the **Permissions** a new chat in this project starts with. **Default** follows the environment's or Settings > Chats.
- **[Approval rules](./chats#approval-rules)** apply to this project and its worktrees. They work alongside the rules in Chats.
- **Environment variables**: the project's `.env` files, picked from a list. Every `.env`, `.env.*` and `*.env` at the project root shows up on its own; example files such as `.env.example` stay out unless you add them by name. **New file…** in the ⋯ menu creates one under any name, and **Delete** there removes the one shown (after asking). A file shows as rows of name and value; **Edit as text** in the same menu shows it as it is. Values stay hidden until you press **Show values**. Pasting `NAME=value` lines into a name adds them all, and lines you don't touch, comments and quoting are kept. Changes are drafts until you **Save** (<kbd>Ctrl/⌘</kbd> <kbd>S</kbd>) or **Revert**; if the file changed on disk in the meantime, Mango asks before overwriting it. A file git doesn't ignore gets a warning with **Add to .gitignore**. "Environment variables" in the command palette opens this part directly.
- **Remove project**: asks first, then deletes the project's entry and its chats. Files on disk are not touched.

## Mango Cloud

Connects this computer to a [Mango Cloud](./mango-cloud) you or your team run, to share environments, a Lore server, the Planner's boards and collections of assets. It is optional: without one, the page is only a field for the address.

## Archive

Every chat you archived, newest first, with the project, the agent and when it last changed. **Restore** brings a chat back to the sidebar; the trash button deletes it (after asking, unless **Before deleting a chat** is off in General). With archived chats in more than one project, a menu at the top right filters by project.

## Maintenance

**Updates** shows whether a newer release is out, with **Check now**, **Update and restart** and **Release notes**, and the switch for **Check for updates automatically**. See [Updates](./updates).

**About Mango** shows the version, the commit it was built from, the build date and the Tauri version. Builds run from source with `pnpm dev` or `pnpm app` are marked **Development build**. **Copy version info** copies all of it, which is handy for a bug report.

**What's new**, at the bottom of the list, shows what changed in each version.
