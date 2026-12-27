//! Files only this program's user may read, replaced in one step so nobody ever reads half of one.

use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::Path;

/// Make a folder (and those above it) that only this user may open, or tighten one that is there.
pub fn private_dir(dir: &Path) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("Could not make {}: {e}", dir.display());
    std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(failed)?;
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(failed)
}

/// Write a file readable by this user alone (0600), replacing the old one whole.
pub fn write_private(file: &Path, bytes: &[u8]) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("Could not write {}: {e}", file.display());
    let name = file.file_name().and_then(|n| n.to_str()).ok_or_else(|| format!("{} is not a file name.", file.display()))?;
    let temporary = file.with_file_name(format!(".{name}.new"));
    let _ = std::fs::remove_file(&temporary);
    let mut out = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&temporary).map_err(failed)?;
    out.write_all(bytes).and_then(|()| out.sync_all()).map_err(failed)?;
    std::fs::rename(&temporary, file).map_err(failed)
}
