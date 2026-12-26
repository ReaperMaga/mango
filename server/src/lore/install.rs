//! Getting the pinned `loreserver` from Epic's GitHub release, checked before anything of it is used.

use std::io::{Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use mango_envs::lore_release::{self, LoreRelease};

use super::Progress;
use crate::files::private_dir;
use crate::state::AppState;

/// Several times what the release has today.
const MAX_DOWNLOAD: u64 = 300 * 1024 * 1024;
const MAX_BINARY: u64 = 1024 * 1024 * 1024;
/// Without a single byte.
const STALLED: Duration = Duration::from_secs(60);

pub fn binary(lore: &Path, version: &str) -> PathBuf {
    lore.join("bin").join(format!("loreserver-{version}"))
}

/// Download, check and unpack it. Answers its version.
pub async fn install(state: &AppState, lore: &Path) -> Result<String, String> {
    let release = lore_release::release("loreserver", std::env::consts::ARCH)
        .ok_or_else(|| format!("Epic has no Lore server for this computer ({}), only for x86_64 and aarch64.", std::env::consts::ARCH))?;
    let to = binary(lore, release.version);
    if version_of(&to).await.as_deref() == Some(release.version) {
        return Ok(release.version.to_string());
    }
    private_dir(&lore.join("bin"))?;
    let tarball = lore.join("bin/download.tar.gz");
    let result = fetch(state, &release, &tarball).await;
    let result = match result {
        Ok(()) => {
            step(state, "Unpacking", 0, 0);
            let (from, to) = (tarball.clone(), to.clone());
            tokio::task::spawn_blocking(move || unpack(&from, &to)).await.map_err(|e| e.to_string()).and_then(|r| r)
        }
        Err(e) => Err(e),
    };
    let _ = std::fs::remove_file(&tarball);
    result?;
    match version_of(&to).await {
        Some(v) if v == release.version => Ok(v),
        _ => {
            let _ = std::fs::remove_file(&to);
            Err("The Lore server does not run on this computer. It needs a current 64-bit Linux with glibc.".into())
        }
    }
}

fn step(state: &AppState, step: &'static str, done: u64, total: u64) {
    state.lore.change(|s| s.progress = Some(Progress { step, done, total }));
}

async fn fetch(state: &AppState, release: &LoreRelease, to: &Path) -> Result<(), String> {
    let failed = |e: reqwest::Error| format!("Could not download the Lore server from GitHub: {}", e.without_url());
    let stalled = |_| "Could not download the Lore server: GitHub stopped answering.".to_string();
    step(state, "Downloading", 0, 0);
    let mut response = tokio::time::timeout(STALLED, state.http.get(&release.url).send())
        .await
        .map_err(stalled)?
        .and_then(reqwest::Response::error_for_status)
        .map_err(failed)?;
    let total = response.content_length().unwrap_or(0);
    let _ = std::fs::remove_file(to);
    let failed_write = |e: std::io::Error| format!("Could not write the download: {e}");
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(to).map_err(failed_write)?;
    let mut sum = ring::digest::Context::new(&ring::digest::SHA256);
    let mut done = 0;
    while let Some(part) = tokio::time::timeout(STALLED, response.chunk()).await.map_err(stalled)?.map_err(failed)? {
        done += part.len() as u64;
        if done > MAX_DOWNLOAD {
            return Err("The download is far larger than the Lore server is. Nothing was installed.".into());
        }
        sum.update(&part);
        file.write_all(&part).map_err(failed_write)?;
        step(state, "Downloading", done, total);
    }
    file.sync_all().map_err(failed_write)?;
    let got = sum.finish().as_ref().iter().fold(String::new(), |s, b| s + &format!("{b:02x}"));
    if got != release.sha256 {
        return Err("The download does not match the checksum Mango pins for it. Nothing was installed.".into());
    }
    Ok(())
}

/// Only the one file wanted is read, and written under a name of our own, whatever paths the archive holds.
fn unpack(tarball: &Path, to: &Path) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("Could not unpack the Lore server: {e}");
    let file = std::fs::File::open(tarball).map_err(failed)?;
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(file));
    for entry in archive.entries().map_err(failed)? {
        let entry = entry.map_err(failed)?;
        let wanted = entry.header().entry_type().is_file()
            && entry.path().is_ok_and(|p| p.strip_prefix(".").unwrap_or(&p) == Path::new("loreserver"));
        if !wanted {
            continue;
        }
        let new = to.with_extension("new");
        let _ = std::fs::remove_file(&new);
        let mut out = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o700).open(&new).map_err(failed)?;
        let size = entry.size();
        let copied = std::io::copy(&mut entry.take(MAX_BINARY), &mut out).map_err(failed)?;
        if copied != size {
            return Err("The Lore server in the download is cut short.".into());
        }
        out.sync_all().map_err(failed)?;
        drop(out);
        return std::fs::rename(&new, to).map_err(failed);
    }
    Err("There is no loreserver in the download.".into())
}

/// The version a binary says it is: `loreserver 0.14.0+2389` is 0.14.0.
async fn version_of(binary: &Path) -> Option<String> {
    if !binary.is_file() {
        return None;
    }
    let mut command = tokio::process::Command::new(binary);
    command.arg("--version").env_clear().stdin(std::process::Stdio::null()).kill_on_drop(true);
    let mut tries = 0;
    let out = loop {
        match tokio::time::timeout(Duration::from_secs(20), command.output()).await.ok()? {
            Ok(out) => break out,
            // A program started by another thread while the file was being written holds it open for a moment.
            Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy && tries < 50 => {
                tries += 1;
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(_) => return None,
        }
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let version = text.split_whitespace().nth(1)?.split('+').next()?.to_string();
    out.status.success().then_some(version)
}

/// Take every other release's binary away.
pub fn tidy(lore: &Path, keep: Option<&str>) {
    let keep = keep.map(|v| binary(lore, v));
    for entry in std::fs::read_dir(lore.join("bin")).into_iter().flatten().flatten() {
        if keep.as_deref() != Some(&entry.path()) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}
