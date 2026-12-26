# Lore

[Lore](https://github.com/EpicGames/lore) is Epic Games' version control for large projects. Mango works with Lore repositories in the same [Changes view](./changes), diffs, branch popup and Git log it uses for git, through your own `lore` command-line client. A Lore server of your own comes with [Mango Server](./mango-server).

## Requirements

- **The `lore` CLI.** **Settings > Version control > Lore** shows whether it is installed. Mango installs a missing one with Epic's own installer, in a terminal you watch. **Get started** offers it too.
- **The `lore` CLI's background service.** Lore can carry commands out in a local service (`[service] use_automatically`, and always for FUSE instances). If that service isn't running, commands fail with `Lore service unavailable` until someone runs `lore service start`. Mango checks it at start-up and every 30 seconds while Mango is open, starts it when it isn't running, restarts it when it stops answering, and retries a command once after recovering it.
- **A sign-in, where the server wants one.** Sign in with `lore login`; Mango runs it in a terminal and never sees a token.

## How Mango detects a repository

A folder inside a Lore repository (it has a `.lore` folder) is a Lore project, on this computer or inside a [remote environment](./environments).

## What works

- **Changes:** each refresh scans the working tree, as `lore status --scan` does. Stage and unstage, discard, and commit.
- **Amend** the message of a revision that is not pushed yet.
- **Pull** runs `lore sync`, which merges when the branch has diverged. **Push** also publishes a new branch.
- **History:** the revision history in the Git log, with each revision's files and diffs. Revisions show as `r12`; the server's side of a branch shows as `remote/<branch>`.
- **Branches:** switch, create, merge and delete. Deleting archives the branch on the server for everyone.
- **Locks**, as for [Unity VCS](./unity-vcs#locks): who holds what, lock a file, release your own.

Lore has no rebase, branch rename, worktree chats, pull requests or releases, so Mango leaves them out for Lore projects.

## Create, clone and convert

- **New project** offers Git, Lore or None. Lore creates the repository on a saved server (named after the project, editable) or only in the folder (offline). If the server can't be reached or wants a sign-in, Mango says so in plain words.
- **Clone repository** takes a `lore://server/repository` address.
- **An existing project becomes a Lore repository** with **Create Lore repository…** (the project menu, the command palette, or the Changes view of a folder without version control; projects on this computer only). Pick a saved server or this computer only, and a repository name. The files stay as they are and show as new.

Lore reads only `.loreignore`. When the folder has none, Mango offers one to edit first:

- made from its `.gitignore` and Unity VCS's `ignore.conf` (regex rules Lore can't read become globs or are left out with a comment, and `.git/` and `.plastic/` are ignored), or
- Unity's usual rules, for a Unity project.

An existing `.loreignore` is never replaced. A Unity VCS workspace shows as Lore from then on; a git repository keeps showing as git.

In an environment, creating and cloning run the Lore CLI inside it, signed in there; the environment needs the **Lore** component. To sign in there, open the Lore row under **Tools** on the environment's page and choose **Sign in**: pick a saved server or type its address, then open the sign-in page Mango shows and enter its code there. `lore login` runs inside the environment as its agent user.

## Lore servers

**Settings > Version control > Lore** lists the servers you saved: `lore://host`, or `lore://host:port` when the port isn't 41337. Each is checked from this computer:

- whether the name resolves,
- whether it answers, and on which port it does not (Lore needs TCP for listing and creating, and UDP, QUIC, for file data, on the same port),
- whether it wants you to sign in. Some servers need no sign-in, and Mango says so.

**Sign in** runs `lore login` in a terminal right there.

## Your own Lore server

Install it with [Mango Server](./mango-server), on the Lore page of its dashboard. People sign in to it with their Mango Server account, and it uses the same domain and certificate, on port 41337 (TCP and UDP). On each computer, **Settings > Mango Server** adds it to the saved servers with one click.

Mango on your computer no longer installs Lore servers. One you already run elsewhere works as before: save its address under **Settings > Version control > Lore**.

## Lore servers set up by an older Mango

Older versions of Mango could set up a Lore server on a machine or in an environment. Those keep running, and Mango still looks after them from the **Lore server** section on that machine's or environment's page:

- **Update**, **restart** and **remove** it. On a machine, removing keeps the data: the `mango-lore-data` volume or `/var/lib/lore`.
- **Change…** where it listens (a machine), or the address and port it is published on (an environment).
- **Publish…** one in an environment, or stop publishing it. Without sign-in, whoever reaches it can read and write, so prefer a Tailscale or private address. Mango forwards UDP and TCP into the environment. When a firewall on the server would block the port, it shows the command that opens it; it never changes a firewall itself.

The other environments on the same server reach a Lore server in an environment at `lore://<name>.incus`.

Servers set up on a machine by Mango 0.14 or earlier move to Environments by themselves. Until that machine is set up (**Set up…** on its page), its Lore server is updated, restarted and removed signed in to your own account.

### Sign-in for these servers

Lore's server has no passwords of its own. A server an older Mango set up, on a machine or in a published environment, can require sign-in (**Require sign-in…** in its Lore server section). Mango installs two programs beside it, both pinned and checksum-checked:

- **Dex** decides who may sign in: people with a password, and/or members of GitHub organisations through your own GitHub OAuth app.
- **Caddy** gets a Let's Encrypt certificate for a domain that points at the server, over ports 80 and 443. The Lore server uses the same certificate, and picks up renewals hourly.

Without a domain, Mango offers an sslip.io name for a public IPv4 address.

Clients then use `lores://your.domain:41337` and sign in with `lore login`. The port is part of the address: without one, `lores://` means 443, where the sign-in pages answer.

- **Sign in on this computer**, on the environment's page, saves the server and runs `lore login` right there.
- **Sign in** in New project's Lore choice opens Settings > Version control > Lore with it already running.

Passwords and the GitHub client secret are typed in the terminal on the server, never in Mango. Users are added and removed from the same place.
