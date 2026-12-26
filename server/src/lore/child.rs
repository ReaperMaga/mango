//! One `loreserver` process: starting it, its output, ending it, and finding one an earlier Mango Server left behind.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rustix::process::{pidfd_open, pidfd_send_signal, Pid, PidfdFlags, Signal};
use tokio::sync::{oneshot, watch};

const KEEP_LINES: usize = 500;
const MAX_LINE: u64 = 4 * 1024;

/// The last lines of its output.
#[derive(Clone, Default)]
pub struct Log(Arc<Mutex<VecDeque<String>>>);

impl Log {
    pub fn lines(&self) -> Vec<String> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).iter().cloned().collect()
    }

    pub fn add(&self, line: impl Into<String>) {
        let mut lines = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if lines.len() >= KEEP_LINES {
            lines.pop_front();
        }
        lines.push_back(line.into());
    }

    /// The last line that says why, for people.
    pub fn last_error(&self) -> Option<String> {
        let lines = self.lines();
        let telling = |l: &&String| l.contains("ERROR") || l.starts_with("Error") || l.contains("panicked");
        lines.iter().rev().take(40).find(telling).or(lines.last()).map(|l| l.chars().take(400).collect())
    }

    fn follow(self, from: impl Read + Send + 'static) {
        std::thread::spawn(move || {
            let mut from = BufReader::new(from);
            loop {
                let mut line = Vec::new();
                // A line without an end is cut into pieces, never collected.
                match from.by_ref().take(MAX_LINE).read_until(b'\n', &mut line) {
                    Ok(0) | Err(_) => return,
                    Ok(_) => {
                        let text = String::from_utf8_lossy(&line);
                        self.add(text.trim_end().chars().filter(|c| !c.is_control() || *c == '\t').collect::<String>());
                    }
                }
            }
        });
    }
}

pub struct Child {
    pid: Pid,
    exit: watch::Receiver<Option<ExitStatus>>,
}

/// Start it. A thread of its own starts and waits for it: Linux ends a child (`PR_SET_PDEATHSIG`) when the *thread* that made
/// it ends, so that must be one that lives exactly as long. When Mango Server is killed, that is how its child goes too.
pub async fn spawn(mut command: Command, log: &Log) -> Result<Child, String> {
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0);
    let parent = rustix::process::getpid();
    // SAFETY: only system calls between fork and exec, nothing that allocates or locks.
    unsafe {
        command.pre_exec(move || {
            rustix::process::set_parent_process_death_signal(Some(Signal::TERM))?;
            if rustix::process::getppid() != Some(parent) {
                return Err(std::io::Error::from(rustix::io::Errno::SRCH));
            }
            // A busy store has many files open; the usual soft limit is 1024.
            let limit = rustix::process::getrlimit(rustix::process::Resource::Nofile);
            let raised = rustix::process::Rlimit { current: limit.maximum, maximum: limit.maximum };
            let _ = rustix::process::setrlimit(rustix::process::Resource::Nofile, raised);
            Ok(())
        });
    }
    let (started, start) = oneshot::channel();
    let (exited, exit) = watch::channel(None);
    std::thread::spawn(move || match command.spawn() {
        Ok(mut child) => {
            let _ = started.send(Ok((child.id(), child.stdout.take(), child.stderr.take())));
            let status = child.wait().unwrap_or_else(|_| ExitStatus::from_raw(-1));
            let _ = exited.send(Some(status));
        }
        Err(e) => {
            let _ = started.send(Err(format!("Could not start the Lore server: {e}")));
        }
    });
    let (pid, out, err) = start.await.map_err(|_| "Could not start the Lore server.")??;
    if let Some(out) = out {
        log.clone().follow(out);
    }
    if let Some(err) = err {
        log.clone().follow(err);
    }
    let pid = Pid::from_raw(pid as i32).ok_or("Could not start the Lore server.")?;
    Ok(Child { pid, exit })
}

impl Child {
    /// Ends when the process has.
    pub async fn exited(&mut self) -> ExitStatus {
        match self.exit.wait_for(Option::is_some).await {
            Ok(status) => status.unwrap_or_else(|| ExitStatus::from_raw(-1)),
            Err(_) => ExitStatus::from_raw(-1),
        }
    }

    fn signal(&self, signal: Signal) {
        // While `exit` is empty nobody has waited for it yet, so the number is still this process's.
        if self.exit.borrow().is_none() {
            let _ = rustix::process::kill_process(self.pid, signal);
        }
    }

    /// Ask it to end, and make it after `patience`.
    pub async fn stop(mut self, patience: Duration) -> ExitStatus {
        self.signal(Signal::TERM);
        if let Ok(status) = tokio::time::timeout(patience, self.exited()).await {
            return status;
        }
        self.signal(Signal::KILL);
        self.exited().await
    }
}

/// Processes that run a `loreserver` from our own `bin` folder. That is what makes one ours: the kernel's word on which file
/// it runs, not a number written down earlier, which may be another program's by now.
fn leftovers(bin: &Path) -> Vec<Pid> {
    let Ok(bin) = bin.canonicalize() else { return Vec::new() };
    let entries = std::fs::read_dir("/proc").into_iter().flatten().flatten();
    entries.filter_map(|e| Pid::from_raw(e.file_name().to_str()?.parse().ok()?)).filter(|pid| is_ours(*pid, &bin)).collect()
}

fn is_ours(pid: Pid, bin: &Path) -> bool {
    let Ok(exe) = std::fs::read_link(format!("/proc/{}/exe", pid.as_raw_nonzero())) else { return false };
    // An updated binary's old file shows as deleted.
    let exe = exe.to_str().map(|e| PathBuf::from(e.strip_suffix(" (deleted)").unwrap_or(e))).unwrap_or(exe);
    let named = exe.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("loreserver-"));
    named && exe.parent() == Some(bin)
}

/// End every `loreserver` an earlier Mango Server left on our store. An error when one won't go: two must never share a store.
pub async fn end_leftovers(bin: &Path, log: &Log) -> Result<(), String> {
    let bin = bin.canonicalize().unwrap_or_else(|_| bin.to_path_buf());
    for pid in leftovers(&bin) {
        // The handle stays this process's even if the number passes on; what it runs is looked at once more behind it.
        let Ok(handle) = pidfd_open(pid, PidfdFlags::empty()) else { continue };
        if !is_ours(pid, &bin) {
            continue;
        }
        log.add(format!("Mango Server: ending a Lore server left over from before (process {})", pid.as_raw_nonzero()));
        let _ = pidfd_send_signal(&handle, Signal::TERM);
        for i in 0..150 {
            if !is_ours(pid, &bin) {
                break;
            }
            if i == 120 {
                let _ = pidfd_send_signal(&handle, Signal::KILL);
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        if is_ours(pid, &bin) {
            return Err(format!("An earlier Lore server (process {}) is still running and does not end.", pid.as_raw_nonzero()));
        }
    }
    Ok(())
}
