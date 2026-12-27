//! The environments' side of Mango Cloud: sharing one with it, taking one from it, and passing changes on. What to do
//! is decided in the page (`app/utils/serverEnvs.ts`); here it is done.
//!
//! Private keys never travel. Sharing puts the server's public key on the machine, over this computer's own access.
//! Taking has the server put this computer's public key there; the entry then signs in with this computer's key
//! (`env-keys/mango-cloud`) and accepts only the host keys the server knows the machine by.

use std::path::{Path, PathBuf};
use std::time::Duration;

use mango_envs::{hosts, join, keys, ssh, token, valid_instance, valid_ssh_dest, Ctx, EnvHost, EnvMachine, EnvTailscale};
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::AppHandle;

use super::{blocking, connected, field, Fail, Http, KEY_FILE};

/// The label the server's key gets in a machine's `authorized_keys`.
const LABEL: &str = "mango-cloud";

/// `SyncedEnvData` of the contract, as the server has it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Data {
    kind: String,
    name: String,
    ssh: String,
    port: Option<u16>,
    public_address: Option<String>,
    incus_remote: Option<String>,
    tailscale_tags: Option<Vec<String>>,
    instance: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct Entry {
    id: String,
    data: Option<Data>,
}

/// The id names files here, so it is what `server/src/envs/sync.rs` lets one be and nothing else.
fn valid_id(id: &str) -> Result<(), String> {
    let ok = (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') && !id.starts_with('-') && id != KEY_FILE;
    ok.then_some(()).ok_or_else(|| "That is not an environment's id.".into())
}

/// `ssh-ed25519 AAAA…`, as the server knows a machine. Anything else is left out: a line of a `known_hosts` file is made of it.
fn valid_pin(line: &str) -> bool {
    let mut parts = line.split(' ');
    let kind = parts.next().unwrap_or_default();
    let known = ["ssh-ed25519", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "ssh-rsa"].contains(&kind);
    let blob = parts.next().unwrap_or_default();
    known && blob.len() >= 40 && blob.len() <= 4096 && blob.chars().all(|c| c.is_ascii_alphanumeric() || "+/=".contains(c)) && parts.next().is_none()
}

fn known_hosts_file(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.known_hosts"))
}

/// This computer's key, for every machine the server lets it in to. Answers the public line.
pub(super) fn write_key(ctx: &Ctx, seed: &[u8; 32]) -> Result<String, String> {
    let dir = join::keys_dir(ctx)?;
    join::private_dir(&dir)?;
    join::write_private(&dir.join(KEY_FILE), &token::openssh_private_key(seed, KEY_FILE)?)?;
    token::public_line(seed, "")
}

/// Everything taken from the server leaves the list, and this computer's key for it goes.
pub(super) fn forget_all(ctx: &Ctx) -> Result<(), String> {
    let dir = join::keys_dir(ctx)?;
    let gone = hosts::update(ctx, |list| {
        let (gone, keep): (Vec<EnvHost>, Vec<EnvHost>) = list.drain(..).partition(|h| h.known_hosts.is_some());
        *list = keep;
        Ok(gone)
    })?;
    for h in gone {
        let _ = std::fs::remove_file(known_hosts_file(&dir, &h.id));
    }
    let _ = std::fs::remove_file(dir.join(KEY_FILE));
    Ok(())
}

/// Entry `id` as this computer keeps it: signed in to with its own key, only the host keys the server named accepted.
fn taken(dir: &Path, id: &str, data: Data, user: &str, public_key: &str) -> Result<EnvHost, String> {
    let key_file = dir.join(KEY_FILE).to_string_lossy().into_owned();
    let machine = match data.kind.as_str() {
        "incus" => None,
        "machine" => {
            let instance = data.instance.ok_or("The server's entry for this machine has no name.")?;
            valid_instance(&instance)?;
            let blob = public_key.split(' ').take(2).collect::<Vec<_>>().join(" ");
            Some(EnvMachine {
                instance,
                key_file: key_file.clone(),
                // Its own comment: the computer that added the machine finds its line by `mango-machine:<id>`.
                public_key: format!("{blob} mango-machine:{id}-server"),
                password: false,
                lore: None,
            })
        }
        other => return Err(format!("This Mango does not know environments of the kind \"{other}\". Update Mango.")),
    };
    // A machine's `ssh` is a person's own account there, only for setting it up. Anything else is where the server let this computer in.
    let dest = if machine.is_some() { data.ssh } else { format!("{user}@{}", data.ssh.rsplit_once('@').map_or(data.ssh.as_str(), |(_, h)| h)) };
    valid_ssh_dest(&dest)?;
    let mut host = hosts::clean(EnvHost {
        id: id.into(),
        name: data.name,
        ssh: dest,
        port: data.port,
        identity_file: machine.is_none().then_some(key_file),
        incus_remote: data.incus_remote.filter(|_| machine.is_none()),
        tailscale: data.tailscale_tags.map(|tags| EnvTailscale { tags, auth_key_file: None }),
        public_address: data.public_address,
        known_hosts: Some(known_hosts_file(dir, id).to_string_lossy().into_owned()),
        direct: None,
        machine,
    })?;
    host.name.retain(|c| !c.is_control());
    Ok(host)
}

/// The entry already here for the same machine: it shows the same SSH host key, under whatever name or address.
/// `linked`: entries that are another one of the server's.
fn same_machine(list: &[EnvHost], new: &EnvHost, pins: &[String], linked: &[String], pinned: impl Fn(&EnvHost) -> Vec<String>) -> Option<EnvHost> {
    list.iter()
        .filter(|h| h.id != new.id && h.direct.is_none() && h.known_hosts.is_none() && !linked.contains(&h.id))
        .filter(|h| h.machine.is_some() == new.machine.is_some() && h.incus_remote == new.incus_remote)
        .filter(|h| h.machine.as_ref().map(|m| &m.instance) == new.machine.as_ref().map(|m| &m.instance))
        .find(|h| pinned(h).iter().any(|k| pins.contains(k)))
        .cloned()
}

#[derive(Debug, Serialize)]
pub struct Taken {
    host: EnvHost,
    /// It was in the list already, under an id and with an access of its own; nothing was added.
    known: bool,
}

/// Take environment `id` from the server: it lets this computer's key in, and the entry joins the list (or is brought up
/// to date, when it was taken before).
#[tauri::command]
pub async fn mango_cloud_take(app: AppHandle, id: String, linked: Vec<String>) -> Result<Taken, String> {
    valid_id(&id)?;
    let (http, saved) = Http::of(&app).await?;
    let list = http.ask(Method::GET, "/api/sync/envs?since=0", None).await?;
    let data = field::<Vec<Entry>>(&list, "envs")
        .and_then(|l| l.into_iter().find(|e| e.id == id))
        .and_then(|e| e.data)
        .ok_or("That environment is no longer on Mango Cloud.")?;
    let let_in = http.ask(Method::POST, &format!("/api/sync/envs/{id}/access"), None).await?;
    let user: String = field(&let_in, "user").ok_or_else(|| http.stranger())?;
    let pins: Vec<String> = field::<Vec<String>>(&let_in, "hostKeys").unwrap_or_default().into_iter().filter(|k| valid_pin(k)).collect();
    if pins.is_empty() {
        return Err("Mango Cloud does not know this machine's SSH host key, so Mango can't tell it from another one. Check it in the dashboard first.".into());
    }
    let ctx = crate::envs::ctx(&app);
    blocking(move || take_in(&ctx, &id, data, &user, &saved.public_key, &pins, &linked)).await
}

fn take_in(ctx: &Ctx, id: &str, data: Data, user: &str, public_key: &str, pins: &[String], linked: &[String]) -> Result<Taken, String> {
    let dir = join::keys_dir(ctx)?;
    let host = taken(&dir, id, data, user, public_key)?;
    let list = hosts::load(ctx)?;
    if let Some(h) = list.iter().find(|h| h.id == id && h.known_hosts.is_none()) {
        return Ok(Taken { host: h.clone(), known: true });
    }
    if let Some(h) = same_machine(&list, &host, pins, linked, |h| ssh::pinned(h).unwrap_or_default()) {
        return Ok(Taken { host: h, known: true });
    }
    let lines: String = pins.iter().map(|p| format!("{} {p}\n", ssh::pin_name(id))).collect();
    join::private_dir(&dir)?;
    join::write_private(&known_hosts_file(&dir, id), &lines)?;
    hosts::update(ctx, |list| {
        match list.iter_mut().find(|h| h.id == host.id) {
            Some(slot) => {
                let mut host = host.clone();
                // What this computer knows of it and the server does not.
                if let (Some(new), Some(old)) = (&mut host.machine, &slot.machine) {
                    new.lore = old.lore.clone();
                    new.password = old.password;
                }
                *slot = host;
            }
            None => list.push(host.clone()),
        }
        Ok(())
    })?;
    Ok(Taken { host, known: false })
}

/// Take entry `host_id` off this computer's list and nothing more: the machine, its shares and other computers' keys stay
/// as they are. `sign_off` takes this computer's own key off it first, when it answers.
#[tauri::command]
pub async fn mango_cloud_drop(app: AppHandle, host_id: String, sign_off: bool) -> Result<(), String> {
    let ctx = crate::envs::ctx(&app);
    if sign_off {
        let (at, id) = (ctx.clone(), host_id.clone());
        let key = blocking(move || {
            let taken = hosts::get(&at, &id)?.known_hosts.is_some();
            Ok(connected(&app).ok().filter(|_| taken).map(|s| s.public_key))
        })
        .await?;
        if let Some(key) = key {
            let _ = tokio::time::timeout(Duration::from_secs(15), keys::untrust(&ctx, &host_id, &key)).await;
        }
    }
    blocking(move || drop_entry(&ctx, &host_id)).await
}

fn drop_entry(ctx: &Ctx, host_id: &str) -> Result<(), String> {
    let dir = join::keys_dir(ctx)?;
    let gone = hosts::update(ctx, |list| {
        let at = list.iter().position(|h| h.id == host_id);
        // The user's own go only by their own hand (`env_host_remove`): the key of a machine goes with them.
        if at.is_some_and(|i| list[i].known_hosts.is_none()) {
            return Err("That environment is this computer's own, not one from Mango Cloud.".into());
        }
        Ok(at.map(|i| list.remove(i)))
    })?;
    if gone.is_some() {
        let _ = std::fs::remove_file(known_hosts_file(&dir, host_id));
    }
    Ok(())
}

/* ---------- telling the server ---------- */

#[derive(Debug, Serialize)]
pub struct PutAnswer {
    /// The entry as the server has it now: the one sent, or the newer one that was in the way.
    entry: Option<Value>,
    conflict: bool,
}

pub(super) async fn put(http: &Http, id: &str, base: i64, data: Option<&Data>) -> Result<PutAnswer, String> {
    match http.ask(Method::PUT, &format!("/api/sync/envs/{id}"), Some(json!({ "base": base, "data": data }))).await {
        Ok(entry) => Ok(PutAnswer { entry: Some(entry), conflict: false }),
        Err(Fail::Refused { status: StatusCode::CONFLICT, body, .. }) => {
            Ok(PutAnswer { entry: body.get("current").filter(|c| !c.is_null()).cloned(), conflict: true })
        }
        // Gone there already, and going was the point.
        Err(Fail::Refused { status: StatusCode::NOT_FOUND, .. }) if data.is_none() => Ok(PutAnswer { entry: None, conflict: false }),
        Err(e) => Err(e.into()),
    }
}

/// Send a change made on revision `base`. `data` null removes the entry for everyone; the machine itself is never touched.
/// `let_in`: a shared entry goes somewhere new, so the server's key goes there first (over host `let_in`'s access).
#[tauri::command]
pub async fn mango_cloud_put(app: AppHandle, id: String, base: i64, data: Option<Value>, let_in: Option<String>) -> Result<PutAnswer, String> {
    valid_id(&id)?;
    let data = data.map(Data::deserialize).transpose().map_err(|e| format!("That is not an environment: {e}."))?;
    let (http, _) = Http::of(&app).await?;
    let Some(host_id) = let_in else { return put(&http, &id, base, data.as_ref()).await };
    let server = http.ask(Method::GET, "/api/server", None).await?;
    let key: String = field(&server, "sshPublicKey").ok_or_else(|| http.stranger())?;
    let ctx = crate::envs::ctx(&app);
    keys::trust(&ctx, &host_id, &key, LABEL).await?;
    let done = put(&http, &id, base, data.as_ref()).await;
    if done.is_err() && base == 0 {
        // It is not shared after all: the server has no business there.
        let _ = keys::untrust(&ctx, &host_id, &key).await;
    }
    done
}

/* ---------- who else is let in ---------- */

/// Who is let in to the person's own environment `id`, and who else is on the server.
#[tauri::command]
pub async fn mango_cloud_people(app: AppHandle, id: String) -> Result<Value, String> {
    valid_id(&id)?;
    let (http, _) = Http::of(&app).await?;
    Ok(http.ask(Method::GET, &format!("/api/envs/{id}/people"), None).await?)
}

/// Let `person` in to it, or take them out again. Their computers' keys are the server's to take off the machine.
#[tauri::command]
pub async fn mango_cloud_let_in(app: AppHandle, id: String, person: String, allow: bool) -> Result<Value, String> {
    valid_id(&id)?;
    if !valid_person(&person) {
        return Err("That is not a person's id.".into());
    }
    let (http, _) = Http::of(&app).await?;
    let how = if allow { Method::PUT } else { Method::DELETE };
    Ok(http.ask(how, &format!("/api/envs/{id}/people/{person}"), None).await?)
}

/// `per_…`: it goes into a path.
fn valid_person(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/* ---------- where an entry really goes ---------- */

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Destination {
    host_id: String,
    /// `user@host` without this computer's `~/.ssh/config`; null when ssh can't say.
    ssh: Option<String>,
    port: u16,
    /// Through a jump host or a proxy command, which the server and other computers do not have.
    proxied: bool,
}

/// Where each of the user's own servers and machines is, as another computer would have to write it: an alias of
/// `~/.ssh/config` means nothing there. Looks at the configuration only; connects to nothing.
#[tauri::command]
pub async fn mango_cloud_destinations(app: AppHandle) -> Result<Vec<Destination>, String> {
    let ctx = crate::envs::ctx(&app);
    blocking(move || Ok(hosts::load(&ctx)?.into_iter().filter(|h| h.direct.is_none()).map(destination).collect())).await
}

fn destination(host: EnvHost) -> Destination {
    // A machine's saved destination is the user's own account there; everyday commands sign in as its agent user.
    let own = EnvHost { machine: None, ..host };
    match ssh::resolve(&own) {
        Ok(r) if !r.hostname.is_empty() => {
            Destination { ssh: Some(if r.user.is_empty() { r.hostname } else { format!("{}@{}", r.user, r.hostname) }), port: r.port, proxied: r.proxied, host_id: own.id }
        }
        _ => Destination { ssh: None, port: own.port.unwrap_or(22), proxied: false, host_id: own.id },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch(PathBuf);
    impl mango_envs::Shell for Scratch {
        fn data_dir(&self) -> Result<PathBuf, String> {
            Ok(self.0.clone())
        }
        fn emit(&self, _: &str, _: Value) {}
    }

    fn data(kind: &str) -> Data {
        serde_json::from_value(json!({
            "kind": kind, "name": "Forge", "ssh": "ada@forge.example.com", "port": 2222, "publicAddress": null,
            "incusRemote": null, "tailscaleTags": ["tag:dev"], "instance": if kind == "machine" { Some("forge") } else { None },
        }))
        .unwrap()
    }
    fn pin(seed: u8) -> String {
        token::public_line(&[seed; 32], "").unwrap()
    }

    #[test]
    fn what_a_server_may_name() {
        assert!(valid_id("0b1c-22").is_ok());
        for bad in ["", "../x", "a/b", "-x", "mango-cloud", "a.b"] {
            assert!(valid_id(bad).is_err(), "{bad}");
        }
        assert!(valid_person("per_0a1b2c3d4e5f"));
        for bad in ["", "../x", "a/b", "per_1?x"] {
            assert!(!valid_person(bad), "{bad}");
        }
        assert!(valid_pin(&pin(1)));
        for bad in ["", "ssh-ed25519", "ssh-dss AAAAB3NzaC1yc2EAAAADAQABAAABAQDAAAAAAAAAAAAAAAAA", &format!("{}\n* {}", pin(1), pin(2)), &format!("{} x", pin(1))] {
            assert!(!valid_pin(bad), "{bad:?}");
        }
    }

    /// Taking, taking again, dropping, and forgetting the server, in a scratch data folder.
    #[test]
    fn taking_and_leaving() {
        let root = std::env::temp_dir().join(format!("mango-cloud-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let ctx = Ctx::new(Scratch(root.clone()));
        let keys = join::keys_dir(&ctx).unwrap();
        let public = write_key(&ctx, &[7; 32]).unwrap();
        assert!(keys.join(KEY_FILE).is_file() && public.starts_with("ssh-ed25519 "));

        let t = take_in(&ctx, "e1", data("incus"), "ops", &public, &[pin(1)], &[]).unwrap();
        assert!(!t.known);
        assert_eq!((t.host.ssh.as_str(), t.host.port), ("ops@forge.example.com", Some(2222)), "the account the server let this computer in to");
        assert_eq!(std::fs::read_to_string(keys.join("e1.known_hosts")).unwrap(), format!("mango-e1 {}\n", pin(1)));
        assert_eq!(ssh::pinned(&hosts::get(&ctx, "e1").unwrap()).unwrap(), [pin(1)]);

        let m = take_in(&ctx, "m1", data("machine"), "agent", &public, &[pin(2)], &[]).unwrap().host;
        assert_eq!((m.ssh.as_str(), ssh::login(&m).as_str()), ("ada@forge.example.com", "agent@forge.example.com"));
        let machine = m.machine.unwrap();
        assert_eq!(machine.public_key, format!("{public} mango-machine:m1-server"));
        // Once more is the same entry, brought up to date.
        take_in(&ctx, "m1", Data { name: "New".into(), ..data("machine") }, "agent", &public, &[pin(3)], &[]).unwrap();
        assert_eq!(hosts::load(&ctx).unwrap().len(), 2);
        assert_eq!(hosts::get(&ctx, "m1").unwrap().name, "New");

        // The user's own entry, and the key only it has, are not the server's to take.
        std::fs::write(keys.join("own"), "key").unwrap();
        let own = EnvHost { id: "own".into(), known_hosts: None, ..hosts::get(&ctx, "m1").unwrap() };
        hosts::update(&ctx, |l| { l.push(own); Ok(()) }).unwrap();
        assert!(drop_entry(&ctx, "own").unwrap_err().contains("own"));
        assert!(hosts::get(&ctx, "own").is_ok() && keys.join("own").is_file());
        hosts::update(&ctx, |l| { l.retain(|h| h.id != "own"); Ok(()) }).unwrap();

        drop_entry(&ctx, "e1").unwrap();
        assert!(!keys.join("e1.known_hosts").exists() && keys.join(KEY_FILE).is_file(), "the other entry still signs in with the key");
        forget_all(&ctx).unwrap();
        assert!(hosts::load(&ctx).unwrap().is_empty());
        assert!(!keys.join("m1.known_hosts").exists() && !keys.join(KEY_FILE).exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_same_machine_by_its_host_key() {
        let dir = std::env::temp_dir().join(format!("mango-cloud-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(KEY_FILE), "").unwrap();
        let new = |kind| taken(&dir, "e1", data(kind), "ops", &pin(7)).unwrap();
        // The user's own entries, by addresses that say nothing about being the same.
        let own = |id: &str, kind| EnvHost { id: id.into(), ssh: "ada@10.0.0.4".into(), known_hosts: None, ..new(kind) };
        let list = [own("box", "machine"), own("forge", "incus"), new("incus")];
        let shows = |k: u8| move |_: &EnvHost| vec![pin(k)];
        let id = |h: Option<EnvHost>| h.map(|h| h.id);
        assert_eq!(id(same_machine(&list, &new("incus"), &[pin(1), pin(2)], &[], shows(1))).as_deref(), Some("forge"));
        assert_eq!(id(same_machine(&list, &new("machine"), &[pin(1)], &[], shows(1))).as_deref(), Some("box"), "a machine is not an Incus server");
        assert_eq!(id(same_machine(&list, &new("incus"), &[pin(1)], &[], shows(3))), None);
        assert_eq!(id(same_machine(&list, &new("incus"), &[pin(1)], &["forge".into()], shows(1))), None, "in step with another entry");
        let other = EnvHost { incus_remote: Some("lab".into()), ..new("incus") };
        assert_eq!(id(same_machine(&list, &other, &[pin(1)], &[], shows(1))), None, "another Incus behind the same server");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn newer_kinds_are_refused() {
        assert!(taken(Path::new("/k"), "e", data("cluster"), "ops", &pin(1)).unwrap_err().contains("Update Mango"));
        assert!(taken(Path::new("/k"), "e", Data { ssh: "-oProxyCommand=x".into(), ..data("machine") }, "agent", &pin(1)).is_err());
    }
}
