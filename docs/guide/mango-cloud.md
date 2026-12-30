# Mango Cloud

Mango Cloud is a program you can install on a Linux server of your own. It keeps in one place what is worth sharing between your computers, your phone and your team: the list of [environments](./environments), a [Lore](./lore) server, the Planner's shared boards, and collections of game assets. It has a dashboard in the browser.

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

An environment on the server is **private to whoever added it**. Nobody else sees it, admins included, until you [give them access](#give-someone-access). On the server it is what your own computers and phones have in common.

Nothing is added by itself. Both ways put a key on a machine, so each environment waits for your click:

- **Only on this computer**: **Add to server** puts the *server's* public key on the machine, over your own access, and adds it to your environments there. It takes an admin.
- **Only on the server**: **Add** has the server put *this computer's* public key on the machine. The environment then shows in **Settings > Environments** like any other. Those others gave you say whose they are.

An environment that is already on both sides, even under another name, is recognised as the same machine and not listed twice.

**What stays in step:** the name, the SSH address and port, the public address, the Incus remote and the Tailscale tags. Mango looks when it starts, when its window comes to the front and once a minute, and sends your own changes. When the same entry was changed in two places, the server's newest version counts.

**Your own entries stay yours.** The server never changes where one of your own environments leads, and never removes one from your computer. If it got another address on the server, its row says so, and **Use that address** takes it over. An environment you *added* from the server follows the server.

**What does not travel:**

- **Private keys.** The server has one key of its own and every computer has its own. Only public keys go anywhere.
- Your own way to a machine. An environment you added to the server keeps your SSH alias and key on this computer.
- Environments someone shared with you by a link. They are not yours to share on.
- Machines you reach through a jump host in your SSH configuration, which the server doesn't have.
- Projects and chats. A remote project's chats are [kept inside its environment](./environments), as before.

**Removing:**

| You choose | What happens |
| --- | --- |
| **Remove from this computer** (one you added from the server) | It leaves this computer's list, and this computer's key comes off the machine. The server and everyone else keep it |
| **Remove from the server** (one of yours) | It leaves the server, and with it the computers and phones that added it from there, also those of everyone you gave access. An entry a computer had by itself stays |
| **Remove from Mango** in Environments, for one you added to the server | It leaves this computer and the server |

None of these deletes a container or anything else on a machine; only keys are taken off.

### Give someone access

You decide person by person who else may use one of your environments. They need an account on the server, and any role will do, a plain member too.

- **In Mango**: **Access** in the environment's row under **Settings > Mango Cloud** lists everyone on the server, each with a switch.
- **On the dashboard**: the same switches, under **Access on this server** on the environment's page.
- **With an invite**: whoever makes one under **People** can pick environments of their own under **Access to your environments**. The new person has them as soon as they accept.

The environment then shows up for them, with your name on it, and they add it to their computers and phones like one of their own. They can use **everything on the machine**: terminals, projects, chats, installing components. What stays with you is the entry itself, setting the machine up, its Lore server, its share links, and who else gets in.

Turn the switch off to take access back. The environment leaves their computers and phones, and the server takes their keys off the machine. If the machine doesn't answer at that moment, Mango names it and the server keeps trying.

**Good to know:**

- Give access only to people you trust with the whole machine. Someone who had it could have left themselves a way in of their own, and taking access back doesn't look for one.
- Whoever runs the server can reach every machine on it, because the server's key is on them. The dashboard doesn't show an admin your environments, but the computer it runs on holds that key.
- When you change an environment's address to another machine, the keys on the earlier machine stay there.
- Someone removed from the server loses their access everywhere, and the environments they had added leave the server with them.
- An admin who becomes a member keeps their environments, but can't add new ones.

For someone without an account on the server, a [share link](./environments#sharing-an-environment) works as before.

## Lore

**Add to this computer** saves the server's Lore server under **Settings > Version control > Lore**, and **Sign in** runs `lore login`, which uses your Mango Cloud account in the browser. The Lore server is installed, updated and removed on the dashboard's Lore page.

### Look into the repositories

While the Lore server runs, the dashboard's **Lore** page lists its repositories and the latest changes in all of them. Everyone with an account on the server can read them there; nothing can be changed. How the server itself stands, how to sign in and what admins change are under **Server**.

A repository opens with:

- **Files**: one folder at a time on the branch you pick, with who changed each entry last and when. A README shows below. Text and pictures (PNG, JPEG, GIF, WebP and AVIF) open in the page, and files can be downloaded, whatever their size. Pictures a README takes from the web are not loaded.
- **History**: the changes by day. A file's or folder's **History** shows only its own. It ends where the file was moved from elsewhere: **Open it as it was before** in that change leads to the old path and what came earlier. A change's page lists what it added, changed, moved and deleted, with the lines of a text file, and **Files as they were then** goes back to that state.
- **Branches** and **People**: the newest change of each branch, and who made the newest revisions (at most 500 are counted).
- **Clone**: the commands to sign in and get the repository.

The address in the browser names the place you are at, so you can send it to someone on the server.

## Planner

With the [Planner plugin](https://github.com/ReaperMaga/mango/tree/main/plugins/planner/) installed, **Connect** in its row connects it to the server's shared boards. There is no token to paste, and the Planner itself offers it with **Connect shared boards**. The row then says when the boards cannot be reached. In the Planner you see who else is online and which page they have open, once the server is updated. A planner server of its own still works with an address and a token, under **Settings > Planner server**.

## Assets

Collections of models, textures, sounds and other files that a team shares. In Mango they open with the [Asset Browser plugin](https://github.com/ReaperMaga/mango/tree/main/plugins/asset-browser/); on the dashboard's **Assets** page everyone with an account gets to theirs in the browser, on a phone too.

- Everyone can make a collection. **Share** adds people by name, each as **Can view**, **Can edit** or **Can manage**, or opens it to everyone on the server. Admins can manage every collection.
- Add files with **Add files**, by dropping files or whole folders, or by pasting. Uploads go on while you look at other pages of the dashboard, not after you close it.
- When names are taken in that folder, you are asked once what to do with all of them: replace, keep both or skip. If an upload broke off, add the same folder again and choose skip: only what is missing is sent.
- Models, pictures, sounds, videos and text open in the page. **Download** saves one file as it is, and several files or a folder as a zip.
- Unity prefabs show put together in 3D and materials on a ball. What they use is found by the ids in the `.meta` files, so add those too: whole folders of a project are best.
- On a phone a tap opens a file; hold one to select several.
- The address names the folder or file you are at, so you can send it to someone who is in the collection.

The daily backup does not contain these files: copy the server's `assets` folder yourself.

## Updates

When there is a newer version, the dashboard's **Overview** and **Settings** say so. The server looks once a day; **Check now** beside the version in **Settings** looks at once. The owner can choose **Update now**, or turn on **Update by itself at night** (between 3 and 5, by the server's clock). The server restarts for it, which cuts off open terminals and Lore transfers. The database is copied first, and if the new version doesn't start, the one from before comes back.

The desktop and phone apps update on their own, as before.

## When something is wrong

- **Can't reach**: the page says why. Your environments keep working, since Mango reaches them directly, and changes you make are sent once the server answers.
- **An environment is gone**: its owner took your access back or removed it from the server.
- **Signed out**: someone removed this computer in the dashboard, or your account is gone. **Connect again** starts over.
- **A machine did not answer** while adding: nothing was added. Start the machine and try again.

## Disconnect

**Disconnect**, in the server's ⋯ menu, ends this computer's sign-in and has the server take this computer's key off the machines. Environments you added from the server leave the list, and your own stay. If a machine doesn't answer at that moment, Mango names it, and the server tries again later. If the server itself can't be reached, remove this computer under the devices in the dashboard.
