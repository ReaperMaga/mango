//! Retry a partial local worktree removal, even when Git already removed its registration.
//! Receipts live only for this process and are captured from Git's verified worktree list.
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

pub(super) const PREFIX: &str = "WORKTREE_CLEANUP: ";

pub(super) struct Receipt {
    path: PathBuf,
    identity: (u64, u64),
    git_file: Vec<u8>,
}

fn identity(path: &Path) -> Result<(u64, u64), String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("The worktree folder has been replaced by a file or link".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::{
            fs::{MetadataExt, OpenOptionsExt},
            io::AsRawHandle,
        };
        use windows::Win32::{
            Foundation::HANDLE,
            Storage::FileSystem::{
                GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
                FILE_FLAG_OPEN_REPARSE_POINT,
            },
        };
        if meta.file_attributes() & 0x400 != 0 {
            return Err("The worktree folder is a junction or reparse point".into());
        }
        let file = fs::OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path)
            .map_err(|e| e.to_string())?;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
            .map_err(|e| e.to_string())?;
        Ok((
            info.dwVolumeSerialNumber as u64,
            ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64,
        ))
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Ok((meta.dev(), meta.ino()))
    }
}

impl Receipt {
    pub(super) fn capture(main: &Path, path: &Path) -> Option<Self> {
        let id = identity(path).ok()?;
        let path = fs::canonicalize(path).ok()?;
        let main = fs::canonicalize(main).ok()?;
        // Never remove the repository itself, its ancestors, or its administration directory.
        if main.starts_with(&path) || path.starts_with(main.join(".git")) {
            return None;
        }
        let git_file = fs::read(path.join(".git")).ok()?;
        Some(Self {
            path,
            identity: id,
            git_file,
        })
    }

    fn remove(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e.to_string()),
            Ok(_) => {}
        }
        if fs::canonicalize(&self.path).map_err(|e| e.to_string())? != self.path
            || identity(&self.path)? != self.identity
        {
            return Err("The worktree folder has changed since removal failed; inspect it before deleting it".into());
        }
        match fs::read(self.path.join(".git")) {
            Ok(contents) if contents == self.git_file => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            _ => {
                return Err(
                    "The folder now belongs to a different repository; cleanup was refused".into(),
                )
            }
        }
        // Rust removes links themselves rather than traversing them. Never shell out to rm/rmdir.
        fs::remove_dir_all(&self.path).map_err(|e| format!(
            "{PREFIX}Could not delete the remaining files: {e}. Close terminals, editors and running programs using this folder, then retry"
        ))
    }
}

type Key = (String, String);
fn pending() -> &'static Mutex<HashMap<Key, Receipt>> {
    static PENDING: OnceLock<Mutex<HashMap<Key, Receipt>>> = OnceLock::new();
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(super) fn remember(root: &str, folder: &str, receipt: Receipt) {
    pending()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert((root.into(), folder.into()), receipt);
}

pub(super) fn retry(root: &str, folder: &str, force: bool) -> Option<Result<(), String>> {
    let key = (root.into(), folder.into());
    let mut pending = pending().lock().unwrap_or_else(|e| e.into_inner());
    let receipt = pending.get(&key)?;
    if !force {
        return Some(Err(format!("{PREFIX}Git left files in the worktree folder. Force delete permanently removes the remaining files")));
    }
    let result = receipt.remove();
    if result.is_ok() {
        pending.remove(&key);
    }
    Some(result)
}
