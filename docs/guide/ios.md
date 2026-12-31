# Phone app

Mango for iPhone, iPad and Android phones: your chats in Mango's [remote environments](./environments), on the go. It is one more computer opening an environment, so chats sync both ways with every desktop that opens it.

The phone speaks SSH itself (SwiftNIO SSH on iOS, sshj on Android). Its keys stay in the Keychain (on Android, sealed by a key in the Android Keystore) and every connection pins the server's host key.

![Four screens of the phone app with sample data: Home with projects as folders and their chats, a chat with a finished reply and its linked pull request, the Changes page with staged files and the commit message, and a run of the Orchestrator in its second phase](/phone-dark.png){.dark-only}
![Four screens of the phone app with sample data: Home with projects as folders and their chats, a chat with a finished reply and its linked pull request, the Changes page with staged files and the commit message, and a run of the Orchestrator in its second phase](/phone-light.png){.light-only}

## Connect

In **Settings > Environments** (or on Home, while the phone has none), choose:

- **Join a shared environment** to scan its share code or paste its link. On the desktop, both are under **Share…** on the environment's page; a [single machine](./environments#sharing-a-single-machine) is shared the same way. Opening a `mango://join/…` link works too.
- **Add server** for a server of your own that runs Incus. Mango makes a key on the phone, and you put its line in the server's `authorized_keys`.

- **Mango Cloud**, if you run one: connect the phone to it and pick from its environments. See [Mango Cloud](#mango-cloud) below.

The same page lists your servers and what is shared with you. An environment's page starts with the one thing to do next, such as starting it or signing in to an agent. A server's page lists its instances: the **…** in an instance's row, or on its own page, starts and stops it, and **Add or update tools…** installs Node.js, Java, the GitHub CLI and the GitLab CLI. Mango asks before it stops or installs anything. The **…** at the top of a server's page, or of a shared environment's, renames it, checks its connection, shows this phone's key for a server, or removes it. An install runs the desktop's script as root in that instance. In an environment shared with you, only its owner can do this.

**Sign in to Lore…** under **Tools** on an environment's page runs Lore's own sign-in inside it. Enter the Lore server's address, open the page it names and allow the code. The sign-in counts for everyone who uses that environment. Lore itself is installed from the desktop.

## Mango Cloud

With a [Mango Cloud](./mango-cloud) of your own, the phone gets its environments without copying a key.

1. Open **Settings > Mango Cloud**, enter the address you open in a browser and tap **Connect**. It has to be `https`.
2. Tap **Open browser** and sign in there. Allow the phone only if the page shows the same code as the phone. You can switch between the two apps. The code runs out after a while, and the phone says until when it waits.

If you are an admin, the page then lists the server's environments. **Add** lets this phone's key in on that machine and adds the environment to **Settings > Environments**, with its host key already pinned. If the server knows no host key the phone can check, the phone refuses to add it. An environment you already have is recognized and not added twice. If one is removed from the server, the phone names it and leaves it to you to delete. New machines are added in the server's dashboard.

A member sees who is signed in and what the account may use. The server's environments are for admins.

If the phone is signed out in the dashboard, the page says so and offers **Connect again**. **Disconnect…** signs the phone out on the server and deletes its token and key. Environments you added from the server stay in the list but stop working, and Mango names them before you confirm.

## Chats

**Home** works like the desktop's sidebar: your projects are folders, with their chats under them. While something needs you, a line above them says how much. Tap it to open the chat or the run, or a list when there are several.

In the list:

- Every chat is listed once, in its project, with forks and called chats under their original. Projects without chats come last, folded.
- Tap a folder to fold it, **+** to start a chat there, and **…** (or hold the folder) to open the project, show its settled and archived chats or close it.
- **Close** takes a project off Home on this device only. Its files and chats stay, and search still finds the chats. It comes back when a chat or an Orchestrator run starts in it, when something in it needs you, or when you open it from its environment in **Settings > Environments**.
- A chat takes one line. A second line appears while its agent works, when it needs you, or when its run failed.
- Slide a chat left to settle or archive it. Hold it to rename it, change its status or delete it.

Prefer one list by status? Choose **By status** in **Settings > Chats**. **New chat** starts one in any project of any environment, or any folder in it, optionally in its own git worktree.

In a chat you can:

- read and continue it with Claude Code, Codex or OpenCode: approvals, questions, permission mode, model and slash commands,
- answer a yes/no question at the end of a reply with one tap,
- see what the agent is doing in the message box, stop it there, and queue your next message,
- mark it Open, Settled or Archived,
- attach photos, camera shots and files, up to 10 per message and 25 MB each. They are put into the environment, so the agent reads every kind, and pictures are shown to it directly,
- dictate with the microphone. The phone's own speech recognition writes it down, without sending it anywhere where the phone can; the language and **Send after dictating** are under **Settings > Voice**,
- see the pictures an agent shows in its replies, for example a screenshot it took with Chromium for agents. Tap one to see it full screen and zoom,
- see the files each reply changed and the run's background tasks.

While a chat or a project's list is open, the phone looks at the environment every few seconds. A chat the desktop is running shows as **Working on another computer**, and its new messages appear without a pull to refresh. It only watches: no notification, and nothing is sent to that run.

A chat's turn runs in the environment, so it goes on when you lock the phone, switch apps or close Mango, until it is done or you stop it. When you come back, the chat catches up, and an approval or a question is still waiting for you. It also reattaches after a dropped connection or a switch between Wi-Fi and cellular, and the app says when it has no internet connection. While the app is closed it can't notify you. See [Chats go on without Mango](./environments#chats-go-on-without-mango).

Hold a message, or tap its **…**, to reply with a quote, copy or pin it, edit and send one of yours again, ask for another reply, or branch into a new chat from there. Tap a quote to return to the original message. **Find in chat**, in the chat's **…**, searches the messages. With an empty search it lists the pinned ones and your prompts.

Type `/` for the commands of the chat's agent and Mango's own: `/clear`, `/create-pr`, `/create-release`, `/handoff` and `/ask`.

Choose **/ask** in the command menu, or **Ask another agent…** in the model's sheet, to pick an installed agent and a model. For example, `/ask codex Check this change` opens a separate chat in the same folder and shares the current conversation as context. Tap **Open** on the **Asked** row to see that chat, for example when it waits for your approval. The answer appears in the original chat and goes to its agent with your next message. This uses the other agent’s quota. Stop the call from the original chat. A called chat cannot call another agent.

When a conversation gets long, send **/handoff**, with notes if you like (`/handoff the tests come next`). The agent writes a handoff, and a new chat opens that starts from it instead of the whole conversation. Messages you queued meanwhile move there too. The new chat keeps the folder, agent, model and permission mode.

Chats from desktop-only providers such as Kimi and DeepSeek keep their provider and model. Continue those chats on the desktop. The phone stores no provider keys.

### Models and effort

Tap the model name beside the message box to see the models and effort levels the agent offers in this environment. **Default** follows the agent’s configuration. Mango also lists built-in choices that an older CLI may omit. Your account determines which models you can use.

Mango checks the list without sending a message. Chats in the same environment share the result for 30 minutes. Tap the refresh button in the sheet to check sooner, for example after updating the CLI. If the check fails, you can still use the last list from this session or the built-in choices.

When Claude Code reports a version for **Opus** or another alias, the chat and Mission Control show it. This is the alias’s current meaning in that environment. An earlier reply may have used a different version.

### Context window

Tap the model name to see how full the conversation's context window is. **Context** opens what fills it, the agent's plan limits, and **Compact the conversation**. Once the window runs short, its percentage also shows in the message box.

## Mission Control

Turn on **Mission Control** in **Settings > Plugins**, then tap **Open Mission Control** there or the radar icon on Home. The plugin comes with the phone app and starts off. It shows chats from the remote environments you connected on this device. Projects that live only on your computer stay there.

Mission Control groups chats and Orchestrator runs under their project. The heading shows the environment when several are in use. Projects with pending requests come first. Tap the folder heading to fold or expand a project.

A team row shows its progress and active chat count. A chat row shows the agent and its activity. Expand the extra chats under a project to see older conversations. Pinned chats and due reminders stay visible. A search or filter reveals matching rows even in folded projects.

Tap **All projects** to pick a project or the magnifying glass to search chats and runs. Closing search clears the search text. The status tabs wrap on narrow screens. Choose **Needs you**, **Finished**, **Running** or **Errors** to narrow the list. **All** shows every group.

- **Needs you** includes waiting sub-agents. For runs started on this phone, answer questions and allow or deny requests right in the list. If another computer is running the chat, answer there.
- **Finished** holds unread results. Tap a finished chat to see your prompt, the latest reply and any file changes the agent reported. **Open chat** takes you to the full conversation.
- **Running** includes queued chats. The oldest request comes first. **Errors** shows chats that ended with an error.
- In the **Status** grouping, **Last used** shows the five most recently active idle chats. Expand **Idle** or **Settled** to see the rest.

The tabs also count Orchestrator activity. A single team row can account for several chats in **Running**. Its active chat count appears beside phase progress. A run that needs you appears in **Needs you** even while the rest of it goes on. Tap it to answer. Search by project, slice, phase, branch or `#number`. **Finished** also shows completed runs. Archived runs stay out of the active list.

Review starts with the result you tapped and goes through the other results that match your filters. **Mark read** clears the unread flag. **Settle** also moves the chat to **Settled**. **Reply** uses the same draft as the chat and sends it only when you tap **Send reply**. Each action moves to the next result. **Skip** and closing the review leave the current result unread.

Tap a chat without an unread result to open it. For a finished chat, tap **…** to open the full chat directly or mark it read. The back arrow returns to Mission Control with your filters. The model, branch, tokens, costs and context usage are behind its **…** button. While the board is open in the foreground, it checks running environments for updates every few seconds. Pull down to refresh the list of environments and chats.

Open **Board settings** (the sliders beside the project) to group chats by project, agent, model, team or status. After updating from the old **Status** default, choose **Status** here to switch back. Saved views keep their grouping. You can save the current filters and search on the device. Usage totals cover today, seven days or thirty days and include only reported figures. **Focus** hides idle, settled and recent groups. The summary after a break links to matching chats without marking them read.

Tap **…** on a row, or hold it, to preview recent messages, set a reminder for an hour from now, pin a chat, assign a priority, add tags or keep a local note. These settings and saved prompt templates stay on the device. A reminder appears on the board. It does not send a push notification. The board can flag files reported by multiple active chats in one working folder. Open the linked check in **…** to inspect failures. Review also opens the changes attached to an answer.

From the same menu, stop an active phone run or retry a failed text prompt. To run a series of prompts, separate them with `---` on its own line and confirm. Each successful turn starts the next and uses quota. Keep the app open.

## Project tools

Open the project from Home: hold its folder or tap **…**, then **Open project**. Its tools are in groups under its chats: **Code**, **Run**, **GitHub** or **GitLab**, and **Project**.

- **Permissions** and **Approval rules** say what agents may do in this project: the mode its new chats start with, and command prefixes that are always allowed or denied. Rules for every project on this phone are in **Settings > Chats**. Rules apply in Ask first and Accept edits. A prefix also matches additional arguments, so keep rules narrow. A deny wins. Remove a rule with its trash button. Ordinary one-time approvals do not create rules.
- **Changes** stages, discards and commits: see [Changes](#changes-pull-requests-and-releases).
- **Branches** lists every local and remote branch. At the top, update the branch you are on from its remote, fetch, push or publish it, or make a new one. Tap a branch to check it out, start a new branch from it, merge it into yours, rebase yours onto it, rename it or delete it. A branch with commits that are nowhere else is deleted only after a second question, and one that is checked out in a worktree goes together with that worktree. **Delete local branches…** clears them all but the current one, `main`, `master`, `develop` and `trunk`, after a question that names what stays. The project's worktrees are at the end: open one, or remove it with its trash button. Git refuses a worktree with uncommitted changes. After a merged pull request, **Update target branch** offers to switch to the target and pull.
- **Git log** draws the commits of every branch as a graph, with the marks of branches, remote branches and tags, and loads older ones as you scroll. Show a single branch, or search by text, by `author:name` or by a hash. Tap a commit for its message and files, and a file for its diff. Hold a commit to copy its hash or message, start a branch there or check it out.
- **Actions** (**Pipelines** on GitLab) lists the project's recent runs, those still going first, for all branches or the current one, and for every workflow or one. Search them by title, workflow or branch. **Show more** lists older ones, up to 100. Open a run to see its jobs and their logs, and to run it again or cancel it after one question.
- **Files** opens each folder and file on its own screen, so swiping back goes up a level. Filter a folder by name. Edit UTF-8 text files up to 512 KB, including project `.env` files. If you leave with unsaved edits, Mango asks whether to save or discard them. If the file changed on disk, copy your draft before reloading. The editor skips symbolic links and `.git`. Markdown has a preview. Pictures open up to 10 MB, audio and video up to 8 MB in the phone’s player.
- **Terminal** starts a shell in the project through SSH. Send lines and use Ctrl+C to interrupt the foreground command. Save individual commands on the phone and tap one to edit it before sending. Keep secrets out of saved commands. This is a text console with a remote pseudo-terminal. Full-screen terminal applications may not display correctly.
- **Browser** previews an HTTP development server on the environment’s loopback interface. Enter a port from 1024 to 65535 or pick a port detected in terminal output. Mango forwards the port over SSH while the preview is open. Other apps on the phone can reach this local port, so only open trusted development servers. Closing the preview or backgrounding the app ends the tunnel. Files, terminal and preview require Python 3 in the environment.
- **Orchestrator** lists the project’s runs and starts new ones: see [Orchestrator](#orchestrator).

## Orchestrator

In **Projects**, tap the checkmark beside an idle team run to move its chats to **Settled**. Expand **Settled** and tap the return arrow to reopen them. For a finished run of slices, the checkmark moves it to earlier runs.

A run on the phone is the desktop's [run](./orchestrator), with the same words and the same buttons. The environment drives it, so it goes on while the phone is away.

**Start one** with **Orchestrator** on a project's page, then **New run**. Write or dictate the goal and attach photos or files. Choose who builds, who reviews, where it lands and how many slices are in work at once. If something is missing, such as an agent that is not installed, it is listed above **Plan**, and a tap leads to it. A run always works in Full auto and needs Node.js 20 or newer in the environment. A project has one unfinished run at a time.

**Read the plan**, then press **Build it**. The line under each slice says what you have from it. If the planner had to assume something, the box asks you first. To change the plan, type what should be different; the planner changes it, and what it changed is marked **new**. Tap a slice to read more of it or to **Remove** it in its **…** menu. What must be true and how it is proven is under **…** > **The whole run**, with **What you decided**. Turn **Show me the plan first** off when you start a run and building starts without you.

**Follow it** on one page: the list of slices and one box, which asks one thing at a time. **1 of 2** goes to the next question. They are the [same questions and buttons](./orchestrator#when-something-needs-you) as on the desktop. Tap a slice for its problems, what must be true, its changed files and chats. Its **…** menu has **Leave it out …**, or **Take it out again …** once it is done.

**Say something** in the box at the bottom. On the page of the run it goes to the whole run, on the page of a slice to that slice, unless a question takes it as its answer. What you began to write stays with whom you began it for, also when a question comes up meanwhile; if that is not whom the question asks for, the box says whom it goes to. If something is wrong with what you were to look at, say what and attach a photo. **Pause** at the top lets the agents finish their turn. **…** has **Stop now**, which ends them at once, what happened, the whole run, the planner's chat and **Earlier runs**. **Go on** in the box continues a paused run.

**Review rules …** in **…**, or **Review rules** where you start a run, opens the project's [review rules](./orchestrator#review-rules), one per line. **Save** writes them to `REVIEW.md` in the environment, and they count from the next review on. If `REVIEW.md` is a link to another file of the project, that file is changed. Suggestions from a model are on the desktop only.

**When it is done**, the box says what the agent thinks of the result, with a link to the commits in the Git log. If the reviews still see small problems, it asks **Fix this too?** before that. **New goal** starts the next run; if this one was still waiting for you, it is ended first. A run on a branch of its own ends with **Open a pull request**, which leads to Changes; if another branch is checked out in the project, Mango asks before it switches. For an earlier run, it is in **…**.

The chats of a run can only be read here. A model of a provider with an API key can neither be chosen on the phone nor go on from there, because keys stay on your computers. To edit a line of the plan by hand, or to take over an earlier run again, use the desktop.

A run [with a team](./orchestrator-teams) opens here too, with its **Graph**, **Timeline** and **Results**. You can answer it, write to its members, pause and resume it. One that another computer drives can only be read.

## Changes, pull requests and releases

- **Changes:** what is staged and what is not, in two lists. Tick a file to stage it, untick it to unstage it, or use the box of a list for all of it. A file staged and changed again since is in both. Tap a file for its diff. Hold one that is not staged to discard its changes, which asks first; the **…** at the top does it for all of them. **Commit** takes only what is staged, or everything when nothing is. Its **…** button commits and pushes, or amends the last commit. Changes can also open a pull request into the default branch (push, then `gh pr create --fill`) and link it to the chat. Where there is nothing to open one for, the row says why: no remote, no branch, the default branch itself, or no commits of its own.
- **Merges and rebases:** one that stops on conflicts stands at the top of Changes and Branches, with its conflicted files. Tap a file to see its diff, take one side whole, ask an agent to solve it, or mark it resolved. Mango asks again when conflict markers are left, or when no side was picked for a file git can't merge line by line, such as a picture. **Solve with agent** hands all of them to a chat in that folder. Commit to finish a merge and tap **Continue** for a rebase, or **Abort** to go back to before it started. While an agent works in the folder, none of this can start.
- **Pull requests and issues** (merge requests on GitLab): tap the bar under a chat's title, or **…** > **Pull requests and issues**, to see what is linked to the chat and what is open in the project. Search by title, branch or number, then tap one to link it. To link a closed one or one from another repository, paste its link, `owner/repo#12` or `#12`. What an agent opens is linked by itself.
- **A linked one** opens on its own screen: state, branches, size, review, labels, the description and each check. A GitHub Actions job opens its log step by step, failures first. An open pull request merges from there, after a confirmation.
- **Releases** open from a project's screen: builds under way on top, then every release with its tag, commit, workflow run and jobs, files by platform and notes. Re-run a failed build's failed jobs, or cancel a running one after one question. Tap a file to download it in the browser. The project's row says what is building, what failed, or the latest release.

GitHub operations use the environment’s signed-in GitHub CLI. GitLab projects use `glab` in the same environment.

## Settings

The desktop's groups and names. Tabs at the top of a page jump to the others.

**App**

- **General:** the language (your phone's, English, German or Russian), and whether archiving and deleting ask first.
- **Appearance:** theme, color scheme, fonts, text size, corners and animations, with a preview. The color schemes are the desktop's, solid ones and gradients, each shown in its own colors. Tap one to use it.
- **Notifications:** when a chat needs you, finishes or fails, with or without its text and a sound. They come only while the system keeps the app awake: soon after you leave it, iOS and Android put it to sleep, and you see the news when you open it again.
- **Voice:** the dictation language, and whether a dictated message is sent by itself.

**AI**

- **Agents** opens **New chats** for default permissions. Choose **Full auto** to let agents edit files and run commands without asking in new chats. Projects with their own permissions keep them.
- To sign in to Claude Code or Codex, tap **Open browser** in the sign-in terminal. Enter the Codex device code in the browser or paste the Claude confirmation code back in Mango. If SSH disconnects during the switch, Mango reconnects to the same sign-in.
- **Agents** shows, for each environment, whether Claude Code, Codex and OpenCode are signed in and how much of your plan is used. Tap one to sign in or switch the account, see its limits or, in your own environments, install or update it.
- **Chats:** the agent and permission mode new chats start with, the approval rules for all projects, how much a chat shows of the tools an agent runs (all, only failures, none, or Zen), whether a message sent mid-run queues or steers, and how Home lists chats. You can also choose the model and effort that new chats start with, separately for Claude Code, Codex and OpenCode. Where an environment doesn't offer that model, the chat starts with the agent's default.

**Code**

- **Environments:** see [Connect](#connect).

**Mango**

- **Plugins** turns [Mission Control](#mission-control) on or off on this device.
- **Archive** restores or deletes archived chats.
- **About:** the version and what is new in it.

Everything Mango writes is in English, German and Russian, its own error messages and the reasons iOS gives when it asks for the camera, photos, microphone or speech recognition included. It follows the language in **Settings > General**; the questions iOS asks follow the iPhone's language. What agents, git, `gh`, `glab` and servers say stays as it comes.

## Android

The Android app is not on Google Play: download the APK from GitHub. It needs Android 8.0 or later.

<AndroidDownload />

1. On the phone, tap **Download for Android** (or open the repository's [Releases](https://github.com/ReaperMaga/mango/releases) and pick the newest **Mango mobile X.Y.Z**, tag `mobile-vX.Y.Z`; the desktop's releases are the ones titled **Mango X.Y.Z**).
2. Open the downloaded file. The first time, Android asks to allow installing unknown apps from your browser (or Files app): allow it in the screen it opens, go back and tap **Install**. You can turn the permission off again afterwards.
3. To check the file first, compare its SHA-256 with the release's `Mango-X.Y.Z.apk.sha256` (also in the release notes). On a computer: `sha256sum Mango-X.Y.Z.apk` (macOS: `shasum -a 256`, Windows: `certutil -hashfile Mango-X.Y.Z.apk SHA256`).

To update, install the newer APK the same way: it installs over the old one and keeps your keys, environments and settings. Every release is signed with the same key, so Android only accepts an update that really comes from Mango's releases. The app does not update itself or tell you about a new version: look at Releases now and then.

## Building it

The app lives in [`mobile/`](https://github.com/ReaperMaga/mango/tree/main/mobile). See [Shipping the mobile apps](/development/mobile-release).
