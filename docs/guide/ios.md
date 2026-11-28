# iOS app

Mango for iPhone and iPad: your chats in Mango's [remote environments](./environments), on the go. It is one more computer opening an environment, so chats sync both ways with every desktop that opens it.

The phone speaks SSH itself (SwiftNIO SSH). Its keys stay in the Keychain and every connection pins the server's host key.

## Connect

Under **Settings** on the phone, either:

- **join an environment** by scanning its share code (on the desktop: the environment's page, **Share…**) or opening a `mango://join/…` link, or
- **add a server** by putting the phone's own key in its `authorized_keys`.

## Chats

**Home** lists your projects as folders (open one for its chats and changes), or every chat newest first if you prefer. **New chat** starts one in any project of any environment, or any folder in it, optionally in its own git worktree.

In a chat you can:

- read and continue it with Claude Code or Codex: approvals, questions, permission mode, model and slash commands,
- mark it Working, Settled or Archived,
- attach photos, camera shots and files. They are put into the environment, so the agent reads every kind, and pictures are shown to it directly,
- dictate with the microphone. iOS recognises the speech on the phone where it can; the language and "send after dictation" are under **Settings > Voice**,
- see the pictures an agent shows in its replies, for example a screenshot it took with Chromium for agents. Tap one to see it full screen and zoom,
- see the files each reply changed and the run's background tasks.

While a chat or a project's list is open, the phone looks at the environment every few seconds. A chat the desktop is running shows as **Working on another computer**, and its new messages appear without a pull to refresh. It only watches: no notification, and nothing is sent to that run.

Runs reattach after a dropped connection, a switch between Wi-Fi and cellular, or a return from the background, and the app says when it has no internet connection.

## Changes, pull requests and releases

- **Changes:** review, commit and push. Changes can also open a pull request for the branch (push, then `gh pr create --fill`) and link it to the chat.
- **Pull requests and issues** linked to a chat (the ones an agent opened, or any you link with a link, `owner/repo#12` or `#12`) open on their own screen: state, branches, size, review, labels, the description and each check. A GitHub Actions job opens its log step by step, failures first. An open pull request merges from there, after a confirmation.
- **Releases** open from a project's screen: builds under way on top, then every release with its tag, commit, workflow run and jobs, files by platform and notes. Re-run a failed build's failed jobs, or cancel a running one (tapped twice). The project's row says what is building, what failed, or the latest release.

All of it goes through the GitHub CLI signed in inside the environment, and only github.com.

## Settings

A list of categories, as on the desktop:

- **Chats:** what new chats start with (permission mode and agent), how much a chat shows of the tools an agent runs (all, only failures, none, or Zen), whether a message sent mid-run queues or steers, and how Home lists chats.
- **Confirmations:** whether archiving and deleting ask first.
- **Appearance:** theme, ten colour schemes, interface and code fonts, text size, corners and animations, with a live preview.
- **Notifications:** when a chat needs you, finishes or fails, while iOS keeps the app awake.
- **Voice**, **Environments**, **Archive** (restore or delete archived chats) and **About**.
- **Agents:** each agent's sign-in and plan usage in an environment, read from the CLIs; nothing is spent.

## Building it

The app lives in [`mobile/`](https://github.com/ReaperMaga/mango/tree/main/mobile). See [Shipping the iOS app](/development/mobile-release).
