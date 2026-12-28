# Mango Cloud

One program for a Linux server of your own. It keeps in one place what is worth sharing between your computers, your phone and
your team: the list of environments, a Lore server, the Planner's shared boards and collections of assets (models, textures, sounds). It has a dashboard in the browser. Mango
works fully without it.

You need a server with systemd (Debian 12, Ubuntu 22.04, Fedora 36 or newer; x86_64 or arm64), a domain, and port 443 open. Port 80
is not needed.

## Install

```bash
curl -fsSL https://github.com/ReaperMaga/mango/releases/latest/download/mango-cloud-install.sh -o install.sh
sudo sh install.sh
```

It checks the download against its checksum, helps you get the domain to this server (below), makes a user and a service of its own
(`mango-cloud`, without root), gets the HTTPS certificate and prints the address and a setup code. Open the address and make your account with the code: you are the owner. Everyone
else comes by an invite, or with GitHub once you turned that on.

| | |
|---|---|
| `--domain mango.example.com` | use this domain, whose DNS record is there already, and ask nothing |
| `--email you@example.com` | where Let's Encrypt may write to about the certificate |
| `--behind-proxy` | a proxy on the same server does HTTPS; Mango Cloud listens on `127.0.0.1:8480` |
| `--local` | try it on this computer, at `http://localhost:8480`, without a domain |
| `--version X.Y.Z` | this release instead of the newest |

**Update:** in the dashboard, under **Settings**, or by running the same two lines again. The database is copied first; data and
settings stay. [More below](#updates).

**Uninstall:** `sudo sh install.sh --uninstall`. The program and the service go. `/var/lib/mango-cloud` and
`/etc/mango-cloud` stay, and installing again goes on with them.

## Updates

Once a day the server asks GitHub whether there is a newer release, and at once when an admin chooses **Check now** under
**Settings**. The dashboard shows it, and its owner can choose **Update now** there, or have it done **by itself at night** (between 3
and 5, by the server's clock; off at first). The server restarts for an update, which cuts off open terminals and Lore transfers.

Mango Cloud runs without root and can't replace itself. It leaves a note that an update is wanted, and a small service of root's
(`mango-cloud-update`) does the rest: it finds the newest release on GitHub itself, checks it against its checksum, copies the database, installs it and waits until the
new version answers. When it doesn't, the version from before comes back, with a copy of the database it can read. A
release that failed is not tried again at night.

```bash
journalctl -u mango-cloud-update                          # how the last updates went
sudo sh /usr/local/lib/mango-cloud/install.sh --update    # the same from a terminal
sudo systemctl disable --now mango-cloud-update.path      # no updates from the dashboard on this server, now and later
```

In a container, or when the program was put there by hand, the dashboard only says that there is a newer version.

## The domain

The installer asks for a domain, finds the server's public address and asks who manages the domain's DNS:

- **Cloudflare:** it adds the record for you, with a token you make for it. It shows a link that opens Cloudflare with the permissions
  filled in; choose only your domain, and **Custom** with the date it names for the expiration, so the token works for two days at most. It asks before it
  changes a record that is there, and turns Cloudflare's proxy off for this name: the certificate and Lore don't work through it. The token is not
  kept anywhere. Delete it at Cloudflare afterwards.
- **Someone else:** it shows the record to add.

Then it waits until the internet sees the record. `sudo mango-cloud domain` does this part again, for example after the server
got another address. It changes only DNS: to use another domain, run the installer with `--domain`.

To do this it asks Cloudflare's and Google's public DNS where the name leads, and Cloudflare which address this server has, when the server
only knows a private one.

## Ports

| | |
|---|---|
| 443/tcp | the dashboard, the desktop and phone apps, the certificate |
| 41337/tcp and /udp | Lore, once it is installed from the dashboard (the port can be changed there) |

The installer never changes a firewall. It says what to open when `ufw` or `firewalld` is on.

## Settings

They are in `/etc/mango-cloud/env`. After a change: `sudo systemctl restart mango-cloud`. Every setting is also an option of
`mango-cloud serve` (`--help` lists them).

| | |
|---|---|
| `MANGO_CLOUD_PUBLIC_URL` | the address people use, `https://mango.example.com` |
| `MANGO_CLOUD_LISTEN` | address and port to listen on; every address on 443 when left out |
| `MANGO_CLOUD_ACME_EMAIL` | where Let's Encrypt may write to |
| `MANGO_CLOUD_TLS_CERT`, `MANGO_CLOUD_TLS_KEY` | a certificate of your own (PEM), read again when it changes. The `mango-cloud` user must be able to read both |
| `MANGO_CLOUD_BEHIND_PROXY` | `true`: a proxy in front does HTTPS |
| `MANGO_CLOUD_NO_UPDATE_CHECK` | `true`: do not ask GitHub once a day whether there is a newer release |

Behind a proxy, let it pass everything on to `127.0.0.1:8480`, WebSockets included, and set `X-Forwarded-For`. Nothing but the
proxy may reach that port. Lore does not go through the proxy: it needs a certificate of its own then, named in
`lore/config/local.toml` in the data folder.

Without HTTPS the server listens on its own computer only. Passwords and shells on your machines go through it.

## Commands

```bash
sudo mango-cloud domain                  # get a domain to lead to this server
sudo mango-cloud setup-code              # the code for the first account, while there is none
sudo mango-cloud reset-password alice    # a new password for someone, printed once
sudo mango-cloud backup                  # copy the database now
sudo mango-cloud rotate-key              # sign Lore's tokens with a new key
journalctl -u mango-cloud                # the log: one line for each request, never a token or a password
```

Run as root they go on as the service's own user, so the files stay its own.

## What is where, and what the backups hold

Everything is in `/var/lib/mango-cloud`, readable by the service's user only.

| | |
|---|---|
| `mango-cloud.sqlite3` | people, devices, invites, the list of environments and who may use each, the Planner's boards, the asset collections without their files' contents, GitHub's settings |
| `backups/` | copies of that database: one a day (`daily-`), those you ask for (`manual-`), those from before an update (`update-`) and what a newer version had when it was taken back (`undone-`), 7 of each |
| `ssh/` | the server's own SSH key and the host keys it knows |
| `environments/` | the environments as the server uses them |
| `tls/` | the certificate |
| `oidc/` | the key Lore's tokens are signed with |
| `lore/` | the Lore server and everything stored in it |
| `assets/` | the contents of the files in the asset collections, and small pictures of them |

**The backups are of the database only.** They do not hold Lore's store, the assets' contents (`assets/`), the SSH key, `environments/` or the certificate, and they are on the same disk. For a real
backup copy the whole folder to another computer, best with the service stopped. The copies hold the GitHub app's secret: keep
them as safe as the server.

To go back to a copy: stop the service, put the copy in the place of `mango-cloud.sqlite3` (owned by `mango-cloud`, mode 600),
delete `mango-cloud.sqlite3-wal` and `mango-cloud.sqlite3-shm` beside it, and start the service.

An update brings the database up to date by itself, all of it or nothing. An older Mango Cloud refuses a database a newer one has
changed: to go back to the older version, also go back to the copy from before the update (`backups/update-…`).

Assets that are deleted stay in `assets/` for 30 days, so they can be brought back, and the last 20 versions of each file. Nothing is added
that would leave less than 1 GiB free on the disk.

## A machine was reinstalled

The server remembers each machine's SSH host key and refuses a changed one. When you know why it changed:

```bash
sudo -u mango-cloud ssh-keygen -R machine.example.com -f /var/lib/mango-cloud/ssh/known_hosts
```

For a port other than 22 the name is `[machine.example.com]:2222`.

## In a container

`server/Dockerfile` builds an image; the commands are at its top. No image is published.

## From the planner server

The Planner's shared boards work the same here, but data of a separate planner server (`plugins/planner/server`) can't be taken
over yet: its documents name that server's people, who are not this server's.

## Developing

```bash
pnpm install                              # in the repository's root
pnpm --dir server/dashboard dev           # the dashboard alone, with simulated data
pnpm --dir server/dashboard build         # what the program embeds
cd server && cargo run -- serve --data-dir /tmp/mango-cloud
cargo test && cargo clippy --all-targets
MANGO_CLOUD=server/target/debug/mango-cloud node --test tests/mangoCloudLive.test.ts   # in the root
```

[docs/development/mango-cloud.md](../docs/development/mango-cloud.md) is the contract its parts are built against.
