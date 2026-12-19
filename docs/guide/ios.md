# Phone app

Mango for iPhone, iPad and Android phones: your chats in Mango's [remote environments](./environments), on the go. It is one more computer opening an environment, so chats sync both ways with every desktop that opens it.

The phone speaks SSH itself (SwiftNIO SSH on iOS, sshj on Android). Its keys stay in the Keychain (on Android, sealed by a key in the Android Keystore) and every connection pins the server's host key.

## Connect

Under **Settings** on the phone, either:

- **join an environment** by scanning its share code (on the desktop: the environment's page, **Share…**; a [single machine](./environments#sharing-a-single-machine) is shared the same way) or opening a `mango://join/…` link, or
- **add a server** by putting the phone's own key in its `authorized_keys`.

## Chats

**Home** lists your projects as folders (open one for its chats and changes), or every chat newest first if you prefer. **New chat** starts one in any project of any environment, or any folder in it, optionally in its own git worktree.

In a chat you can:

- read and continue it with Claude Code, Codex or OpenCode: approvals, questions, permission mode, model and slash commands,
- mark it Working, Settled or Archived,
- attach photos, camera shots and files. They are put into the environment, so the agent reads every kind, and pictures are shown to it directly,
- dictate with the microphone. iOS recognises the speech on the phone where it can; the language and "send after dictation" are under **Settings > Voice**,
- see the pictures an agent shows in its replies, for example a screenshot it took with Chromium for agents. Tap one to see it full screen and zoom,
- see the files each reply changed and the run's background tasks.

While a chat or a project's list is open, the phone looks at the environment every few seconds. A chat the desktop is running shows as **Working on another computer**, and its new messages appear without a pull to refresh. It only watches: no notification, and nothing is sent to that run.

Runs reattach after a dropped connection, a switch between Wi-Fi and cellular, or a return from the background, and the app says when it has no internet connection.

### Models and effort

Tap the model name beside the message box to see the models and effort levels the agent offers in this environment. **Default** follows the agent’s configuration. Mango also lists built-in choices that an older CLI may omit. Your account determines which models you can use.

Mango checks the list without sending a message. Chats in the same environment share the result for 30 minutes. Tap **Refresh models** to check sooner, for example after updating the CLI. If the check fails, you can still use the last list from this session or the built-in choices.

When Claude Code reports a version for **Opus** or another alias, the chat and Mission Control show it. This is the alias’s current meaning in that environment. An earlier reply may have used a different version.

## Mission Control

Turn on **Mission Control** in **Settings > Plugins**, then tap **Open Mission Control** or the radar icon on Home. The plugin comes with the phone app and starts off. It shows chats from the remote environments you connected on this device. Projects that live only on your computer stay there.

Tap **All projects** to pick a project, search your chats, or tap a status count to filter the list. Tap the same count again to show every group.

- **Needs you** includes waiting sub-agents. For runs started on this phone, answer questions and allow or deny requests right in the list. If another computer is running the chat, answer there.
- **Finished** holds unread results. Tap **Review** to see your prompt, the latest reply and any file changes the agent reported. **Open chat** takes you to the full conversation.
- **Running** includes queued chats. The oldest request comes first. **Failed** shows chats that ended with an error.
- **Last used** shows the five most recently active idle chats. Expand **Idle** or **Settled** to see the rest.

Review starts with the result you tapped and goes through the other results that match your filters. **Mark read** clears the unread flag. **Settle** also moves the chat to **Settled**. **Reply** uses the same draft as the chat and sends it only when you tap **Send reply**. Each action moves to the next result. **Skip** and closing the review leave the current result unread.

Tap a chat to open it. From a chat opened here or in Review, tap the back arrow to return to Mission Control with your filters. Each row shows activity, the project, environment and agent, plus the branch, file changes, token counts, costs and context usage when available. While the board is open in the foreground, it checks running environments for updates every few seconds. Pull down to refresh the list of environments and chats.

## Changes, pull requests and releases

- **Changes:** review, commit and push. Changes can also open a pull request for the branch (push, then `gh pr create --fill`) and link it to the chat.
- **Pull requests and issues** linked to a chat (the ones an agent opened, or any you link with a link, `owner/repo#12` or `#12`) open on their own screen: state, branches, size, review, labels, the description and each check. A GitHub Actions job opens its log step by step, failures first. An open pull request merges from there, after a confirmation.
- **Releases** open from a project's screen: builds under way on top, then every release with its tag, commit, workflow run and jobs, files by platform and notes. Re-run a failed build's failed jobs, or cancel a running one (tapped twice). The project's row says what is building, what failed, or the latest release.

All of it goes through the GitHub CLI signed in inside the environment, and only github.com.

## Settings

A list of categories, as on the desktop:

- **Chats:** what new chats start with (permission mode and agent), how much a chat shows of the tools an agent runs (all, only failures, none, or Zen), whether a message sent mid-run queues or steers, and how Home lists chats.
- **Confirmations:** whether archiving and deleting ask first.
- **Appearance** lets you preview the theme, colour scheme, fonts, text size, corners and animations. Under **Color scheme**, choose **Solid** or **Gradient**, then tap a swatch to apply it. The nine gradients from desktop work in both light and dark mode. Switching between groups keeps your current scheme until you pick another one.
- **Notifications:** when a chat needs you, finishes or fails, while iOS keeps the app awake.
- **Plugins** lets you turn [Mission Control](#mission-control) on or off on this device.
- **Voice**, **Environments**, **Archive** (restore or delete archived chats) and **About**.
- **Agents:** each agent's sign-in and plan usage in an environment, read from the CLIs; nothing is spent.

## Android

The Android app is not on Google Play: download the APK from GitHub. It needs Android 8.0 or later.

<AndroidDownload />

1. On the phone, tap **Download for Android** (or open the repository's [Releases](https://github.com/ReaperMaga/mango/releases) and pick the newest **Mango mobile X.Y.Z**, tag `mobile-vX.Y.Z`; the desktop's releases are the ones titled **Mango X.Y.Z**).
2. Open the downloaded file. The first time, Android asks to allow installing unknown apps from your browser (or Files app): allow it in the screen it opens, go back and tap **Install**. You can turn the permission off again afterwards.
3. To check the file first, compare its SHA-256 with the release's `Mango-X.Y.Z.apk.sha256` (also in the release notes). On a computer: `sha256sum Mango-X.Y.Z.apk` (macOS: `shasum -a 256`, Windows: `certutil -hashfile Mango-X.Y.Z.apk SHA256`).

To update, install the newer APK the same way: it installs over the old one and keeps your keys, environments and settings. Every release is signed with the same key, so Android only accepts an update that really comes from Mango's releases. The app does not update itself or tell you about a new version: look at Releases now and then.

## Building it

The app lives in [`mobile/`](https://github.com/ReaperMaga/mango/tree/main/mobile). See [Shipping the mobile apps](/development/mobile-release).
