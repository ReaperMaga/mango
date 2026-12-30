# Chats and agents

A chat is one conversation with one agent in one project. You can run as many as you like at the same time.

Use **Copy code** at the top right of a code block to copy it without the surrounding reply. For blocks of 12 lines or more, the same button also appears at the bottom right.

## Jump to a prompt

Each dot in the left margin represents one of your prompts, with the oldest at the top. Hover over a dot to preview the prompt, then click to jump to its start. The larger dot follows your place as you scroll. If the dots fill the margin, scroll over them to see more.

With a dot focused, use <kbd>↑</kbd> and <kbd>↓</kbd> to preview nearby prompts or <kbd>Home</kbd> and <kbd>End</kbd> to reach the first and last. Press <kbd>Enter</kbd> to jump.

Click an absolute file link outside the project to preview common text files such as logs, Markdown, CSV, JSON, configuration files and source code (up to 5 MB of UTF-8 text). Remote chats read these files and pictures from their own environment. The preview is read-only. Remote HTML and SVG open as source text.

## Agents

Mango drives three agent CLIs:

| Agent | Command | How Mango runs it |
| --- | --- | --- |
| Claude Code | `claude` | Streams JSON over stdio; on this computer its process is kept between turns, and a new one resumes with `--resume` |
| Codex | `codex` | A `codex app-server` process (JSON-RPC over stdio) is kept between turns on this computer; a new one resumes on the same Codex thread |
| OpenCode | `opencode` | Free models work as installed; models are `provider/model`, listed by the CLI. Also runs in remote environments (install it there first) |

Mango starts your installed CLI in the project folder for each turn and shows what it streams: text, thinking, tool calls (reads, edits, writes, commands, searches, web requests, sub-agents), diffs of the files it changes and the output of commands it runs. Each finished turn shows how long it took. On this computer the CLI process (or Codex's app-server) is kept for a while between turns of a chat, so a new message starts without starting the CLI again; changing the chat's settings, model, effort or mode, or a new process, resumes the same session.

Because the CLI keeps its own session, a conversation picks up where it left off on the next turn and after you restart Mango. The agents keep their session files where they always do (`~/.claude`, `~/.codex`).

### Changing agent or model

Three buttons under the message box say how the chat runs: the model, such as "Opus 5.6", its [effort](#effort) and the [permission mode](#permission-modes). Each opens a menu of its own.

![A chat with sample data and its model menu open: the agents, and beside them Claude Code's models, the newest first, with a search field. Below are the buttons for the model, the effort and the permission mode](/model-menu-dark.png){.dark-only}
![A chat with sample data and its model menu open: the agents, and beside them Claude Code's models, the newest first, with a search field. Below are the buttons for the model, the effort and the permission mode](/model-menu-light.png){.light-only}

The first menu (<kbd>Ctrl/⌘</kbd> <kbd>Shift</kbd> <kbd>M</kbd>) lists your agents, and each opens its models beside it. Looking at another agent's models changes nothing until you pick one. An agent that is not installed, or a provider without a key, says so and leads to where you set it up.

Models are listed newest first, as the CLI offers them to your account. OpenCode's are grouped by provider, and Claude Code's earlier versions stand under **Older versions**. A long list has a search field: type part of a model's or a provider's name.

The model marked **Default** is the one the CLI runs by itself in this folder. A chat follows the CLI's own settings, so a newer default there also reaches it, until you pick a model: then it keeps that one. In settings, **Default** is a row of its own for the model and for the effort, and says what it comes to now.

You can change the model at any time; it applies from the next message. Picking another agent's model moves the chat to that agent, which starts a fresh conversation (each CLI only knows its own history), and has to wait until the running turn is done.

The same menu sets what new chats start with (Settings > Chats, a project's page, an environment's page) and the models that build and review for the [Orchestrator](./orchestrator).

### Effort

The second button (<kbd>Ctrl/⌘</kbd> <kbd>Shift</kbd> <kbd>J</kbd>) sets how much the model thinks before it answers. Low is quickest; higher levels take longer, use more of your plan and suit harder work. The levels depend on the model, and a model that has none has no such button. The level marked **Default** is the one the CLI uses by itself, and the chat's until you choose another. A change applies from the next message.

### Asking another agent

`/orchestrator <goal>` hands a goal to the [Mango Orchestrator](./orchestrator#from-somewhere-else) in this project. Turn it on in **Settings > Agents**. Choose **Ask** to look at the draft first or **Automatic** to start planning on direct requests. For example, type `/orchestrator Add pagination and test the last page`. You can keep chatting while the run works.

`/ask <agent> <question>` asks another agent or provider, with any of its models (`/ask codex:gpt-5.5 …`), with this chat's conversation as context. It answers in a chat of its own, listed under this one in the sidebar, and its answer comes back here; this chat's own agent sees the exchange with your next message. With **Settings > Agents > Let agents ask other agents** switched on, the chat's agent can call other agents itself through Mango's `mango-agents` tools (off by default, since each call uses the other agent's account). See the [feature reference](features.md#asking-another-agent).

## Permission modes

The third button under the message box (<kbd>Ctrl/⌘</kbd> <kbd>Shift</kbd> <kbd>K</kbd>) sets how much the agent may do before it checks with you. It applies from the next turn, so you can tighten or loosen it in the middle of a chat. The default for new chats is in **Settings > Chats**.

| Mode | What it means |
| --- | --- |
| **Plan** | Read-only. The agent explores and proposes a plan; it changes nothing. |
| **Ask first** | The agent asks before every edit and every command. |
| **Accept edits** | The agent edits files without asking, and still asks before commands. |
| **Full auto** | The agent never asks. It edits files and runs commands on its own. Use with care. |

Each mode maps onto the CLI's own permission system, so the exact behaviour follows the agent:

| Mode | Claude Code | Codex |
| --- | --- | --- |
| Plan | `--permission-mode plan` | read-only sandbox, never asks |
| Ask first | `--permission-mode default` | asks for every file change and command (`untrusted`), runs inside the workspace sandbox |
| Accept edits | `--permission-mode acceptEdits` | edits and sandboxed commands run without asking; a command that has to leave the sandbox (network, writing outside the project) asks first |
| Full auto | `--permission-mode bypassPermissions` | never asks and is not sandboxed: edits, network commands and writes outside the project all run on their own |

Codex has no "edits free, every command asks" setting, so **Accept edits** uses the closest one.

## Approvals

When an agent asks for permission, the card shows the request and its reason. Choose **Allow once** or **Deny**. While you decide, the chat shows **Needs you**. Click **1 needs you** in the title bar to jump to a waiting chat.

### Approval rules

For a request you expect to see again, choose **Always allow…**. Check the proposed patterns before saving. For example, `git clone` also matches a clone from a different URL into a different folder. You can narrow the prefix, keep **This project** selected, or choose **All projects**. **Save and allow** approves the current request and applies the rules to matching requests already waiting in other chats.

Click a rule under a completed request to open its settings. You can also add, edit or remove rules in **Settings > Chats** for all projects or **Settings > Projects** for one project. To refuse matching requests automatically, add a **Deny** rule. A denial in either list takes priority. When two rules allow the same action, the chat shows the project rule.

| Rule | What it covers |
| --- | --- |
| Command | A prefix of whole words. `pnpm test` covers `pnpm test --run`. Each command in a chain, pipeline or command substitution needs a match. Output redirected to a file also needs a file rule. |
| Edit files, Create files | Paths relative to the chat’s project or worktree. `src/**` includes subfolders, `src/*.ts` covers one level, and `**/*.md` includes Markdown files at any depth. An allow distinguishes new and existing files. A deny covers both. |
| Web page | An exact host such as `example.com`, or `*.example.com` for its subdomains only. |
| Web search | All web search requests. |
| MCP tool | One server and tool, or `*` for all tools on that server. |

Rules are saved on this computer. They answer requests the CLI sends in **Ask first** and **Accept edits**. They cannot stop actions that the CLI runs without asking. A command rule checks the invocation only. A program or script can itself change files or use the network, so choose narrow prefixes.

Mango asks you about plans, extra permissions, questions, unclear commands and requests it cannot identify. Command rules only allow POSIX shell commands on POSIX paths. File rules cannot automatically allow writes outside the chat’s folder, through symlinks, or to protected paths such as `.git`, `.env` files, keys, certificates and agent settings.

## Statuses

Every chat shows its status with a small mango in the sidebar and on its tab.

| Status | When |
| --- | --- |
| **Open** | A new chat, or a finished turn waiting for your next message. While an agent runs, the mango is half full and the row says what it is doing. |
| **Needs you** | An approval or a question is waiting. Only a run sets this. |
| **Failed** | The run failed (for example the CLI is missing, not signed in, or crashed). Only a run sets this. |
| **Settled** | You marked the chat as done. |
| **Archived** | You put the chat away. |

A chat never settles by itself: every finished turn leaves it **Open**. When you are done with a chat, press the check mark that appears on its sidebar row (**Settle**); **Reopen** brings it back. The mark is disabled while the agent is still running.

A chat with a result you have not looked at yet has a bold name, so you can see at a glance where something new is.

## The sidebar

The sidebar shows all projects open in this window, each with its chats below it. A row is one line; it gets a second line only while something matters: what the agent is running, that it needs you, or that it failed.

- **New chat** starts one in the active project. The **+** on a project's row starts one there. **Search** opens the command palette.
- Click a project to fold or unfold it. A folded project shows how many of its chats need you, failed or are running.
- A project shows its first chats and, below them, **2 more**, which shows the rest. Chats that need you, are running or are open on screen always show.
- Settled and archived chats leave the list. Right-click the project and choose **Show settled chats** or **Show archived chats** to see them at its end; click their **Settled** or **Archived** row to put them away again.
- The **+** beside **Projects** opens a folder (on this computer or in an [environment](./environments#projects-in-an-environment)), creates a project or clones a repository.
- A plugin whose main view is a tab, such as Planner, has its own row under **Plugins**.

Right-click a project or use its **…** menu for a chat in a worktree, an Orchestrator run, renaming it in Mango, its settled and archived chats, a window of its own, project settings or Close.

### Showing one project

To look at a single project, choose the focus button on its row (**Show only** and its name). The sidebar then lists that project's chats alone, with Settled and Archived at the bottom. **All projects** at the top goes back. Your tabs, splits, terminals and running agents stay as they are.

### Arranging chats

New chats arrive on top. Arrange them by hand by dragging a row, with <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd> on a focused row, or with **Move up** / **Move down** in the row's menu.

### The chat menu

The **…** button on a row, or a right-click on it, opens:

- **Rename**: edit the title in place (<kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels). Otherwise a chat is named after its first message.
- **Open to the side**: show it in the second pane of a split.
- **Move up** / **Move down**.
- **Open** / **Settled** / **Archived**: set the status by hand.
- **Remove worktree…** (**Remove workspace…** for Unity VCS): for a chat in its own worktree (see [below](#the-worktrees-popup)).
- **Delete chat**.

Right-click the sidebar's empty space for **New chat**, **New chat in a worktree**, opening a folder and **Hide sidebar**.

An archived chat has an **Unarchive** button on its row. Sending a message in an archived chat also brings it back.

## Tabs and split view

Every chat you open becomes a tab above the chat area. <kbd>Ctrl</kbd> <kbd>1</kbd>…<kbd>9</kbd> switch to a tab, <kbd>Ctrl</kbd> <kbd>W</kbd> or a middle click closes one, and <kbd>Ctrl</kbd> <kbd>N</kbd> or the **+** starts a new chat. Closing a tab does not delete the chat; it stays in the sidebar. Drag any tab (a chat, file, diff, browser or terminal) along the bar to reorder it, onto the other pane's bar to move it there, or onto the right side of the chat area to split.

<kbd>Ctrl</kbd> <kbd>\\</kbd> (or the split button at the right of the tab bar) splits the chat area into two panes; press it again to close the split. Drag the divider to resize the panes; double-click it to make them equal. Diffs from the [Changes](./changes) view open as tabs in the same area, so you can read a diff next to the chat that made it.

## Worktrees: chats that work in parallel

Several chats in one project normally share the project folder, so two agents editing at the same time can step on each other. A chat can instead get its own **git worktree**: a folder of its own on a branch of its own, made beside the repository (`<repo>.worktrees/<branch>`). Its agent works only there, and your project folder is left alone. Think of a worktree as a task's working copy: a branch plus a folder, made for chats.

Start one with <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>N</kbd>, a project's **…** menu in the sidebar, **In a new worktree** on an empty chat, or **New chat in a worktree** in the command palette. Nothing is made until you send the first message, and the chat says so under its composer, with the branch the worktree will start from: the project's current branch, or another one you pick there. On the first send Mango names a new branch after the message (`fix-the-login-redirect`, with `-2` … when taken), adds the worktree from that branch and starts the agent there.

Git does not put the files it does not track into a new worktree, so Mango copies the project's env files over: every `.env`, `.env.*` and `*.env` (the names Settings > Projects > Environment variables lists, example and template files left out) that git ignores or does not track, anywhere in the project (`apps/web/.env` too), at the same place. It never looks inside folders git tracks nothing in (`node_modules`), never replaces a file the worktree already has, and never follows a link out of the project. The chat's note says which files were copied, and which could not be; their contents never leave the backend. In a remote project this happens inside the environment. Unity VCS workspaces get nothing copied. Mango remembers that branch as the worktree's base, on this computer: it is what the worktree is compared with, updated from and merged into later. A worktree made outside Mango (or by an older Mango) uses the project folder's branch.

What you look at follows the chat in front of you, however you got to it (the sidebar, a tab, the other pane of a split, the command palette, the focus-mode rail, the title bar's activity list): the title bar shows that chat's branch and worktree, and the [Changes](./changes) and Files tool windows, the branch popup, new terminals and run configurations work in its folder. With two panes split, the active pane decides. Worktree chats show their branch on their sidebar row and a small mark on their tab.

An agent can also make a worktree on its own, with `git worktree add` in its shell (or Claude Code's EnterWorktree). Its chat follows it there once git lists the new folder, as if Mango had made it: the title bar shows that branch, and the next messages run in it. If the agent later removes that worktree, the chat goes back to the project folder.

### The Worktrees popup

Beside the branch in the title bar, a second widget says where the folder in view is: **Project folder**, **Worktree** (or the worktree's folder name, when it differs from its branch), with how many worktrees the project has; before there are any it reads **Worktrees**. When the title bar runs short of room it keeps only its icon, and its tooltip gives the full path. Click it, press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>W</kbd>, or pick **Show worktrees** in the command palette (or **Show in Worktrees** in the Changes view's strip) for the **Worktrees** popup. It lists the project folder first, then each worktree, one row each:

- its **branch**, and what it was made from (**from main**),
- how far apart they are: <kbd>↑</kbd> commits the base doesn't have yet, <kbd>↓</kbd> commits on the base not here yet,
- how many files have uncommitted changes (or **no changes**),
- one plain state when one applies: **merged** (everything committed here is in its base, squash and rebase merges included: merging it again would change nothing), **folder gone**, **locked** (Claude Code locks the worktrees it works in), or a count of **conflicts**; the one in view has a tick,
- the chats working in it with their status; click one to go to it.

Click a row to go to its latest chat (or a new chat there when it has none); the popup closes and everything that follows the chat in view moves there. Its **…** button, a right-click, or <kbd>Shift</kbd> <kbd>F10</kbd> opens everything that can be done with it: **Go to its latest chat**, **New chat here**, **Update from** its base (merges the base's new commits into it), **Merge into** its base (in the folder that has the base checked out, usually the project folder), **Open pull request** (pushes the branch first), **Open terminal here**, **Show in Explorer** (Finder, the file manager), **Copy path** and **Remove worktree…**. <kbd>↑</kbd> <kbd>↓</kbd> move between rows and their chats, <kbd>Enter</kbd> goes there, <kbd>Delete</kbd> asks to remove one and <kbd>Esc</kbd> closes the popup.

**Remove worktree…** deletes the worktree's folder. The branch and its commits stay, so you can still merge it or open a pull request from it. If the worktree has uncommitted changes Mango says so, and removing it anyway is a separate second step. A worktree a chat is still working in can't be removed; chats that worked there carry on in the project folder. The same question comes from a chat's menu and from the Changes view.

If Git leaves files behind while removing a local worktree, choose **Review cleanup?** in the notification after a merge or bulk cleanup. The removal dialog shows the folder and asks you to confirm **Force delete** before permanently deleting the remaining files. Close programs using those files before retrying: force cannot override an operating-system file lock. Mango remembers the verified folder until it exits, even if Git already unregistered it, and refuses cleanup if the folder was replaced or now belongs to another repository. Folders left by an earlier Mango session need manual cleanup.

What happens to a worktree whose work is merged is **Remove the merged worktree** in Settings > Version control > After merging. With **Ask first** (the default), merging its pull request through Mango or **Merge into** its base offers to remove it right then, and a worktree found merged later (merged on the site, then pulled) is offered when the last open chat in it is settled, archived or deleted, once; nothing goes unless you click **Remove worktree**. **Always** removes it as soon as Mango sees it merged and says so; **Never** offers nothing. It goes only when it is a linked worktree whose folder is there, not locked, with nothing uncommitted, no conflicts and no chat working, waiting on an approval or waiting for its worktree there; otherwise it stays, and after a merge done in Mango a notice says why. The branch stays (the **Delete the merged branch** row decides about it). Worktrees that are not merged are left alone: the popup shows them.

Beside **+** (a new chat in a new worktree) and Refresh, the **…** in the popup's header has **Clean up finished…**, which lists the worktrees that are merged, have nothing uncommitted and no chat working in them, and removes them once you confirm the list, and **Forget gone folders**, for worktrees whose folder was deleted outside Mango. How each worktree stands is read when the popup opens, when you press Refresh, after a git action and when a chat in the project stops working; nothing polls in the background, and in a remote project it is one round trip.

In a [Unity Version Control](./unity-vcs#a-workspace-per-chat) project the same commands give a chat its own workspace instead of a worktree.

## Reply to a message

Hover over one of your prompts or a finished agent response and click **Reply**. Mango highlights the message and shows a preview above your draft. Type your follow-up and send it as usual. The conversation continues at the bottom, with the original message quoted above your follow-up.

While Codex or Claude Code is working, a reply goes straight to the running agent for its next step. Other messages in the queue stay there. If the agent can no longer take the addition, Mango sends it on the next turn.

Click the quote to jump back to the original. While writing, use **Cancel reply** or press <kbd>Esc</kbd> to remove the quote and keep your draft.

## Queueing messages

While the agent works, press <kbd>Enter</kbd> or click the send arrow to queue an ordinary message above the input. Queued messages wait until the current turn finishes. [Replies](#reply-to-a-message) go directly to agents that accept live input.

- Click **Steer now** on a message to give the agent that extra context at its next step. The current reply continues and the other messages stay in order. This option appears when the agent supports live input. Slash commands wait for their own turn.
- Click **×** to remove a message from the queue.
- **Stop** or <kbd>Esc</kbd> interrupts the reply and holds the queue until you send another message.

## Drafts

Text you have typed but not sent is kept per chat, so switching tabs or panes never loses it. Drafts live in memory: they do not survive quitting Mango.

## Where chats are stored

Chat history, tabs and preferences are stored in the app's local storage on your computer. The agents keep their own session files as usual.
