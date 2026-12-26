//! One public key on a server or a machine: how Mango Server and each computer of a person get in with a
//! key of their own (private keys never travel, docs/development/mango-server.md).
//!
//! The key goes into the `authorized_keys` of the account Mango signs in to there: an Incus host's SSH
//! user, a machine's agent user. A key is known by itself, not by its comment, and no other line is touched.

use std::time::Duration;

use crate::{blocking, hosts, ssh, token, Ctx, EnvHost};

/// `$1` the key's base64, `$2` the line to add.
const TRUST: &str = r##"set -u
umask 077
d="$HOME/.ssh" f="$HOME/.ssh/authorized_keys"
[ -d "$d" ] || mkdir "$d" || exit 1
[ -e "$f" ] || : > "$f" || exit 1
if awk -v b="$1" '$1 == "ssh-ed25519" && $2 == b { y = 1 } END { exit !y }' "$f"; then exit 0; fi
if [ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ]; then printf '\n' >> "$f" || exit 1; fi
printf '%s\n' "$2" >> "$f"
"##;

/// `$1` the key's base64. The lines holding it go, with options in front of them or not.
const UNTRUST: &str = r##"set -u
umask 077
f="$HOME/.ssh/authorized_keys"
[ -f "$f" ] || exit 0
pick='{ m = 0; if ($0 !~ /^[ \t]*#/) for (i = 1; i < NF; i++) if ($i == "ssh-ed25519" && $(i + 1) == b) m = 1 }'
awk -v b="$1" "$pick"' m { y = 1 } END { exit !y }' "$f" || exit 0
t=$(mktemp "$f.mango.XXXXXX") || exit 1
if ! awk -v b="$1" "$pick"' !m' "$f" > "$t"; then rm -f "$t"; exit 1; fi
cat "$t" > "$f" || { rm -f "$t"; exit 1; }
rm -f "$t"
"##;

/// The base64 of an `ssh-ed25519 AAAA… [comment]` line; anything else is refused.
fn blob(public_key: &str) -> Result<&str, String> {
    let mut parts = public_key.trim().split(' ');
    let ok = !public_key.trim().chars().any(char::is_control) && parts.next() == Some("ssh-ed25519");
    parts.next().filter(|b| ok && token::valid_host_key(b)).ok_or_else(|| "That is not an Ed25519 public key.".to_string())
}

/// The key's comment in `authorized_keys`, so a person reading the file knows whose it is.
fn comment(label: &str) -> String {
    let mut s = String::new();
    for c in label.trim().chars().take(60) {
        if c.is_ascii_alphanumeric() || "._@-".contains(c) {
            s.push(c);
        } else if !s.ends_with('-') {
            s.push('-');
        }
    }
    let s = s.trim_matches('-');
    format!("mango:{}", if s.is_empty() { "device" } else { s })
}

fn remote(script: &str, args: &[&str]) -> Vec<String> {
    ["sh", "-c", script, "mango-key"].iter().chain(args).map(|s| s.to_string()).collect()
}

fn trust_remote(public_key: &str, label: &str) -> Result<Vec<String>, String> {
    let blob = blob(public_key)?;
    Ok(remote(TRUST, &[blob, &format!("ssh-ed25519 {blob} {}", comment(label))]))
}

fn untrust_remote(public_key: &str) -> Result<Vec<String>, String> {
    Ok(remote(UNTRUST, &[blob(public_key)?]))
}

/// A joined environment is someone else's: only they decide who gets in.
fn own(host: EnvHost) -> Result<EnvHost, String> {
    if host.direct.is_some() {
        return Err(format!("{} was shared with you, so Mango can't change who gets in.", host.name));
    }
    Ok(host)
}

async fn run(ctx: &Ctx, host_id: &str, remote: Vec<String>) -> Result<(), String> {
    let (ctx, id) = (ctx.clone(), host_id.to_string());
    blocking(move || {
        let host = own(hosts::get(&ctx, &id)?)?;
        ssh::run(&host, &remote, Duration::from_secs(30)).map(|_| ())
    })
    .await
}

/// Let `public_key` (one `ssh-ed25519 AAAA…` line; its comment is replaced by `label`) in to host `host_id`.
/// Already in is fine.
pub async fn trust(ctx: &Ctx, host_id: &str, public_key: &str, label: &str) -> Result<(), String> {
    run(ctx, host_id, trust_remote(public_key, label)?).await
}

/// Take `public_key` off host `host_id`. Not there is fine.
pub async fn untrust(ctx: &Ctx, host_id: &str, public_key: &str) -> Result<(), String> {
    run(ctx, host_id, untrust_remote(public_key)?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(seed: u8) -> String {
        token::public_line(&[seed; 32], "me@laptop").unwrap()
    }

    #[test]
    fn only_ed25519_public_keys() {
        assert!(blob(&key(1)).is_ok());
        assert!(blob(key(1).rsplit_once(' ').unwrap().0).is_ok(), "a comment is not needed");
        let b = blob(&key(1)).unwrap().to_string();
        for bad in [
            String::new(),
            "ssh-ed25519".into(),
            "ssh-ed25519 AAAA".into(),
            format!("ssh-rsa {b}"),
            format!("command=\"id\" ssh-ed25519 {b}"),
            format!("ssh-ed25519 {b}\nssh-ed25519 {b}"),
            format!("ssh-ed25519 {b};id"),
        ] {
            assert!(blob(&bad).is_err(), "{bad:?}");
        }
        assert_eq!(comment("Ada's  laptop\n(work)"), "mango:Ada-s-laptop-work");
        assert_eq!(comment(" \n"), "mango:device");
    }

    #[test]
    fn refuses_a_joined_environment() {
        let mut h: EnvHost = serde_json::from_str(r#"{"id":"h","name":"dev","ssh":"agent@h","port":null,"identityFile":null,"incusRemote":null,"tailscale":null}"#).unwrap();
        assert!(own(h.clone()).is_ok());
        h.direct = Some(crate::EnvDirect { instance: "dev".into(), host_key: String::new(), shared_from: "x".into(), share_id: "s".into(), expires_at: None });
        assert!(own(h).unwrap_err().contains("shared with you"));
    }

    /// The scripts for real, on a scratch home.
    #[cfg(unix)]
    #[test]
    fn scripts_touch_only_their_line() {
        use std::os::unix::fs::PermissionsExt;
        let Some(sh) = crate::bin::test_shell("sh") else { return };
        let home = std::env::temp_dir().join(format!("mango-keys-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&home).unwrap();
        let run = |argv: Vec<String>| {
            let out = std::process::Command::new(&sh).args(&argv[1..]).env("HOME", &home).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        };
        let f = home.join(".ssh/authorized_keys");
        // Nothing there yet: made, for this account alone.
        run(untrust_remote(&key(1)).unwrap());
        run(trust_remote(&key(1), "Laptop").unwrap());
        let one = format!("ssh-ed25519 {} mango:Laptop\n", blob(&key(1)).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), one);
        assert_eq!(std::fs::metadata(&f).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(std::fs::metadata(home.join(".ssh")).unwrap().permissions().mode() & 0o777, 0o700);
        run(trust_remote(&key(1), "Another name").unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), one, "a second time changes nothing");

        // A file of the user's own, without a newline at its end, with comments and a restricted key.
        let theirs = format!("# keys\nssh-rsa AAAAB3 me@old\n\nrestrict,command=\"x y\" {}\n{}", key(7), key(8));
        std::fs::write(&f, &theirs).unwrap();
        run(trust_remote(&key(2), "b").unwrap());
        let two = format!("ssh-ed25519 {} mango:b\n", blob(&key(2)).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), format!("{theirs}\n{two}"));
        run(untrust_remote(&key(3)).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), format!("{theirs}\n{two}"));
        run(untrust_remote(&key(2)).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), format!("{theirs}\n"));
        // A key goes whoever added its line, and leaves no temporary file.
        run(untrust_remote(&key(7)).unwrap());
        assert!(!std::fs::read_to_string(&f).unwrap().contains(blob(&key(7)).unwrap()));
        assert_eq!(std::fs::read_dir(home.join(".ssh")).unwrap().count(), 1);
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn scripts_parse() {
        for s in [TRUST, UNTRUST] {
            crate::bin::assert_parses("sh", s);
        }
    }
}
