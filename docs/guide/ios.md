# Phone app

Mango for iPhone, iPad and Android phones: your chats in Mango's [remote environments](./environments), on the go. It is one more computer opening an environment, so chats sync both ways with every desktop that opens it.

The phone speaks SSH itself (SwiftNIO SSH on iOS, sshj on Android). Its keys stay in the Keychain (on Android, sealed by a key in the Android Keystore) and every connection pins the server's host key.

## Connect

Under **Settings** on the phone, either:

- **join an environment** by scanning its share code (on the desktop: the environment's page, **Share…**; a [single machine](./environments#sharing-a-single-machine) is shared the same way) or opening a `mango://join/…` link, or
- **add a server** by putting the phone's own key in its `authorized_keys`.

## Chats

**Home** works like the desktop's sidebar: your projects are folders, with their chats under them. While something needs you, a line above them says how much. Tap it to open the chat or the run, or a list when there are several.

In the list:

- Every chat is listed once, in its project, with forks and called chats under their original. Projects without chats come last, folded.
- Tap a folder to fold it, **+** to start a chat there, and **…** (or hold the folder) to open the project or show its settled and archived chats.
- A chat takes one line. A second line appears while its agent works, when it needs you, or when its run failed.
- Slide a chat left to settle or archive it. Hold it to rename it, change its status or delete it.

Prefer one list by status? Choose **By status** in **Settings > Chats**. **New chat** starts one in any project of any environment, or any folder in it, optionally in its own git worktree.

In a chat you can:

- read and continue it with Claude Code, Codex or OpenCode: approvals, questions, permission mode, model and slash commands,
- answer a yes/no question at the end of a reply with one tap,
- see what the agent is doing in the message box, stop it there, and queue your next message,
- mark it Open, Settled or Archived,
- attach photos, camera shots and files. They are put into the environment, so the agent reads every kind, and pictures are shown to it directly,
- dictate with the microphone. iOS recognises the speech on the phone where it can; the language and "send after dictation" are under **Settings > Voice**,
- see the pictures an agent shows in its replies, for example a screenshot it took with Chromium for agents. Tap one to see it full screen and zoom,
- see the files each reply changed and the run's background tasks.

While a chat or a project's list is open, the phone looks at the environment every few seconds. A chat the desktop is running shows as **Working on another computer**, and its new messages appear without a pull to refresh. It only watches: no notification, and nothing is sent to that run.

Runs reattach after a dropped connection, a switch between Wi-Fi and cellular, or a return from the background, and the app says when it has no internet connection.

Long press a message to reply with a quote. Tap the quote to return to the original message. **Find in chat** lists your prompts below any pins when the search is empty.

Choose **/ask** in the command menu to pick an installed agent and a model. For example, `/ask codex Check this change` opens a separate chat in the same folder and shares the current conversation as context. Tap **Open** on the **Asked** row to see that chat, for example when it waits for your approval. The answer appears in the original chat and goes to its agent with your next message. This uses the other agent’s quota. Stop the call from the original chat. A called chat cannot call another agent.

When a conversation gets long, send **/handoff**, with notes if you like (`/handoff the tests come next`). The agent writes a handoff, and a new chat opens that starts from it instead of the whole conversation. Messages you queued meanwhile move there too. The new chat keeps the folder, agent, model and permission mode.

Chats from desktop-only providers such as Kimi and DeepSeek keep their provider and model. Continue those chats on the desktop. The phone stores no provider keys.

### Models and effort

Tap the model name beside the message box to see the models and effort levels the agent offers in this environment. **Default** follows the agent’s configuration. Mango also lists built-in choices that an older CLI may omit. Your account determines which models you can use.

Mango checks the list without sending a message. Chats in the same environment share the result for 30 minutes. Tap **Refresh models** to check sooner, for example after updating the CLI. If the check fails, you can still use the last list from this session or the built-in choices.

When Claude Code reports a version for **Opus** or another alias, the chat and Mission Control show it. This is the alias’s current meaning in that environment. An earlier reply may have used a different version.

### Context window

Tap the model name to see how full the conversation's context window is. **Context** opens what fills it, the agent's plan limits, and **Compact the conversation**. Once the window runs short, its percentage also shows in the message box.

## Mission Control

Turn on **Mission Control** in **Settings > Plugins**, then tap **Open Mission Control** or the radar icon on Home. The plugin comes with the phone app and starts off. It shows chats from the remote environments you connected on this device. Projects that live only on your computer stay there.

Tap **All projects** to pick a project, search your chats, or tap a status count to filter the list. Tap the same count again to show every group.

- **Needs you** includes waiting sub-agents. For runs started on this phone, answer questions and allow or deny requests right in the list. If another computer is running the chat, answer there.
- **Finished** holds unread results. Tap **Review** to see your prompt, the latest reply and any file changes the agent reported. **Open chat** takes you to the full conversation.
- **Running** includes queued chats. The oldest request comes first. **Failed** shows chats that ended with an error.
- **Last used** shows the five most recently active idle chats. Expand **Idle** or **Settled** to see the rest.

The counts also include Orchestrator runs. A team waiting for your decision appears in **Needs you** even when its coordinator is still running. Tap the team to answer. Search by project, phase, branch or `#number` to find an issue or pull request. **Finished** also shows completed runs. Archived runs and teams settled on the desktop stay out of the active list.

Review starts with the result you tapped and goes through the other results that match your filters. **Mark read** clears the unread flag. **Settle** also moves the chat to **Settled**. **Reply** uses the same draft as the chat and sends it only when you tap **Send reply**. Each action moves to the next result. **Skip** and closing the review leave the current result unread.

Tap a chat to open it. From a chat opened here or in Review, tap the back arrow to return to Mission Control with your filters. Each row shows activity, the project, environment and agent, plus the branch, file changes, token counts, costs and context usage when available. While the board is open in the foreground, it checks running environments for updates every few seconds. Pull down to refresh the list of environments and chats.

Open the board settings to group chats by project, agent, model, team or status. You can save the current filters and search on the device. Usage totals cover today, seven days or thirty days and include only reported figures. **Focus** hides idle, settled and recent groups. The summary after a break links to matching chats without marking them read.

Tap **…** on a row to preview recent messages, set a reminder for an hour from now, pin a chat, assign a priority, add tags or keep a local note. These settings and saved prompt templates stay on the device. A reminder appears on the board. It does not send a push notification. The board can flag files reported by multiple active chats in one working folder. Open a linked check to inspect failures. Review also opens the changes attached to an answer.

From the same menu, stop an active phone run or retry a failed text prompt. To run a series of prompts, separate them with `---` on its own line and confirm. Each successful turn starts the next and uses quota. Keep the app open.

## Project tools

Open the project from Home: hold its folder or tap **…**, then **Open project**. Its tools are in groups under its chats: **Code**, **Run**, **GitHub** or **GitLab**, and **Project**.

- **Orchestrator** lists the project’s teams. Choose a lead, zero to eight general workers and an optional reviewer. Select CLI models, dictate or type a goal, and attach photos or files. **Plan first** with a Codex lead lets you check the phases, tasks and dependencies before work starts. Confirming a run allows Full auto in the environment. It spends agent quota and can continue when the phone disconnects. Automatic commits start off. Under **Git**, you can enable **Automatic commits** or **Pull request per phase** independently. Explicit workflow instructions in the goal take precedence. Review the publication reminder before confirming. The environment needs Node 20 or newer, the selected CLIs and standard Linux tools including `flock`.
- **Pull request per phase** needs a GitHub project with a clean checkout, an initial commit and `gh` signed in inside the environment. Mango checks the repository and creates an issue and branch before implementation. With automatic commits off, commit on the phase branch yourself and resume the run. Each phase shows the branch, verified commit, checks and review findings when available. Tap an issue or PR to open it on GitHub.
- **Mission Control → Needs you** opens pending decisions. Approve a plan, request changes, answer a question or sign off a phase. The first current answer wins. Answering on a paused run leaves it paused until **Resume**. Follow tasks, checks and results, message the lead, a teammate or the whole team, and use Pause or Stop as needed. Decisions and messages support dictation and attachments. A team driven by another computer is view-only. Team chats on the phone are read-only.
- **Command rules** saves allow or deny prefixes for this project. **Settings > Confirmations** manages rules for all projects on this phone. Rules apply in Ask first and Accept edits. A prefix can match additional arguments, so use narrow rules. A deny wins. Remove a rule by tapping it. Ordinary one-time approvals do not create rules.
- **Branches and history** offers fetch, fast-forward pull, branch creation and switching. Select a worktree to open its chats. Hold a linked worktree to request removal and confirm. Git refuses dirty worktrees. Search the last 100 commits, tap a commit and choose a file to see its diff. After a merge, **Update target branch** offers to switch to the target and pull.
- **Actions** lists recent workflow runs or GitLab pipelines across branches or on the current branch. Open a run for jobs, logs and available retry or cancel actions.
- **Files** lists folders and filters their entries by name. Edit UTF-8 files up to 512 KiB, including project `.env` files. Drafts stay in memory while the editor is open. If the file changed on disk, copy your draft before reloading. The editor skips symbolic links and `.git`. Markdown has a preview. Supported audio and video files up to 8 MiB use the phone’s player and a temporary cache file.
- **Terminal** starts a shell in the project through SSH. Send lines and use Ctrl+C to interrupt the foreground command. Save individual commands on the phone and tap one to edit it before sending. Keep secrets out of saved commands. This is a text console with a remote pseudo-terminal. Full-screen terminal applications may not display correctly.
- **Browser** previews an HTTP development server on the environment’s loopback interface. Enter a port from 1024 to 65535 or pick a port detected in terminal output. Mango forwards the port over SSH while the preview is open. Other apps on the phone can reach this local port, so only open trusted development servers. Closing the preview or backgrounding the app ends the tunnel. Files, terminal and preview require Python 3 in the environment.

## Changes, pull requests and releases

- **Changes:** review, commit and push. Changes can also open a pull request for the branch (push, then `gh pr create --fill`) and link it to the chat.
- **Pull requests and issues** linked to a chat (the ones an agent opened, or any you link with a link, `owner/repo#12` or `#12`) open on their own screen: state, branches, size, review, labels, the description and each check. A GitHub Actions job opens its log step by step, failures first. An open pull request merges from there, after a confirmation.
- **Releases** open from a project's screen: builds under way on top, then every release with its tag, commit, workflow run and jobs, files by platform and notes. Re-run a failed build's failed jobs, or cancel a running one (tapped twice). The project's row says what is building, what failed, or the latest release.

GitHub operations use the environment’s signed-in GitHub CLI. GitLab projects use `glab` in the same environment.

## Settings

A list of categories, as on the desktop:

- **Chats:** what new chats start with (permission mode and agent), how much a chat shows of the tools an agent runs (all, only failures, none, or Zen), whether a message sent mid-run queues or steers, and how Home lists chats.
- **Confirmations:** whether archiving and deleting ask first.
- **Appearance** lets you preview the theme, colour scheme, fonts, text size, corners and animations. Under **Color scheme**, choose **Solid** or **Gradient**, then tap a swatch to apply it. The nine gradients from desktop work in both light and dark mode. Switching between groups keeps your current scheme until you pick another one.
- **Notifications:** when a chat needs you, finishes or fails, while iOS keeps the app awake.
- **Plugins** lets you turn [Mission Control](#mission-control) on or off on this device.
- **Voice**, **Environments**, **Archive** (restore or delete archived chats) and **About**.
- **Agents** shows CLI sign-in and plan usage. Choose an environment, then use **Manage agents** to start a CLI sign-in. Owners can also run the vendor’s installer or updater. In the environment list, hold an Incus instance to start or stop it. Open a running instance to install or update Node.js, Java, GitHub CLI or GitLab CLI. Confirming runs the desktop installation script as root in that instance. A shared connection has no instance controls.
- **Language** follows the system or selects English, German or Russian. Home, projects and chats are translated. Some other screens and errors are still in English.

## Android

The Android app is not on Google Play: download the APK from GitHub. It needs Android 8.0 or later.

<AndroidDownload />

1. On the phone, tap **Download for Android** (or open the repository's [Releases](https://github.com/ReaperMaga/mango/releases) and pick the newest **Mango mobile X.Y.Z**, tag `mobile-vX.Y.Z`; the desktop's releases are the ones titled **Mango X.Y.Z**).
2. Open the downloaded file. The first time, Android asks to allow installing unknown apps from your browser (or Files app): allow it in the screen it opens, go back and tap **Install**. You can turn the permission off again afterwards.
3. To check the file first, compare its SHA-256 with the release's `Mango-X.Y.Z.apk.sha256` (also in the release notes). On a computer: `sha256sum Mango-X.Y.Z.apk` (macOS: `shasum -a 256`, Windows: `certutil -hashfile Mango-X.Y.Z.apk SHA256`).

To update, install the newer APK the same way: it installs over the old one and keeps your keys, environments and settings. Every release is signed with the same key, so Android only accepts an update that really comes from Mango's releases. The app does not update itself or tell you about a new version: look at Releases now and then.

## Building it

The app lives in [`mobile/`](https://github.com/ReaperMaga/mango/tree/main/mobile). See [Shipping the mobile apps](/development/mobile-release).
