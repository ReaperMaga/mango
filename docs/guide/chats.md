# Chats and agents

A chat is one conversation with one agent in one project. You can run as many as you like at the same time.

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

The button under the message box (the agent's mark, then the model, effort and permissions) opens a menu with **Agent**, **Model**, **Effort**, **Permissions** and **Context**, one step deeper each; it works at any time, and a switch of agent waits until the turn is done. Switching a chat to the other agent starts a fresh conversation with that agent (each CLI only knows its own history) and resets the model to **Default**.

| Agent | Models |
| --- | --- |
| Claude Code | Default, Opus, Sonnet, Haiku |
| Codex | Default, GPT-6-Luna, GPT-5.6-Terra, GPT-5.6-Luna |

**Default** means whatever the CLI itself is configured to use.

## Permission modes

**Permissions** in that menu sets how much the agent may do before it checks with you. It applies from the next turn, so you can tighten or loosen it in the middle of a chat. The default for new chats is in **Settings > Chats**.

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
| Full auto | `--permission-mode bypassPermissions` | never asks, but stays sandboxed to the project: a command that needs more fails instead of escalating |

Codex has no "edits free, every command asks" setting, so **Accept edits** uses the closest one.

## Approvals

When an agent asks for permission, the card shows the request and its reason. Choose **Allow once** or **Deny**. While you decide, the chat shows **Needs you**. Click the marker in the titlebar to jump to a waiting chat.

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

Every chat shows its status with a small dot in the sidebar and on its tab.

| Status | When |
| --- | --- |
| **Working** | A new chat, an agent running, or a finished turn waiting for your next message. |
| **Needs you** | An approval is open. Only a run sets this. |
| **Failed** | The run failed (for example the CLI is missing, not signed in, or crashed). Only a run sets this. |
| **Settled** | You marked the chat as done. |
| **Archived** | You put the chat away. |

A chat never settles by itself: every finished turn lands back on **Working**. When you are done with a chat, press the check mark on its sidebar row (**Mark as settled**); press it again to go back to **Working**. The mark is disabled while the agent is still running.

A finished turn you have not looked at yet gets an extra marker, so you can see at a glance which chats have new results.

## The sidebar

The sidebar shows the chats of the project selected in the titlebar, in three groups:

- **Working** at the top, with a row to start a new chat. Chats that need you or failed stay here.
- **Settled**, below. It folds away; a folded group still shows when it holds unread results.
- **Archived**, at the bottom, also foldable.

### Arranging chats

New chats arrive on top. Arrange them by hand by dragging a row, with <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd> on a focused row, or with **Move up** / **Move down** in the row's menu.

### The chat menu

The **...** button on a row, or a right-click on it, opens:

- **Rename**: edit the title in place (<kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels). Otherwise a chat is named after its first message.
- **Open to the side**: show it in the second pane of a split.
- **Move up** / **Move down**.
- **Working** / **Archived**: set the status by hand.
- **Remove worktree…** (**Remove workspace…** for Unity VCS): for a chat in its own worktree (see below).
- **Delete chat**.

Right-click anywhere else in the sidebar for **New chat**, **New chat in a worktree**, **Show settled chats** / **Show archived chats** (while those groups have chats) and **Hide sidebar**.

An archived chat has an **Unarchive** button on its row. Sending a message in an archived chat also brings it back.

## Tabs and split view

Every chat you open becomes a tab above the chat area. <kbd>Ctrl</kbd> <kbd>1</kbd>…<kbd>9</kbd> switch to a tab, <kbd>Ctrl</kbd> <kbd>W</kbd> or a middle click closes one, and <kbd>Ctrl</kbd> <kbd>N</kbd> or the **+** starts a new chat. Closing a tab does not delete the chat; it stays in the sidebar. Drag any tab (a chat, file, diff, browser or terminal) along the bar to reorder it, onto the other pane's bar to move it there, or onto the right side of the chat area to split.

<kbd>Ctrl</kbd> <kbd>\\</kbd> (or the split button at the right of the tab bar) splits the chat area into two panes; press it again to close the split. Drag the divider to resize the panes; double-click it to make them equal. Diffs from the [Changes](./changes) view open as tabs in the same area, so you can read a diff next to the chat that made it.

## Worktrees: chats that work in parallel

Several chats in one project normally share the project folder, so two agents editing at the same time can step on each other. A chat can instead get its own **git worktree**: a separate folder on its own branch, made beside the repository (`<repo>.worktrees/<branch>`). Its agent works only there, and your project folder is left alone.

Start one with <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>N</kbd>, the folder button next to the **+** of the Working section, or **New chat in a worktree…** in the command palette. Give the branch a name (one is suggested) and pick the branch it starts from; a name that already exists checks that branch out instead. Worktrees that are already there are listed too, and **New chat here** starts another chat in one.

What you look at follows the chat in front of you: the titlebar shows that chat's worktree and branch, and the [Changes](./changes) and Files tool windows, the branch popup and new terminals work in its folder. With two panes split, the active pane decides. The worktree button in the titlebar lists the project folder and every worktree, with their branches and chats; pick one to go to its latest chat. Worktree chats show their branch on their sidebar row and a small mark on their tab.

**Remove worktree…** in a chat's menu deletes the worktree's folder. The branch and its commits stay, so you can merge it or open a pull request from it. If the worktree has uncommitted changes Mango says so, and removing it anyway is a separate second step. Chats that worked there carry on in the project folder. The same is in the branch popup: the trash button on a worktree's row (or `Delete` while it is selected) removes that one, and the trash button on the Worktrees header removes all of them.

In a [Unity Version Control](./unity-vcs#a-workspace-per-chat) project the same commands give a chat its own workspace instead of a worktree.

## Drafts

Text you have typed but not sent is kept per chat, so switching tabs or panes never loses it. Drafts live in memory: they do not survive quitting Mango.

## Where chats are stored

Chat history, tabs and preferences are stored in the app's local storage on your computer. The agents keep their own session files as usual.
