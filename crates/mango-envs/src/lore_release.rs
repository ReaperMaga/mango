//! The pinned Lore release as values, for whoever downloads it without a shell (Mango Server runs `loreserver` itself). Read
//! from [`crate::recipes::LORE_COMMON`], so the version and sums are written down once.

use crate::recipes::LORE_COMMON;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoreRelease {
    pub version: &'static str,
    /// The tarball's address and SHA-256 (lower-case hex). The binary is in it under its own name.
    pub url: String,
    pub sha256: &'static str,
}

/// The version every part of Mango installs.
pub fn version() -> &'static str {
    LORE_COMMON.lines().find_map(|l| l.strip_prefix("LORE_V=")).unwrap_or_default()
}

/// `name` is `lore` or `loreserver`, `arch` as `std::env::consts::ARCH` has it. None: Epic has no Linux build for that computer.
pub fn release(name: &str, arch: &str) -> Option<LoreRelease> {
    let case = format!("{name}-{arch}) sum=");
    let line = LORE_COMMON.lines().find_map(|l| l.trim().strip_prefix(&case))?;
    let sha256 = line.split_whitespace().next().filter(|s| s.len() == 64)?;
    let version = version();
    let url = format!("https://github.com/EpicGames/lore/releases/download/v{version}/{name}-v{version}-{arch}-unknown-linux-gnu.tar.gz");
    Some(LoreRelease { version, url, sha256 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_build_has_its_pin() {
        assert!(!version().is_empty() && version().chars().all(|c| c.is_ascii_digit() || c == '.'));
        let mut sums = Vec::new();
        for name in ["lore", "loreserver"] {
            for arch in ["x86_64", "aarch64"] {
                let r = release(name, arch).unwrap();
                assert!(r.sha256.chars().all(|c| c.is_ascii_hexdigit()) && r.url.contains(r.version));
                sums.push(r.sha256);
            }
        }
        sums.sort_unstable();
        sums.dedup();
        assert_eq!(sums.len(), 4);
        assert_eq!(release("loreserver", "riscv64"), None);
    }
}
