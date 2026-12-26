//! Text from command lines, made fit to show.

/// `s` without ANSI colour sequences (`ESC [ ... letter`).
pub fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for n in chars.by_ref() {
                    if n.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// Token prefixes GitHub and GitLab use.
const TOKEN_PREFIXES: [&str; 16] = [
    "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "glpat-", "gloas-", "glsoat-", "glrt-", "glptt-", "gldt-",
    "glft-", "glimt-", "glagent-", "glcbt-",
];

pub fn looks_secret(word: &str) -> bool {
    let w = word.trim_matches(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'));
    let lower = w.to_ascii_lowercase();
    if TOKEN_PREFIXES.iter().any(|p| lower.starts_with(p)) {
        return true;
    }
    // Any long run of token characters with both letters and digits: better hidden than shown.
    w.len() >= 32
        && w.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && w.chars().any(|c| c.is_ascii_digit())
        && w.chars().any(|c| c.is_ascii_alphabetic())
}

/// A line from a CLI as something safe to show: anything that looks like a token hidden, one line,
/// at most 240 characters.
pub fn scrub(text: &str) -> String {
    let joined = text
        .split_whitespace()
        .map(|w| if looks_secret(w) { "[hidden]" } else { w })
        .collect::<Vec<_>>()
        .join(" ");
    if joined.chars().count() > 240 {
        format!("{}…", joined.chars().take(239).collect::<String>())
    } else {
        joined
    }
}
