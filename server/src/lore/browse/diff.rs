//! Two texts as a unified diff's hunks, as git prints them.

use std::fmt::Write;
use std::time::{Duration, Instant};

use similar::{capture_diff_slices_deadline, group_diff_ops, Algorithm, DiffOp, DiffTag};

const CONTEXT: usize = 3;
/// After this long the rest is told less exactly: right, but not the shortest.
const PATIENCE: Duration = Duration::from_secs(2);

#[derive(Debug, PartialEq)]
pub struct Diff {
    pub added: usize,
    pub removed: usize,
    pub text: String,
}

/// Where a hunk is on one side. git counts from 1, names the line before an empty range, and leaves out a length of 1.
fn range(start: usize, len: usize) -> String {
    match len {
        0 => format!("{start},0"),
        1 => format!("{}", start + 1),
        _ => format!("{},{len}", start + 1),
    }
}

fn put(to: &mut String, sign: char, lines: &[&str]) {
    for line in lines {
        to.push(sign);
        to.push_str(line);
        if !line.ends_with('\n') {
            to.push_str("\n\\ No newline at end of file\n");
        }
    }
}

pub fn diff(old: &str, new: &str) -> Diff {
    // Only `\n` ends a line, as in git: a `\r` is part of it.
    let (old, new): (Vec<&str>, Vec<&str>) = (old.split_inclusive('\n').collect(), new.split_inclusive('\n').collect());
    let ops = capture_diff_slices_deadline(Algorithm::Myers, &old, &new, Some(Instant::now() + PATIENCE));
    let changed = |op: &&DiffOp| op.tag() != DiffTag::Equal;
    let (added, removed) = ops.iter().filter(changed).fold((0, 0), |(a, r), op| (a + op.new_range().len(), r + op.old_range().len()));
    let mut text = String::new();
    for hunk in group_diff_ops(ops, CONTEXT) {
        let (Some(first), Some(last)) = (hunk.first(), hunk.last()) else { continue };
        let (o, n) = (first.old_range().start..last.old_range().end, first.new_range().start..last.new_range().end);
        let _ = writeln!(text, "@@ -{} +{} @@", range(o.start, o.len()), range(n.start, n.len()));
        for op in &hunk {
            if op.tag() == DiffTag::Equal {
                put(&mut text, ' ', &old[op.old_range()]);
            } else {
                put(&mut text, '-', &old[op.old_range()]);
                put(&mut text, '+', &new[op.new_range()]);
            }
        }
    }
    Diff { added, removed, text }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hunks_are_gits() {
        let d = diff("", "a\nb\n");
        assert_eq!((d.added, d.removed, d.text.as_str()), (2, 0, "@@ -0,0 +1,2 @@\n+a\n+b\n"));
        assert_eq!(diff("a\n", "").text, "@@ -1 +0,0 @@\n-a\n");
        assert_eq!(diff("same", "same"), Diff { added: 0, removed: 0, text: String::new() });
        assert_eq!(diff("a\r\nb", "a\r\nc").text, "@@ -1,2 +1,2 @@\n a\r\n-b\n\\ No newline at end of file\n+c\n\\ No newline at end of file\n");
        let old: String = (1..=30).map(|n| format!("{n}\n")).collect();
        let d = diff(&old, &old.replace("5\n6\n", "5\nnew\n6\n").replace("30\n", ""));
        assert!(d.text.starts_with("@@ -3,6 +3,7 @@\n 3\n 4\n 5\n+new\n 6\n"), "{}", d.text);
        assert!(d.text.ends_with(" 29\n-30\n"));
    }

    /// The same as `git diff`, where git is installed.
    #[test]
    fn git_agrees() {
        let dir = tempfile::tempdir().unwrap();
        let cases = [("a\nb\nc\n", "a\nc\n"), ("x", "x\n"), ("", "one"), ("1\n2\n3\n4\n5\n6\n7\n8\n9\n", "0\n1\n2\n3\n4\n5\n6\n7\n8\n")];
        for (old, new) in cases {
            std::fs::write(dir.path().join("old"), old).unwrap();
            std::fs::write(dir.path().join("new"), new).unwrap();
            let out = std::process::Command::new("git").args(["diff", "--no-index", "--no-color", "old", "new"]).current_dir(&dir).output();
            let Ok(out) = out else { return };
            let theirs = String::from_utf8(out.stdout).unwrap();
            assert_eq!(diff(old, new).text, theirs[theirs.find("@@").unwrap()..], "{old:?} {new:?}");
        }
    }
}
