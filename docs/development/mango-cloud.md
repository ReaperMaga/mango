# Mango Cloud

One program people may install on a Linux server of their own. It has a dashboard in the browser and holds what is worth
having in one place: the list of environments, a Lore server, the Planner's shared boards and a team's assets. **Mango works fully without it.**

This page is the contract its parts are built against. Change it in the same commit as the code.

## What goes where

| | Desktop | Dashboard | Phone |
|---|---|---|---|
| Environments: add machine, create, components, sign-ins, shares, terminals | yes, by itself | the same, from the server | as before |
| Install, update, publish a **Lore server** | no | yes, a page of its own | no |
| `lore login` on this device | yes | no | inside an environment |
| Sign in to Mango Cloud, take its environments | yes | | yes |
| Say who may use one's own environments | yes | yes | no |
| People, invites, devices, backups | no | yes | no |

A Lore server an older Mango put in an environment or on a machine keeps running. The desktop still shows it, signs in to it,
restarts, updates, publishes and removes it; only installing a new one is gone.

## Parts

```
crates/mango-envs/   the environments' backend, shared: the desktop's Tauri commands and the server both call it
server/              mango-cloud (Rust, axum, SQLite): one binary, the dashboard embedded
  src/api.rs         ApiError, ApiResult          src/state.rs   AppState, Config
  src/db.rs          Db: one SQLite file; each module owns its tables and exports SCHEMA (its steps, below)
  src/auth.rs        Person, Role, Caller, Admin (extractors); may become a folder
  src/oidc.rs        the OpenID Connect issuer the Lore CLI signs in with
  src/lore.rs        the Lore server: a pinned loreserver run as a child process
  src/lore/browse.rs what is in its repositories, read for the dashboard through Lore's own gRPC API
  src/planner.rs     plugins/planner/server/PROTOCOL.md, under /planner
  src/assets.rs      the Asset Browser's collections: files on the disk, everything else in the database
  src/domain.rs      `mango-cloud domain`: the questions, Cloudflare's API, where a name leads
  src/envs.rs        /api/call, /api/events, /api/sync
  src/updates.rs     looking for a newer release, asking root's update service for it, the switch for the night
  dashboard/         a Nuxt SPA that uses the desktop's tokens, controls and environment components through `~`
```

### Changing the database

People host this with data in it, so tables change by steps. A module's `SCHEMA` is a list of SQL steps, and `schema_versions` in the file
says how many each module has had. To change a table, **add a step at the end; never edit, move or take out one that was in a release**.
A new module brings a `SCHEMA` of its own and joins `AppState::schemas`.

- When the program opens a file that lacks steps, it copies the database to `backups/update-…` first, then runs them all in one transaction: every one or none.
- Foreign keys are not enforced during steps, so a table can be made anew under its old name, and are all checked before the end.
- A file a newer version has changed is refused and left as it is.

## The shared crate

```rust
pub trait Shell: Send + Sync + 'static {
    fn data_dir(&self) -> Result<PathBuf, String>;
    fn emit(&self, event: &str, payload: serde_json::Value);
    fn version(&self) -> &str { "0" }             // which Mango: TERM_PROGRAM_VERSION, the user agent
}
#[derive(Clone)] pub struct Ctx;                 // Ctx::new(impl Shell); owns the terminals, tunnels and locks
pub async fn dispatch(ctx: &Ctx, command: &str, args: serde_json::Value) -> Result<serde_json::Value, String>;
pub fn is_command(command: &str) -> bool;        // the fixed list dispatch knows
```

- Every `env_*` command, `pty_write`, `pty_resize` and `pty_kill` keep their names, arguments and answers from `app/types/ipc.ts`.
  Arguments arrive as the frontend sends them (camelCase).
- `pty_spawn` (a shell on the computer Mango runs on) is **never** in `dispatch`: the dashboard gets no shell on the server itself.
- `env_desktop_open` answers a port on the computer it ran on, which a browser elsewhere cannot open: not in `dispatch`.
- The crate is never released by itself: its version stays `0.0.0`, and `Shell::version` says which Mango uses it.
- No Tauri in the crate. The desktop's `#[tauri::command]`s are thin wrappers.
- `keys::trust(ctx, host_id, public_key, label)` and `keys::untrust(ctx, host_id, public_key)`: add or take off one Ed25519 public key
  in the `authorized_keys` of the account Mango signs in to there (the Incus host's SSH user; a machine's `agent`). Idempotent,
  validated, quoted, and it never touches another line.
- `ssh::use_config(path)`: every ssh reads that file instead of `~/.ssh/config` (only the server calls it: OpenSSH ignores `$HOME`).
  `ssh::host_keys(ctx, host_id)`: the host keys pinned here for a host, never what the network answers. `ssh::login_user(host)`: the account there.

## HTTP

JSON, camelCase. Errors: `{ "error": { "code", "message" } }`. Times are unix ms. Cookie sessions (dashboard) or
`Authorization: Bearer mgs_…` (devices). A cookie request that is not GET, and the WebSocket, must carry an `Origin` equal to the
server's own. Admin means owner or admin.

### Sign-in and people (`auth`)

| | Who | |
|---|---|---|
| `GET /api/state` | anyone | `{ version, publicUrl, needsSetup, me: Person \| null, github: boolean }` (`github`: "Sign in with GitHub" is on) |
| `POST /api/setup` | anyone, once | `{ code, handle, name, password }`: the first owner. `code` is printed in the server's own terminal |
| `POST /api/login` `POST /api/logout` | | `{ handle, password }` → `{ me }` |
| `PATCH /api/me` | signed in | `{ name?, password?, currentPassword? }` → `{ me }` |
| `GET /api/people` `PATCH /api/people/{id}` `DELETE …` | admin | `Person & { createdAt, lastSeenAt }`; patch `{ role?, keep? }`. Deleting revokes everything they had, takes their devices' keys off the machines and their own environments off the list, and answers `unreachable` too. A role changes nothing about the environments someone is in |
| `GET /api/invites` `POST /api/invites` `DELETE /api/invites/{id}` | admin | post `{ label, role, expiresInDays, envs? }` → `{ invite, url }`; the URL is shown once: `<publicUrl>/invite#<token>`. `envs`: ids of the inviter's own environments whoever accepts gets into; an answer names (`envs: string[]`) only the asking admin's own |
| `POST /api/invites/look` `POST /api/invites/accept` | anyone | `{ token }` → `{ label, role, expiresAt }`; `{ token, handle, name, password }` → `{ me }` |
| `GET /api/devices` `DELETE /api/devices/{id}` | signed in (own), admin (all: `?all=1`) | `{ id, name, kind: 'desktop' \| 'phone' \| 'lore', person: Person, createdAt, lastSeenAt }`; delete → `{ unreachable: string[] }`, the machines that still hold its key |

`Person`: `{ id, handle, name, role: 'owner' \| 'admin' \| 'member' }`. `id` and `handle` never change: Planner documents hold the id, Lore
writes the handle on every revision.

What decides who gets in later is the dashboard's alone: with a device's token, changing people, invites, passwords, GitHub's settings or other
devices, and allowing another device, answers `403 dashboard_only`. A device may sign itself out. Too many tries answer `429 too_many`. A body has at most 64 KiB (`413 too_large`), except for `/api/call`
(2 MiB), `/planner/v1/write` (64 MiB) and in `/api/assets` a file's bytes (8 MiB), long lists of ids and an entry's `look` (512 KiB); who is asking is decided once the whole body is there. Someone without a
password (they came by GitHub) sets one without `currentPassword`. A new password ends every other browser session; devices stay, and are listed.

**A device signs in** without a password ever reaching it, and each has a login of its own:

1. `POST /api/device/start` `{ name, kind, publicKey }` → `{ deviceCode, userCode, verificationUrl, expiresIn, interval }`. `publicKey` is the
   device's own `ssh-ed25519 AAAA…` line, a phone's too (null only for `lore`).
2. The browser opens `verificationUrl` (`<publicUrl>/device?code=ABCD-EFGH`). `GET /api/device/requests/{userCode}` →
   `{ userCode, kind, name, createdAt, address }` (`address`: the IP address the request came from, to show whoever is asked); `POST /api/device/requests/{userCode}` `{ allow: boolean }`, signed in.
   The desktop and the phone refuse a server whose `publicUrl` is not the address typed: it could be passing on another server's page and code.
3. `POST /api/device/poll` `{ deviceCode }` → `{ status: 'pending' }`, `{ status: 'denied' }`, `{ status: 'expired' }` or
   `{ status: 'ok', token, me, deviceId }` (once).

`lore login` uses the same page (`kind: 'lore'`) through the OIDC endpoints.

**Signing in with GitHub** proves who someone is to Mango Cloud; everything after it (sessions, devices, Lore, the Planner) is the same.
The owner registers a GitHub OAuth app of their own with the callback `<publicUrl>/api/auth/github/callback`.

| | Who | |
|---|---|---|
| `GET /api/auth/github?next=/path` | anyone | starts it: 303 to GitHub (`state`, PKCE S256). `next` is a path on this server, nothing else |
| `GET /api/auth/github/invite` `POST` | anyone | the same for an invite: the `POST` takes `{ token, handle, name }`, answers `{ url }` to go to |
| `POST /api/auth/github/link` `DELETE …` | signed in | link this account to GitHub → `{ url }`; unlink (refused when it is the only way in) |
| `GET /api/auth/github/callback` | anyone | ends at `next`, or at `/login?error=<code>`: `denied`, `not-invited`, `not-member`, `org-blocked`, `taken`, `handle_taken`, `name_taken`, `invite_gone`, `failed`. Linking ends at `/settings`, its errors at `/settings?error=<code>` |
| `GET /api/auth/github/join` `POST` | anyone, right after the callback | an organisation's member on their first sign-in, who the callback sent to `/join`: `{ login, name, handle, next }` (`handle`: one that is free); post `{ handle, name }` → `{ me }`. `410` when it took over 10 minutes |
| `GET /api/github` `PUT /api/github` `DELETE …` | admin | `{ clientId, orgs: string[], hasSecret, callbackUrl }`; put `{ clientId, clientSecret?, orgs }`. The secret is never answered |

- An account is linked by GitHub's numeric user id, never by login name or email: both can pass to someone else.
- Who gets in: a person already linked; someone with an invite; and, only when organisations are named, their active members, who
  become a `member` on first sign-in and pick their handle once (the GitHub login offered first). Never an admin that way.
- Someone let in by an organisation is checked again at most a day later, at each refresh or use. GitHub saying they left ends all they have; GitHub being
  unreachable does not. An admin who then wants to keep them turns them into an invited person (`PATCH /api/people/{id}` `{ keep: true }`).
- `Person` in `GET /api/people` and `GET /api/state` also has `github: { login } | null`; people have `via: 'setup' | 'invite' | 'github-org'`, and `password: boolean`.
- The OAuth app's client secret, and the GitHub tokens of people an organisation let in, are in the database in the data folder (0600), and so in its backups. They are
  never answered or logged. Everyone else's GitHub token is dropped as soon as it has said who they are.
- The first owner still sets up with the code and a password: the way back in when GitHub or its app is gone. They link GitHub afterwards.

### Environments (`envs`)

An environment is **private to whoever added it**, its owner: nobody else sees that it is there, whatever their role on the server. The owner lets people in
one by one, members too, and takes it back. A shell on a machine has no smaller parts, so whoever is in can do on the machine what the owner can. The
owner's alone is the entry (change, remove), setting a machine up, its Lore server, its share links, and who else is in. Bringing a *new* environment takes
an admin; someone who is a member later keeps the ones they own.

Every route is for anyone signed in and checked against the environment it names. One the asking person is not in answers `404 not_found`, like one that isn't
there; a guest doing what is the owner's gets `403 not_yours`; a member bringing one, `403 forbidden`.

| | |
|---|---|
| `POST /api/call/{command}` | the command's arguments → its answer, as `call()` in the app. `env_hosts` lists what the asking person is in, each with `access` as in `SyncedEnv` |
| `GET /api/events` | WebSocket; `{ event, payload }`, the crate's `emit`s (`pty://data`, `pty://exit`, …). Closed with `4401` (signed out), `1001` (the server stops) or `1013` (this browser reads too slowly). A terminal belongs to the session that opened it |
| `GET /api/sync/envs?since=0` | `{ rev, envs: SyncedEnv[] }`: what changed after `since`, deleted entries as `data: null`. A `since` above `rev` (the database is an older copy) answers the whole list. `updatedBy` is a handle. An owner hears of a change in who is in as well: the entry comes again with its own `rev` as it was, and the answer's `rev` moves on. Someone taken out gets the entry as a deleted one, `updatedBy` empty |
| `PUT /api/sync/envs/{id}` | `{ base, data: SyncedEnvData \| null }` → `SyncedEnv`; `409` with `{ error, current }` when `base` is not the newest rev. `null` deletes |
| `POST /api/sync/envs/{id}/access` | from a device: the server puts the device's public key on that machine → `{ user, hostKeys: string[] }`, the account it is in and the machine's own SSH host keys as the server knows them (`ssh-ed25519 AAAA…`), which the device pins. A browser's session has no key: `403 device_only` |
| `GET /api/envs/{id}/people` | its owner: `{ people: [{ id, handle, name, since }], others: [{ id, handle, name }] }`, who is in and who else has an account here |
| `PUT /api/envs/{id}/people/{person}` `DELETE …` | its owner: let them in, take it back → the same answer; delete adds `unreachable: string[]`, the machines that still hold a key of theirs. From a device too. `404 no_person`; an environment joined by a link is not the owner's to pass on: `403 joined` |

```ts
interface SyncedEnv {
  id: string; rev: number; updatedAt: number; updatedBy: string; data: SyncedEnvData | null
  /** `owner`: null when it is the asking person's own; then `people` names whom they let in. Null for a deleted entry, missing on 0.63, where every admin had every environment. */
  access?: { owner: { handle: string; name: string } | null; people: string[] } | null
}
interface SyncedEnvData {
  kind: 'incus' | 'machine'
  name: string; ssh: string; port: number | null; publicAddress: string | null
  incusRemote: string | null; tailscaleTags: string[] | null
  /** A machine's name as an environment. */
  instance: string | null
}
```

**Private keys never travel.** The server has one SSH key, each device has its own. Adding an environment to the server: the desktop
puts the *server's* public key on the machine over its own access, then `PUT`s the entry. Taking one from the server: the
desktop asks for `access`, the server puts the *device's* public key there, and the entry is saved with the device's key file.
**A key stays on a machine only while its device belongs to someone who is in that environment**: signing a device out, taking someone's access back, deleting them or
removing the entry takes it off and says which machines it could not reach, and the server tries those again by itself (shortly after it starts, then every 15
minutes) until they answer; a machine whose entry was removed is given up on after 30 days. Environments joined from a share link are
someone else's and are never synced. The entry's `id` is the environment's id on every computer that did not have it already.
A machine added in the dashboard is in the list at once; one added on a desktop is offered there and shared with a click, never by itself. A delete here
never deletes an instance, only the entry. The desktop pins an entry it took to `hostKeys` alone (`EnvHost.known_hosts`, `ssh::pin_name`), so a machine that
answers with another key is refused. A computer's own entries are not the server's to steer: it never changes where one leads and never takes one off the
list (removed there, it is only no longer in step); what was taken from the server follows it in both. The server's key follows an entry to a new address only
when it was shared from that computer. The same machine under two ids is recognised by address, port, kind and instance, and mapped rather than listed twice.

### Looking into the repositories (`lore/browse`)

Reading only, for anyone signed in: whoever has an account here may read every repository with `lore` too. The server asks its own Lore server over
gRPC on loopback, as the asking person, with an access token it signs for that moment (a minute, none of Lore's further rights); no clone is kept.
`{repo}` is a repository's id and `{rev}` a revision's signature, both in hex. Every route but the first two and `revisions/…` takes `rev`, or `branch` (a branch's id) for the newest
one there, or neither for the default branch's newest. `path` is relative to the repository, with `/`, empty for its top.

| | |
|---|---|
| `GET /api/lore/repos` | `{ repos: LoreRepo[], recent: LoreRecent[] }`: by newest change; `recent` the newest changes in all of them, at most 20 |
| `GET /api/lore/repos/{repo}` | `LoreRepo & { branches: LoreBranch[] }`, the default branch first, then by newest change |
| `GET /api/lore/repos/{repo}/tree?path=` | `{ rev, path, entries: LoreEntry[], more: boolean }`: one folder, folders first; `more`: it has over 2000 entries and the rest is left out |
| `GET /api/lore/repos/{repo}/file?path=` | `LoreFile` |
| `GET /api/lore/repos/{repo}/raw?path=&download=1` | the file's bytes. Without `download` only PNG, JPEG, GIF, WebP and AVIF (by their bytes) are answered, to be shown |
| `GET /api/lore/repos/{repo}/history?path=&before=` | `{ revisions: LoreRevision[], next: string \| null }`: newest first, a page at a time; `before` is the last answer's `next`. With a `path` only what changed that file or folder |
| `GET /api/lore/repos/{repo}/people` | `{ people: LoreContributor[], counted: number, all: boolean }`: who made the newest revisions, at most 500 of them; `all`: that was every one |
| `GET /api/lore/repos/{repo}/revisions/{rev}` | `LoreRevision & { parents: string[], changes: LoreChange[], more: boolean }`, against its first parent, at most 2000 changes |
| `GET /api/lore/repos/{repo}/revisions/{rev}/diff?path=` | `LoreDiff`, one file of it |

Errors: `503 lore_off` (it is not running), `503 lore_certificate` (the owner's own certificate in `local.toml` is not valid for this server's name), `404 no_repo`,
`no_branch`, `no_revision`, `no_file`, `410 erased` (`raw` only: the content was obliterated), `415 not_a_picture` (`raw` without `download`), `422 unsupported` (packed
with Oodle), `504 lore_slow` (20 seconds). A repository nobody pushed to yet has `latest: null`, no history and an empty top with `rev: ""`; any path in it is `no_file`.

```ts
/** Who did something. `name`: null when nobody here has (or had) that handle; `handle` is then what Lore wrote. */
interface LorePerson { handle: string; name: string | null }
interface LoreRevision { rev: string; number: number; branch: string | null; message: string; at: number; by: LorePerson; merge: boolean }
/** `defaultBranch`: its name. `latest`: the newest on any branch. */
interface LoreRepo { id: string; name: string; description: string; createdAt: number; createdBy: LorePerson; defaultBranch: string; latest: LoreRevision | null }
interface LoreRecent { repo: { id: string; name: string }; branch: { id: string; name: string }; revision: LoreRevision }
interface LoreBranch { id: string; name: string; isDefault: boolean; createdAt: number; createdBy: LorePerson; latest: LoreRevision | null }
/** `last`: the revision that changed it last. A folder's size is all that is in it. */
interface LoreEntry { name: string; kind: 'dir' | 'file' | 'link'; size: number; executable: boolean; last: LoreRevision | null }
/** `text` only for kind `text` (UTF-8, up to 1 MiB); `large`: text or a picture over the limit (pictures 20 MiB). */
interface LoreFile { rev: string; path: string; size: number; kind: 'text' | 'image' | 'binary' | 'large'; text: string | null; last: LoreRevision | null }
interface LoreContributor { person: LorePerson; revisions: number; lastAt: number }
interface LoreChange { path: string; from: string | null; action: 'add' | 'modify' | 'delete' | 'move' | 'copy'; kind: 'dir' | 'file' | 'link' }
/** `text`: a unified diff's hunks as git prints them (`@@ …`), null when `binary` or `large`. */
interface LoreDiff { path: string; from: string | null; added: number; removed: number; binary: boolean; large: boolean; text: string | null }
```

`LoreRevision.branch` is a branch's id: unique in its repository only, every default branch may have the same. A message over 8 KiB is cut. A history, and who is counted in
`people`, follows first parents: a merge is one revision, what it brought in is not listed. With a `path` it ends where a file was moved from
elsewhere (that revision's change has `from`); a path that is not there in `rev` is `no_file`. Of a commit Lore tells a move as a deletion and an addition; they are put
together by the file's identity, which stays, so a moved folder is its files' moves and folders deleted and added. A `link` is another repository linked in: `tree` and
`file` look into it, `raw` too, and its content is not diffed. An obliterated file is `binary`. File contents come in Lore's fragments (a list of them, LZ4 or Zstandard) and are put together here. The messages are a
hand-written part of Lore's published `.proto` files: changing `LORE_V` means running the ignored `real_lore` tests, which read a real server.

### Server, Lore, Planner

| | Who | |
|---|---|---|
| `GET /api/server` | signed in | `{ version, publicUrl, sshPublicKey, lore: { state, url }, planner: { url }, update: { latest, url } \| null }` |
| `GET /api/update` | admin | `{ version, update, possible, checks, checkedAt, auto, run: { state: 'running' \| 'done' \| 'failed', from, to, reason, at } \| null }`. `possible`: the installer's update service is there; `checks`: it looks for releases at all; `checkedAt`: when GitHub last answered, `null` before; `reason`: `download`, `start`, `not_started`, `other` or empty |
| `POST /api/update/check` | admin, in the dashboard | ask GitHub now, answered as the `GET`; an answer less than a minute old is used again. `409 no_checks` with `--no-update-check`, `502 no_answer` when GitHub gave none (what was known stays) |
| `POST /api/update` `PUT …` | owner, in the dashboard | install the newer release now (`409` `no_update`, `no_updater`, `updating`); `{ auto }`: by itself at night. Both answer as the `GET` |
| `GET /api/backups` `POST /api/backups` | admin | the database's copies, 7 each of the daily ones, those asked for and those made before an update; post makes one, both answer the list: `{ name, size, createdAt }[]` |
| `GET /api/lore` | signed in | `LoreStatus` |
| `POST /api/lore/{install,update,start,stop,restart}` | admin | → `LoreStatus`; long work goes on, `GET` follows it |
| `POST /api/lore/remove` | admin | `{ deleteData: boolean }` |
| `PUT /api/lore/settings` | admin | `{ port }` |
| `GET /api/lore/log` | admin | `{ lines: string[] }` |
| `POST /api/planner/token` | signed in | `{ url, token }`: a Planner token for this person and device, revoked with it. A browser's session gets `403 device_only` |

```ts
interface LoreStatus {
  state: 'absent' | 'installing' | 'stopped' | 'starting' | 'running' | 'failed'
  version: string | null; latest: string; port: number
  /** lores://host:port, what people clone from. */
  url: string | null
  problem: string | null; startedAt: number | null; storeBytes: number | null
  progress: { step: string; done: number; total: number } | null
}
```

The OIDC issuer is `<publicUrl>/oidc`. Access tokens are ES256 JWTs for one hour: `sub` the person's id, `identity` the handle, `name`,
`aud: ["https://<host>"]` (the CLI sends a token only to a host its `aud` names). Every `lore login` gets a refresh token of its own, rotated on use;
a second login never ends the first. A login unused for 90 days ends. Revoking a device stops its renewals at once, but an access token it already holds is good until it
runs out: up to an hour. Admins' tokens also carry `lore: ["admin", "push-protected", "obliterate"]`, Lore's own rights beyond reading and writing.
`mango-cloud rotate-key` signs with a new key; the old one stays published for a day.

Lore's server answers a push before it is on the disk and writes 1 to 2 seconds later (its default is 10). Stopped or restarted it writes everything first; killed
outright or without power in that moment, it forgets the push, and the computer that pushed may not be able to push on by itself.
Lore's settings are `lore/config/mango.toml` in the data folder, written before every start; `local.toml` beside it is the owner's and never touched. Lore's
server starts only when this server can reach itself at its public address. Behind a proxy it needs a certificate named in `local.toml`.

### Assets (`assets`)

The Asset Browser's collections: files a team shares (models, textures, sounds), in folders, each collection with people of its own. The desktop's plugin and
the dashboard's **Assets** page speak the same routes. Someone is asking with the dashboard's cookie, a device's token, or an **asset token** (`mga_…`), which a plugin gets
instead of the device's own and which is good for these routes only, while its device and person are.

What someone may do in a collection is `view` (look, preview, download), `edit` (also add, replace, rename, move, delete, bring back) or `manage` (also its name, who is
in, deleting it). They have the most of: what they were given by name, what the collection gives `everyone` here, and `manage` for this server's owner and admins, who see every collection.
Anyone signed in may make a collection and manages it. A collection the asking person has nothing in answers `404 no_collection`, like one that isn't there; doing more than
one may, `403 not_allowed`. An entry's address alone (`entries/…`, `files/…`) answers `404 no_entry` instead of `no_collection`. What is deleted is there only for those who may edit.

| | Needs | |
|---|---|---|
| `POST /api/assets/token` | a device | `{ url, token }`: `url` is `<publicUrl>/api/assets`; in place of the device's last one, revoked with the device. A browser gets `403 device_only` |
| `GET /api/assets/hello` | signed in | `{ protocol: 1, server, me: { id, handle, name, role }, limits: { file, small, chunk, batch: { files, bytes } } }`, bytes: the largest file (4 GiB), the most sent in one request (8 MiB), a piece of an upload (8 MiB), and how many files and bytes `batch` takes in one request (256, 7.5 MiB). Servers up to 0.67.0 have no `batch` |
| `GET /api/assets/collections` | signed in | `{ collections: AssetCollection[] }`, by name |
| `POST /api/assets/collections` | signed in | `{ name, description?, everyone? }` → `AssetCollection`. A name has 1 to 100 characters, a description up to 1000 |
| `PATCH /api/assets/collections/{c}` `DELETE …` | manage | `{ name?, description?, everyone? }` → `AssetCollection`; delete → `{}`, for good |
| `GET …/{c}/people` | view | `{ people: { id, handle, name, access, since }[], others: { id, handle, name }[] }`: who was let in by name; `others`, who else has an account here, only for those who manage |
| `PUT …/{c}/people/{person}` `DELETE …` | manage | `{ access }` → the same answer. Anyone may take themselves out: the answer is what they may still see, `{ people: [], others: [] }` when that is nothing. Someone who is gone: `404 no_person` |
| `GET …/{c}/entries` | view | `{ seq, entries: AssetEntry[], people: Record<id, name> }`: everything in it that is not deleted, in one answer (gzip when taken) |
| `GET …/{c}/changes?since=N` | view | the same for what changed after `seq` N, deleted entries with `deletedAt`; `resync: true` (and no entries) when N is older than it still knows, or above its `seq` |
| `POST …/{c}/folders` | edit | `{ parent, path }` → `{ seq, entries }`: makes what is missing of `Props/Crates` under `parent` (null: the top); the folders of that path, the last one last. With `paths` in place of `path` (at most 5000) → `{ seq, entries, paths }`: many at once, all of them or none; `entries` has each folder once, `paths` the ids of each path's folders |
| `POST …/{c}/move` | edit | `{ ids, parent }` → `{ seq, entries }`. Into itself or below: `400 invalid`; a name that is taken there: `409 exists` |
| `POST …/{c}/delete` `POST …/{c}/restore` | edit | `{ ids }` → `{ seq, entries }`, with everything that went or came back, also what was in a folder. A folder takes what is in it along, and brings it back. What comes back whose folder is gone goes to the top; whose name is taken, gets a number |
| `GET …/{c}/deleted` | edit | `{ entries, people }`: what was deleted by someone in the last 30 days, newest first; not what went along with a folder |
| `PATCH /api/assets/entries/{e}` | edit | `{ name }` → `AssetEntry` |
| `PUT …/collections/{c}/files?parent=&name=&exists=` | edit | the bytes as the body, at most `small` → `AssetEntry`. No `parent`: the top; no `exists`: `refuse`. Replacing a file by the content it has changes nothing |
| `PUT …/collections/{c}/batch` | edit | many small files in one request (below) → `{ files }`, in the same order: `{ entry, beside? }` or `{ error, entry? }`. Each is added or refused by itself; `beside` is answered the same way |
| `POST …/collections/{c}/uploads` | edit | `{ parent, name, size, exists }` → `{ id, received: 0 }`, for anything larger |
| `PUT /api/assets/uploads/{u}?at=N` `GET …` `DELETE …` | who began it | the piece from byte N on, at most `chunk` → `{ received }`; `409 out_of_order` with `received` when N is not what is there. A connection that broke goes on from `GET` (`{ id, received }`); a piece counts once all of it arrived. `404 no_upload` when it is over |
| `POST /api/assets/uploads/{u}/finish` | who began it, edit | → `AssetEntry`, the same one when asked again within a day. `409 out_of_order` with `received` while something is missing. After `409 exists` or `404 no_folder` nothing has to be sent again: it can be finished once the name is free or the folder is back |
| `GET /api/assets/files/{e}/{version}` | view | the bytes, with `Range` (one part; `416` when it is not there) and `HEAD`; always `application/octet-stream`, `Content-Disposition: attachment` with the file's name, `ETag`, `Cache-Control: private, max-age=31536000, immutable`. `404 no_content` when the disk lost it |
| `GET /api/assets/entries/{e}/versions` | view | `{ versions: { id, at, by, size, hash, current }[], people }`, newest first, at most 20 kept |
| `POST /api/assets/entries/{e}/versions/{v}/restore` | edit | → `AssetEntry`: that content again, as a new version |
| `PUT /api/assets/entries/{e}/look` | edit | `{ version, info, thumb }`: what a client found out by opening it: `info` an object of at most 2 KiB, `thumb` a PNG, JPEG or WebP in base64, at most 256 KiB, or null when there is nothing to show → `AssetEntry`. `updatedAt` stays. Of a version that is not the current one it is only noted |
| `POST …/collections/{c}/thumbs` | view | `{ ids }`, at most 64 → the pictures in one binary answer (below) |
| `POST …/collections/{c}/guids` | view | `{ guids }`, at most 500 ids of a Unity project (32 lower-case hex digits) → `{ found: Record<guid, id[]> }`: the `.meta` files of the collection that have them, as entries. One without its file counts too, and a folder that was copied has two of each. Servers up to 0.67.0 answer `404 not_found` |
| `GET /api/assets/events` | signed in | an event stream like the Planner's: `hello`; `collections` `{}` (the list, or what this person may do, changed); `entries` `{ collection, seq }`; a comment every 25 s. It ends with the sign-in. Nothing is sent again: after each `hello` compare the `seq` of the list |

The body of a `batch` is the length of a JSON header (4 bytes, big-endian; `batch.bytes` leaves 512 KiB for it), the header, and then the bytes of all files, one after another in the header's order:
`{ again, files: { parent, name, size, exists, beside?: { ending, size, exists } }[] }`. `beside` is a file that belongs to another, like Unity's `.meta`: its bytes follow that file's, it gets the name the file got there plus `ending`,
and it is only added when the file was. `again: true` says that this was sent before and no answer came: a file that is there with the same name and content is answered as it is, and not added a second time. A body that does not fit its header is
`400 invalid`, and nothing of it is added. Most of the time a small file takes is the way there and back and the wait for the disk; in a batch, both are shared.

`exists` says what a file does when its name is taken: `replace` (a new version of it), `number` (`crate (2).png`) or `refuse` (`409 exists`, with `entry`). A folder is never replaced by a file. What an error brings along (`entry`, `received`) stands beside `error`, not in it.

Every write that changed something raises the collection's `seq` by one, and all it changed has that `seq`; one that changed nothing answers `entries: []` and the `seq` as it was. A collection's `files` and `bytes` count
what is not deleted, in its current version. Another site's page may ask with a token (CORS, without credentials), except for `/api/assets/token`.

```ts
interface AssetCollection {
  id: string; name: string; description: string
  /** What everyone with an account here may do in it. */
  everyone: 'view' | 'edit' | null
  /** What the asking person may do. */
  access: 'view' | 'edit' | 'manage'
  /** How many were let in by name. */
  people: number
  files: number; bytes: number; seq: number
  createdAt: number; createdBy: string; updatedAt: number
}
interface AssetEntry {
  id: string; kind: 'folder' | 'file'; parent: string | null; name: string; seq: number
  createdAt: number; updatedAt: number
  /** Who made the folder, or added this version of the file: a person's id. */
  by: string
  /** Only in `deleted` and `changes`. */
  deletedAt?: number; deletedBy?: string
  /** Files only. `look`: 'none' until a client said what it is, 'info' without a picture, 'thumb' with one. */
  version?: string; size?: number; hash?: string; versions?: number; look?: 'none' | 'info' | 'thumb'; info?: Record<string, unknown> | null
}
```

A name is 1 to 200 characters without `/ \ : * ? " < > |` and control characters, not `.` or `..`, and doesn't end with a dot or a space: it has to work as a file's name everywhere. In a folder a name is there once,
whatever its case. At most 5000 `ids` in a request, 100 000 entries in a collection, 32 folders deep.

**Thumbs** answer `application/octet-stream`: for each picture there is, 4 bytes (big endian) with the length of a JSON header, `{ id, version, type, size }`, then `size` bytes. One without a picture is left out.

Contents are in `assets/` in the data folder: `blobs/ab/<sha256>` (one copy of equal contents), `thumbs/`, `uploads/`; the database holds the rest, and its backups do not hold the contents. A file is written beside its place, synced and
renamed. What nothing points at any more (deleted over 30 days ago, a version beyond the 20 kept, an upload untouched for a day) is removed by the hour. An upload that would leave less than 1 GiB free answers `507 disk_full`. Nothing uploaded
is ever opened, unpacked or run on the server.

## The phone

The phone signs in like the desktop (`kind: 'phone'`): it opens `verificationUrl` in the browser, where the person signs in with GitHub or a
password and allows it, and polls meanwhile. Its token and SSH key stay in the Keychain (sealed by the Keystore on Android). It lists the
environments the person is in, with whose each is, and takes the ones they pick through `access`, pinning `hostKeys`; an Incus server becomes one of its servers, a machine an environment
reached as its `agent` user. It reads the list only: adding machines, who may use one and everything else stays on the dashboard, one tap away. Share links and servers added by hand stay as they are.

## Running it

`server/install.sh` (released as `mango-cloud-install.sh`) installs and updates it as a systemd service; [`server/README.md`](https://github.com/ReaperMaga/mango/blob/main/server/README.md)
is the page for people who run one. Without `--domain` it runs `mango-cloud domain --write FILE` for the name and its DNS record. A Cloudflare token
typed there stays in that process: never in a file, a log, an error or a command line. `/planner` is a page of the dashboard, everything below it the Planner's protocol.

**Updates.** The program never gets a right to replace itself. It writes `update-wanted` into its data folder; `mango-cloud-update.path` starts
`mango-cloud-update.service`, which runs the installed `install.sh --update` as root. That note's content is never read: which release, from where and
whether it is newer is the script's own to find out. It hands over to the *new* release's `install.sh` (in the archive beside the program), then waits until
the new version answers. If not, it puts back the program, the units and, with the hidden `mango-cloud go-back`, a database the old version reads.
It reports to `/var/lib/mango-cloud-update/status.json`, which only root writes. So `--version X --from FOLDER`, `--version`'s output, `/api/state`'s `version`,
`backup --before-update` and `go-back` are what releases use of each other: keep them working.

Everything is in one folder (`/var/lib/mango-cloud`), under a user of its own, without root: Lore's server is a child process, not a system
service. HTTPS is built in: a Let's Encrypt certificate over port 443 (TLS-ALPN, so port 80 is not needed), a certificate
given as files, or plain HTTP on loopback for trying it out and behind a proxy. Lore uses the same certificate. The server refuses to
listen on anything but loopback without HTTPS, unless a flag says a proxy in front does it.
