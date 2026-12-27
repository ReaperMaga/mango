# Mango Cloud

Mango Cloud is a program you can install on a Linux server of your own. It keeps in one place what is worth sharing between your computers, your phone and your team: the list of [environments](./environments), a [Lore](./lore) server, and the Planner's shared boards. It has a dashboard in the browser.

**It is optional.** Mango works fully without it, and everything on your computer keeps working while the server can't be reached.

## Install one

You need a Linux server with systemd, a domain, and port 443 open:

```bash
curl -fsSL https://github.com/ReaperMaga/mango/releases/latest/download/mango-cloud-install.sh -o install.sh
sudo sh install.sh
```

It asks for the domain and helps you point it at the server: if Cloudflare manages it, the setup adds the DNS record with a token you make for that one change, otherwise it shows the record to add. It gets the HTTPS certificate by itself, then prints an address and a setup code. Open the address and make your account with the code: you are the owner, and invite everyone else from the dashboard. Options, updates, ports and settings are on [the server's own page](https://github.com/ReaperMaga/mango/blob/main/server/README.md).

## Connect this computer

1. Click the cloud at the right of the title bar, or open **Settings > Mango Cloud**. Enter the server's address and choose **Connect**. The address must be `https`, except for a server on this same computer.
2. Your browser opens the server's page. Sign in there, with your password or GitHub.
3. Compare the code on the page with the one in Mango. If they match, allow this computer.

Mango never sees your password. It gets a sign-in of its own, kept in your system's keychain, and you can take it back at any time under the devices in the dashboard. **Cancel** in Mango stops waiting.

The page then shows the server, who you are there, and its services. **Open dashboard** opens it in the browser.

The cloud in the main window's title bar shows the connection at a glance: a check while connected, a crossed-out cloud when the server can't be reached, and a warning when this computer was signed out. Click it for the dashboard, a new check, or the server's page in Settings.

## Environments

Environments are shared between the owner and the admins of a server. Members don't see them.

Nothing is shared or added by itself. Both put a key on a machine, so each environment waits for your click:

- **Only on this computer**: **Share** puts the *server's* public key on the machine, over your own access, and adds it to the shared list. Every admin can then use it.
- **Only on the server**: **Add** has the server put *this computer's* public key on the machine. The environment then shows in **Settings > Environments** like any other.

An environment that is already on both sides, even under another name, is recognised as the same machine and not listed twice.

**What stays in step:** the name, the SSH address and port, the public address, the Incus remote and the Tailscale tags. Mango looks when it starts, when its window comes to the front and once a minute, and sends your own changes. When the same entry was changed in two places, the server's newest version counts.

**Your own entries stay yours.** The server never changes where one of your own environments leads, and never removes one from your computer. If an admin gives a shared one another address, its row says so, and **Use that address** takes it over. An environment you *added* from the server follows the server, so only connect to a server whose admins you trust.

**What does not travel:**

- **Private keys.** The server has one key of its own and every computer has its own. Only public keys go anywhere.
- Your own way to a machine. An environment you shared keeps your SSH alias and key on this computer.
- Environments someone shared with you by a link. They are not yours to share on.
- Machines you reach through a jump host in your SSH configuration, which the server doesn't have.
- Projects and chats. A remote project's chats are [kept inside its environment](./environments), as before.

**Removing:**

| You choose | What happens |
| --- | --- |
| **Remove from this computer** (one you added from the server) | It leaves this computer's list, and this computer's key comes off the machine. The server and everyone else keep it |
| **Remove from the server** | It leaves the shared list, and with it the computers that added it from there. Your own entry stays, and so does anyone else's own |
| **Remove from Mango** in Environments, for one you shared | It leaves this computer and the shared list |

None of these deletes a container or anything else on a machine; only keys are taken off.

## Lore

**Add to this computer** saves the server's Lore server under **Settings > Version control > Lore**, and **Sign in** runs `lore login`, which uses your Mango Cloud account in the browser. The Lore server is installed, updated and removed on the dashboard's Lore page.

## Planner

With the [Planner plugin](https://github.com/ReaperMaga/mango/tree/main/plugins/planner/) installed, **Connect** in its row connects it to the server's shared boards. There is no token to paste. A planner server of its own still works with an address and a token, under **Settings > Planner server**.

## Updates

When there is a newer version, the dashboard's **Overview** and **Settings** say so. The owner can choose **Update now**, or turn on **Update by itself at night** (between 3 and 5, by the server's clock). The server restarts for it, which cuts off open terminals and Lore transfers. The database is copied first, and if the new version doesn't start, the one from before comes back.

The desktop and phone apps update on their own, as before.

## When something is wrong

- **Can't reach**: the page says why. Your environments keep working, since Mango reaches them directly, and changes you make are sent once the server answers.
- **Signed out**: someone removed this computer in the dashboard, or your account is gone. **Connect again** starts over.
- **A machine did not answer** while sharing or adding: nothing was added. Start the machine and try again.

## Disconnect

**Disconnect**, in the server's ⋯ menu, ends this computer's sign-in and has the server take this computer's key off the machines. Environments you added from the server leave the list, and your own stay. If a machine doesn't answer at that moment, Mango names it, and the server tries again later. If the server itself can't be reached, remove this computer under the devices in the dashboard.
