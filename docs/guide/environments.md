# Remote environments

Run agents on your own Linux machines, reached over SSH: a single machine as one environment, or [Incus](https://linuxcontainers.org/incus/) containers and VMs on a server. A project in an environment works like one on your computer: chats, the terminal, Changes, Files, Pull requests and the browser all work there. Other computers and the [phone app](./ios) can pick up the same chats.

Nothing of Mango's keeps running there except what works for you: a [chat's turn](#chats-go-on-without-mango) until it is done, and an [Orchestrator run](./orchestrator). Everything else is one `ssh` call, and Mango never sees a password. To have the same list on all your computers, and share it with your team, there is the optional [Mango Cloud](./mango-cloud#environments).

Everything starts in **Settings > Environments** (also **Environments** in the command palette and on the welcome screen). The page lists your machines with their environments under them, and what others share with you under **Shared with you**. Each row says how it stands: ready, stopped, or how many sign-ins are missing.

**Add machine…** asks how to reach it (`user@host` or an alias from `~/.ssh/config`, an optional port, and your SSH keys, a key file or a password), looks at it when keys get in (its system, sudo, Docker, Incus and addresses, without changing anything), and asks how to use it: as **one environment**, or as a **server for several** (with Incus). A machine that has Incus is offered as a server first.

## A single machine

The machine itself is the environment, set up like a container: the `agent` user with passwordless `sudo` and a work folder, then the components you pick (the same ones as a [new environment](#create-an-environment), plus the GPU desktop and Unity, which only a single machine offers). Debian and Ubuntu only.

- **Setting it up** signs in to your own account there, in a terminal on the machine's page, where `ssh` asks for the machine's password (if you chose a password) and `sudo` for yours. It installs the base system and adds a key Mango made for this machine to the `agent` user, then installs the rest.
- **Everyday work** (agents, git, files, terminals, installing more) signs in as `agent` with that key, so nothing asks for a password again. Your `~/.ssh/config` still applies (aliases, jump hosts, known hosts).
- Agents can change anything on the machine through `agent`'s `sudo`: use a machine meant for this.
- If Mango can't sign in as `agent` (the setup didn't finish, or the key went missing), its row and page say so and offer the setup again. Running the setup again is safe.
- Its page has no start or stop. Its ⋯ menu edits how Mango reaches your account (name, destination, port, key file or password, and the public address share links use), sets it up again, shares it, and removes it from Mango, which takes Mango's key and every share link's key off the machine when it answers and leaves the `agent` user, what is installed and the projects there.
- It can be **shared** with a link, like an environment on a server: see [Sharing a single machine](#sharing-a-single-machine).
- A **Lore server** an older Mango set up on a machine keeps its section on the machine's page: see [Lore](./lore#lore-servers-set-up-by-an-older-mango).
- A machine with a graphics card can share **its own screen** and run **Unity**: see [Unity on a GPU machine](#unity-on-a-gpu-machine).

### Unity on a GPU machine

A single machine with Ubuntu Desktop 22.04 or 24.04 and an NVIDIA card can run the Unity Editor on its real, GPU-drawn screen, which you open from Mango like the desktop. Unity on Linux supports only those two Ubuntu releases, on X11 (Ubuntu 26.04 has no X11 session for GNOME).

**Before you start** (on the machine, once):

1. Install the NVIDIA driver and reboot: `sudo ubuntu-drivers install`, or for a GTX 10-series card (Pascal) `sudo apt install nvidia-driver-580`, the last driver branch that supports it. With Secure Boot on, enroll the driver's key when the reboot asks. Mango checks the driver but never installs one.
2. Without a monitor, plug an HDMI or DisplayPort dummy plug into the card: the driver shows no screen without one.

**The GPU desktop** component then:

- checks the driver (`nvidia-smi`) and stops with what to do when there is none,
- sets GDM to X11 and to log the `agent` user in by itself, so Unity runs as the user the agents run as (they share files and `localhost` ports). Your `custom.conf` is kept once as `/etc/gdm3/custom.conf.mango-orig`. If someone else is signed in on the screen, it asks you to sign them out first, since restarting GDM would end their session,
- turns off the screen lock (the `agent` user has no password to unlock it with), blanking and automatic suspend for that session,
- checks that the screen is drawn by the GPU (`glxinfo`), not in software,
- shares the session with `x11vnc` on `127.0.0.1` only, behind the same noVNC page as the desktop, so **Open desktop** works the same way.

It is offered on single machines only, and takes the place of the **Desktop** (they use the same ports; installing one switches the other off). Scripts on the machine find its display with `eval "$(mango-display)"`.

**Unity** installs Unity Hub and Unity's command line (`unity`) from Unity's own apt repository, for the `agent` user. Like the GPU desktop it is offered on single machines only, not in Incus or shared environments. Tick it under **Add agents or tools…** and Mango asks how:

- **Hub and an Editor:** Mango offers the version your projects in this environment were saved with (their `ProjectSettings/ProjectVersion.txt`), or you type one with its changeset, or paste a `unityhub://` link from Unity's download archive. Tick the modules (Linux IL2CPP, Linux Dedicated Server, Windows, macOS, Android with its SDK, NDK and JDK, iOS, Web, Documentation). Unity's command line installs it in a terminal on the page, where you answer its license questions. **Add Editor…** adds another Editor or more modules later.
- **Hub only:** install Editors yourself in a terminal in the environment:

  ```sh
  unity editors -i                                                     # what is installed
  unity install 6000.0.23f1 -c 1c4764c07fb4 -m linux-il2cpp --cm       # an Editor, with modules
  unity install-modules --editor-version 6000.0.23f1 -m android --cm   # more modules
  unity install-path --set ~/Unity/Hub/Editor                          # where Editors go
  ```

The Editors installed show on the Unity row. Sign in to Unity and pick a license in Unity Hub over the desktop (or run `unity auth login` in a terminal): Mango never asks for your Unity password.

## An Incus server

All it needs is SSH access with your own keys and agent, and `sudo`.

- **A plain Debian or Ubuntu server:** Mango installs Incus for you from the server's page: its packages, a storage pool, a network, and your SSH user in `incus-admin`.
- **Incus installed but not initialised:** Mango sets it up.
- **An existing Incus:** works as is, optionally with an Incus remote that points at IncusOS hosts.

The page shows its three parts (Incus, storage and network, your access) and which one is running; a terminal opens when `sudo` asks for your password, and **Show output** shows it any time. The server's page also updates Incus later.

**Terminal** on the server's page opens a login shell on the server itself, as your SSH user: the machine where Incus runs, not an environment in it.

### Tailscale

Optional, per server. New environments join your tailnet with the tags you set (for example `tag:mango`, so your ACLs keep them on their own network) and with Tailscale SSH. They sign in through a link in the terminal, or with an auth key read from a file on the server. Mango never reads the key itself. Signing in to Tailscale on a machine already on your tailnet leaves it as it is, its own settings (such as its hostname) included.

## Create an environment

**New environment…** under a server asks for a name, the system and size (Ubuntu or Debian, container or VM, CPUs, memory and disk) and the agents and tools to install:

| Tool | What you get |
| --- | --- |
| Agent user and build tools | The `agent` user that agents run as |
| Claude Code, Codex, OpenCode | The agent CLIs |
| GitHub CLI | `gh`, for private clones, pushes and pull requests |
| Node.js | Official builds from nodejs.org: the current LTS or any version |
| Java | SDKMAN for the `agent` user, with the current Temurin LTS or any vendor and version SDKMAN offers |
| Chromium for agents | A headless Chromium with Playwright's MCP server, registered with Claude Code, Codex and OpenCode, so agents can open pages, read them and take screenshots |
| Desktop | An XFCE desktop you can view in Mango. Every agent gets a screenshot tool for it: ask for a screenshot and the picture shows in the chat |
| GPU desktop | Single machines only: the machine's own screen, drawn by its NVIDIA GPU, to view in Mango instead of the desktop. See [Unity on a GPU machine](#unity-on-a-gpu-machine) |
| Unity | Single machines only: Unity Hub and Unity's command line, and the Editor and modules you pick. See [Unity on a GPU machine](#unity-on-a-gpu-machine) |
| Docker | Engine with Compose and Buildx, usable by the `agent` user. A container gets Incus nesting turned on, which restarts an existing one once |
| Tailscale | Joins your tailnet |
| Lore | Epic Games' [Lore](./lore) CLI |

The dialog closes and the environment's page shows the rest: what is being installed and how far it is, with a row for each tool. You can leave the page or close Settings: the setup goes on while Mango is open, and Mango asks before it quits in the middle of one. The output is hidden until something needs an answer; **Show output**, or the row of the tool being installed, shows it. If a tool can't be installed, its row and the top of the page say so, with **Try again**: what is there already stays.

When everything is installed, the page lists the sign-ins that are left, and one button goes through them one after another.

Node.js and Java have a version picker, in the dialog and in their row on the environment's page. It lists every version from nodejs.org or SDKMAN, grouped by release line or vendor, with a search field (`21 tem`, `lts`, `22.11`). Picking one on the page installs it or switches to it.

## An environment's page

The line at the top says what is next, with the button that does it: start it, sign in to what is missing, or try a failed setup again. When nothing is left to do, the line is gone and the page says **Ready**.

Below it, **Agents** and **Tools** have one row each, with the version, the account and one next step:

- **Sign in** runs the tool's own flow inside the environment. Claude Code, Codex, GitHub and Tailscale show the code or link to open in your browser right in the row; a tool that asks for something you type (a key, a provider, a GitLab server) opens its terminal there. Mango never sees what you type. **Sign in to both** or **Sign in to all** at the top goes through the missing ones in turn.
- **Signed in** or **Connected** once it is. Mango reads this when the page opens and after each sign-in, for the agents, GitHub, GitLab and Tailscale.
- **Open the row** for the rest: updating it, another version of Node.js or Java, another account or server, opening the desktop.
- **Add agents or tools…** installs more. **Update all tools** in the ⋯ menu updates what is there: Node.js to the newest release of its line; Java keeps its version and updates SDKMAN.
- **New chats start with** sets the agent, model and effort of new chats in this environment.

From the same page you can also:

- **Start, stop, restart** and **delete** it (you type the name to confirm).
- **Get rid of a stale one.** An environment its server no longer lists, or that Mango can't read, still offers **Check again** and **Delete** on its page; a machine there offers **Remove**, and one shared with you **Leave**. A setup that failed or was stopped therefore never leaves something you can't remove.
- **Rename** it. Incus renames only stopped environments, so a running one is stopped and started again. Its projects and chats in Mango move to the new name.
- **Resize** it: CPUs, memory and disk, under its **⋯** menu. A disk only grows, and a VM's file system grows when it next starts.
- **Connect OpenCode**: OpenCode Go takes an API key, and **Connect a provider** runs `opencode auth login`, which asks which. Paste the key or pick a provider in the row's terminal.
- **Open a terminal**, or **view the desktop** in Mango (noVNC, tunnelled over SSH, never exposed to the network).
- **Open a project folder** there, optionally cloning a repository into it.

## Projects in an environment

Once you have an environment, **Open folder in environment…** stands beside **Open folder…** wherever Mango offers it: the project menu, the **+** beside **Projects**, a right-click in the sidebar, the welcome screen and the command palette. **Open folder…** (<kbd>Ctrl</kbd> <kbd>O</kbd>) is always this computer. The dialogs have a **Where** choice of any running environment, grouped by server, with **Shared with you** last; **New project** and **Clone repository** offer this computer there too, and start with the place the project in view is in.

- **Open folder in environment** starts in the environment of the project in view, or else the one you used last, and browses its folders in Mango's own picker (git repositories are marked), or you type a path.
- **New project** makes the folder there, with `git init` if you want it.
- **Clone** runs `git clone` inside the environment. Private repositories need the GitHub CLI signed in there.

Once a project lives in an environment:

- **Chats** run the agent inside it as the `agent` user. Stopping a run stops the agent's processes there too.
- **The terminal** opens a shell there.
- **Changes and branches** run git inside the environment as the `agent` user, so commits use that user's git identity and pushes use its credentials. It is read a little less often than on your computer, since every read goes over SSH.
- **Files** browses, opens and saves files inside the environment. Every path stays inside the project folder.
- **Pull requests** finds the GitHub repository from the git remotes in the environment, then reads and merges through the GitHub CLI on your computer. For GitLab, Mango uses the `glab` signed in inside the environment.
- **Attachments** go along: pictures inline, and other files (PDFs, documents, logs, archives) are copied to `~/.local/share/mango/attachments` of the `agent` user, where the agent reads them.
- **The browser:** `localhost` addresses are the environment's own, tunnelled over SSH. See [Browser](./browser#remote-projects).

**New chats** in an environment start with its own agent, model and reasoning effort, set in one picker with **New chats start with** on the environment's page. The models and the effort levels each takes are read from the agent's CLI inside the environment, so they can differ from this computer's. **Default** follows Settings > Chats, and a project can still set its own.

The title bar shows the project's branch next to a server mark that opens the **Environment** tool window.

### The Environment tool window

The tool window's last tab (<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>H</kbd>) is named after where the active project runs. It stands after a separator with the environment icon the sidebar uses. While the tool window is closed, that icon is at the end of the chat area's tab bar.

It shows the same rows as the environment's page, smaller: what is next, the agents and tools with their sign-ins, **Add agents or tools…**, and the folder, size and addresses. Its ⋯ menu has the rest, and **Environment page** opens the full one. For a project on this computer it shows the folder, opens a terminal there and offers to open a folder in an environment. It checks the environment when it opens, never in the background.

## Chats go on without Mango

A chat's turn runs in the environment, not on your computer or phone. Quit Mango, close the laptop, lock the phone or lose the network: the agent works on until it is done or you stop it. When you open Mango again, on any device, the chat catches up with everything that happened.

- **Approvals and questions** wait for you, however long it takes. What your approval rules allow or deny is decided in the environment, so those never hold a turn up. In **Full auto** nothing asks.
- **One device follows a turn at a time.** Open the chat on another one to go on there: the first lets go, and the turn does not notice.
- **Stop** ends it at once. If the environment can't be reached just then, Mango ends the turn as soon as it can.
- **Messages waiting to be sent** go out after the turn, from the device you wrote them on, so that one has to be open. The desktop does not keep them when you quit.
- **Mango's own tools**, the built-in browser, asking other agents and plugins' tools, reach the agent only while the computer that started the turn is connected.
- Restarting or stopping the environment ends its turns. The chat then says so.

This needs Node.js 20 or newer in the environment. Where there is none, Mango puts a copy of its own under `~/.local/share/mango/chat`, checked against its published checksum; nothing else uses it. If that fails, the chat says why and runs over the connection instead: such a turn stops when nobody was connected for 30 minutes.

## Dropped connections

A run keeps going in the environment when the network or the server goes away. The chat says **Reconnecting to *environment*** and stays Working. Mango attaches to the run again as soon as the server answers: it checks every few seconds, and at once when your computer is back online or the window comes to the front. Nothing the agent wrote meanwhile is lost, and messages you sent meanwhile go out once it is back.

When an environment has no storage left, a run does not start there and the chat says so. A btrfs storage pool can be full while `df` still shows free space: on the server, `btrfs filesystem usage` on the pool shows whether anything is left unallocated.

A remote terminal whose connection drops says so and starts a fresh shell in the same tab when the server is back. The Changes and Files views, the shared chats and the agents' browser tools reconnect on their own too.

## Chats on several computers

A remote project's chats are also kept inside its environment (`~/.local/share/mango/chats/` of the `agent` user), so every computer that opens it, yours or one it is shared with, sees the same chats.

- A change is sent a few seconds after it happens, at least every 15 seconds while an agent replies.
- Mango looks for changes from other computers when a remote project opens, when its window comes to the front, and every minute while it is in front.
- Deleting such a chat deletes it on the other computers too.
- When two computers change the same chat, the environment's copy wins, unless the chat is running on yours.

## Sharing an environment

Give one person full access to one environment, and nothing else on the server, with a one-line `mango://join/…` link or its QR code: **Share…** beside **People** on the environment's page. Say:

- **Who it is for.**
- **How they reach it:** over the internet, through a port on the server that leads only into that environment (using the server's public address or its SSH host), or over Tailscale when the person is on your tailnet.
- **When access ends:** after 1, 7 or 30 days, or never.

The first share installs an SSH server in the environment, which can take a few minutes.

::: warning The link is a key
It gives root inside the environment. Mango shows it only once and keeps no copy, so send it privately. **Revoke** any share under **People** and the link stops working.
:::

### Joining

Whoever gets a link needs no server of their own. Open the link in Mango, or paste it under **Settings > Environments > Join with a link…** (also **Join a shared environment** in the command palette). Mango shows what it leads to and when access ends before saving anything, then connects straight into that environment.

It appears under **Shared with you**, with everything on this page except starting, stopping, deleting and sharing. **Leave** removes it and deletes its key from your computer.

### Sharing a single machine

A [single machine](#a-single-machine) is shared with **Share…** on its page with the same kind of link, which the desktop app and the [phone app](./ios) join the same way. There is no Incus and no forwarded port: people connect to the machine's own SSH server, as the `agent` user, with the key in the link.

- **Over the network:** at the address Mango reaches the machine at, on the same port, or at the **Public address** you set in its settings (**Edit…**). An address on a private network (a home or office LAN like `192.168.1.20`, a `.local` name) works only for devices on that network or on a VPN into it; Mango says so with the link. A machine Mango reaches through a jump host or proxy needs a public address first.
- **Tailscale:** the machine's tailnet address, when it is on your tailnet. If Tailscale SSH is on there it answers port 22 itself, so a link uses another port of the SSH server. When it has none, the dialog offers **Add port 22022 and create link**: the SSH server also listens on port 22022 (on every address, with the same settings; Tailscale SSH stays on), through `/etc/ssh/sshd_config.d/10-mango-tailnet.conf`, which you can delete to undo. Mango checks that both ports answer afterwards and puts the server back if not.

Apart from that one port, which only your click adds, nothing on the machine is installed, opened or reconfigured: Mango signs in as `agent`, adds the link's key to that user's own `~/.ssh/authorized_keys` and reads the machine's host key, which the link pins. The link gives everything `agent` has, which includes root through its `sudo`: treat it like a key to the machine. **Revoke** takes the key out and ends that link's open sessions; access that ends after 1, 7 or 30 days is enforced by the SSH server itself. Removing the machine from Mango revokes every link to it. Chats made on the machine from your computer and from whoever joined it are the same chats.

## Lore servers

Lore servers are installed on [Mango Cloud](./mango-cloud). One an older Mango set up on a machine or in an environment keeps running, with its own section on that page: see [Lore](./lore#lore-servers-set-up-by-an-older-mango).
