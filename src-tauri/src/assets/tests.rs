use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use serde_json::json;

use super::copy::{copy_in, read, save, Jobs};
use super::folders::Folders;
use super::guids::Guids;
use super::looks::{self, Looks};
use super::*;
use crate::trash_bin::Trashed;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

/// A folder of this test's own, gone after it.
struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("mango-assets-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        Temp(dir.canonicalize().unwrap())
    }
    /// A collection in it.
    fn kit(&self) -> PathBuf {
        let kit = self.0.join("kit");
        for (path, text) in [("Props/Crates/crate.glb", "crate"), ("Props/barrel.obj", "barrel"), ("top.png", "top"), (".git/config", "[core]"), ("Props/.hidden", "x")] {
            put(&kit.join(path), text);
        }
        fs::create_dir_all(kit.join("Empty")).unwrap();
        kit
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn put(path: &Path, text: impl AsRef<[u8]>) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn text(path: impl AsRef<Path>) -> String {
    fs::read_to_string(path).unwrap()
}

fn s(path: &Path) -> &str {
    path.to_str().unwrap()
}

fn paths(root: &Path) -> Vec<String> {
    let mut all: Vec<_> = tree::list(root, 100).unwrap().0.into_iter().map(|f| f.path).collect();
    all.sort();
    all
}

fn moves(list: &[(&str, &str)]) -> Vec<Move> {
    list.iter().map(|(from, to)| Move { from: (*from).into(), to: (*to).into() }).collect()
}

/// Deletes instead, so tests leave nothing in the person's trash.
fn bin(path: &Path) -> Result<Trashed, String> {
    if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }.map_err(|e| e.to_string())?;
    Ok(Trashed::Done)
}

fn is_taken<T: std::fmt::Debug>(result: Result<T, String>) {
    let e = result.unwrap_err();
    assert!(e.starts_with("exists: "), "{e}");
}

#[test]
fn collections_are_folders_on_a_list() {
    let t = Temp::new();
    let (data, kit, list) = (t.0.join("data"), t.kit(), Folders::default());
    let one = list.add(&data, " Kit ", Some(s(&kit))).unwrap();
    assert_eq!((one.name.as_str(), one.managed), ("Kit", false));
    // Windows verbatim paths from canonicalize() only accept backslashes.
    let sep = std::path::MAIN_SEPARATOR;
    let again = format!("{}{sep}", s(&kit));
    assert_eq!(list.add(&data, "Again", Some(&again)).unwrap(), one, "the same folder is the same collection");
    let made = list.add(&data, "a/b: c?", None).unwrap();
    let twin = list.add(&data, "a/b: c?", None).unwrap();
    assert!(made.managed && Path::new(&made.dir).is_dir() && Path::new(&made.dir).starts_with(data.join("assets")));
    assert!(made.dir.ends_with("a-b- c-") && twin.dir.ends_with("a-b- c- (2)"), "{} {}", made.dir, twin.dir);
    assert!(list.add(&data, "CON", None).unwrap().dir.ends_with("CON-"));
    assert!(list.add(&data, "..", None).unwrap().dir.ends_with("Collection"));
    assert_eq!(list.rename(&data, &one.id, "Kitbash").unwrap().name, "Kitbash");

    for bad in ["env://h/i/home/agent/x", "relative/x", "", s(&kit.join("top.png")), s(&t.0.join("not there")), &format!("{}{sep}..{sep}kit", s(&kit))] {
        assert!(list.add(&data, "x", Some(bad)).is_err(), "{bad:?}");
    }
    #[cfg(unix)]
    assert!(list.add(&data, "x", Some("/")).is_err());
    assert!(list.add(&data, "  ", None).is_err() && list.add(&data, "a\nb", None).is_err());

    // Off the list the files stay, unless asked for.
    let inner = list.add(&data, "Inner", Some(s(&kit.join("Props")))).unwrap();
    assert!(list.remove(&data, &one.id, true, bin).unwrap_err().contains("Inner"));
    list.remove(&data, &inner.id, false, bin).unwrap();
    assert!(kit.join("Props").is_dir());
    assert!(list.remove(&data, &one.id, true, |_| Ok(Trashed::Unavailable("Too large.".into()))).unwrap_err().contains("Too large"));
    assert!(list.find(&data, &one.id).is_ok(), "what was not deleted stays on the list");
    fs::rename(&kit, t.0.join("away")).unwrap();
    assert!(list.find(&data, &one.id).unwrap().shown().missing);
    fs::rename(t.0.join("away"), &kit).unwrap();
    list.remove(&data, &one.id, true, bin).unwrap();
    assert!(!kit.exists() && list.find(&data, &one.id).is_err());

    // Read by nobody else, and never written over when it can't be read.
    let file = data.join("asset-folders.json");
    fs::write(&file, "{ damaged").unwrap();
    assert!(list.add(&data, "x", None).is_err());
    assert_eq!(text(&file), "{ damaged");
}

#[test]
fn lists_what_is_shown() {
    let t = Temp::new();
    let kit = t.kit();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(kit.join("Props"), kit.join("link")).unwrap();
        std::os::unix::fs::symlink("/etc/passwd", kit.join("passwd")).unwrap();
    }
    let (files, more) = tree::list(&kit, 100).unwrap();
    assert!(!more);
    assert_eq!(paths(&kit), ["Empty", "Props", "Props/Crates", "Props/Crates/crate.glb", "Props/barrel.obj", "top.png"]);
    let at = |p: &str| files.iter().position(|f| f.path == p).unwrap();
    assert!(at("Props") < at("Props/Crates") && at("Props/Crates") < at("Props/Crates/crate.glb"));
    let glb = &files[at("Props/Crates/crate.glb")];
    assert!(!glb.dir && glb.size == 5 && glb.modified_ms > 0 && files[at("Empty")].dir);
    let (few, more) = tree::list(&kit, 2).unwrap();
    assert!(more && few.len() == 2);
    assert!(!tree::list(&kit, 6).unwrap().1, "exactly as many is all of them");
    assert!(tree::root(&kit.join("gone")).is_err());
}

#[test]
fn paths_stay_in_the_collection() {
    let t = Temp::new();
    let kit = t.kit();
    put(&t.0.join("outside/secret"), "secret");
    let mut bad = vec!["", "..", "../outside/secret", "Props/../../outside/secret", "Props/..", "./top.png", "/etc/passwd", "Props//barrel.obj", "Props/", ".git/config", "Props/.hidden", "a\0b"];
    if cfg!(windows) {
        bad.extend(["Props\\barrel.obj", "C:/x", "top.png:stream"]);
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(t.0.join("outside"), kit.join("out")).unwrap();
        std::os::unix::fs::symlink(t.0.join("outside/secret"), kit.join("secret")).unwrap();
        std::os::unix::fs::symlink(kit.join(".git"), kit.join("repo")).unwrap();
        bad.extend(["out/secret", "secret", "repo/config"]);
    }
    let there = kit.join("top.png");
    for p in bad {
        assert!(tree::file(&kit, p).is_err(), "read {p:?}");
        assert!(tree::stamp(&kit, p).is_none(), "look {p:?}");
        if p == "secret" {
            continue; // the link itself may be moved and deleted
        }
        assert!(tree::move_all(&kit, &moves(&[("top.png", p)])).is_err(), "move to {p:?}");
        assert!(tree::move_all(&kit, &moves(&[(p, "new")])).is_err(), "move {p:?}");
        assert!(tree::delete(&kit, &[p.into()], bin).is_err(), "delete {p:?}");
        assert!(tree::make_folders(&kit, &format!("{p}/new")).is_err(), "folder in {p:?}");
        assert!(copy_in(&Jobs::default().begin("j", |_| {}), &kit, s(&there), p, true).is_err(), "copy to {p:?}");
    }
    assert_eq!(text(t.0.join("outside/secret")), "secret");
    assert_eq!(text(kit.join(".git/config")), "[core]");
    #[cfg(unix)]
    {
        // The link goes, not what it leads to.
        tree::delete(&kit, &["secret".into(), "out".into()], |p| fs::remove_file(p).map(|_| Trashed::Done).map_err(|e| e.to_string())).unwrap();
        assert!(t.0.join("outside/secret").exists() && !kit.join("out").exists());
    }
}

#[test]
fn moves_all_or_none_and_replaces_nothing() {
    let t = Temp::new();
    let kit = t.kit();
    let go = |list: &[(&str, &str)]| tree::move_all(&kit, &moves(list));
    go(&[("top.png", "Empty/top.png"), ("Props/Crates", "Empty/Crates")]).unwrap();
    assert_eq!(text(kit.join("Empty/Crates/crate.glb")), "crate");
    // The second is refused, so the first goes back.
    is_taken(go(&[("Empty/top.png", "top.png"), ("Props", "Empty")]));
    assert!(kit.join("Empty/top.png").exists() && !kit.join("top.png").exists());
    put(&kit.join("other.png"), "other");
    is_taken(go(&[("other.png", "Empty/top.png")]));
    assert_eq!((text(kit.join("other.png")).as_str(), text(kit.join("Empty/top.png")).as_str()), ("other", "top"));
    assert!(go(&[("Empty", "Empty/Crates/Empty")]).unwrap_err().contains("into itself"));
    assert!(go(&[("other.png", "nowhere/other.png")]).is_err() && go(&[("other.png", ".other")]).is_err());
    go(&[("other.png", "Other.png"), ("Empty", "empty"), ("empty", "empty")]).unwrap();
    assert!(paths(&kit).contains(&"Other.png".into()) && paths(&kit).contains(&"empty/top.png".into()));

    let made = tree::make_folders(&kit, "New/In it").unwrap();
    assert_eq!(made.len(), 2);
    assert!(tree::make_folders(&kit, "New/In it").unwrap().is_empty(), "there already");
    is_taken(tree::make_folders(&kit, "Other.png"));
    assert!(tree::make_folders(&kit, "Fresh/.x").is_err() && !kit.join("Fresh").exists());

    tree::delete(&kit, &["empty".into(), "empty/top.png".into(), "gone.png".into()], bin).unwrap();
    assert!(!kit.join("empty").exists());
    assert!(tree::delete(&kit, &["Other.png".into()], |_| Ok(Trashed::Unavailable("No trash here.".into()))).unwrap_err().contains("No trash here"));
}

#[test]
fn looks_follow_a_move_and_end_with_a_change() {
    let t = Temp::new();
    let (kit, db, cache) = (t.kit(), t.0.join("cache/looks.sqlite3"), Looks::default());
    let png = base64::engine::general_purpose::STANDARD.encode(PNG);
    let look = |path: &str, thumb: Option<&str>| {
        let checked = looks::check(&json!({ "width": 4 }), thumb).unwrap();
        cache.with(&db, |c| looks::put(c, "k", path, tree::stamp(&kit, path).unwrap(), &checked)).unwrap();
    };
    let seen = || {
        let mut files = tree::list(&kit, 100).unwrap().0;
        cache.with(&db, |c| looks::fill(c, "k", &mut files, true)).unwrap();
        let mut with: Vec<_> = files.into_iter().filter_map(|f| f.look.map(|l| (f.path, l.thumb))).collect();
        with.sort();
        with
    };
    look("Props/Crates/crate.glb", Some(&png));
    look("Props/barrel.obj", None);
    look("top.png", Some(&png));
    assert_eq!(seen(), [("Props/Crates/crate.glb".into(), true), ("Props/barrel.obj".into(), false), ("top.png".into(), true)]);

    let list = moves(&[("Props", "Props 2"), ("top.png", "Empty/50%_top.png")]);
    tree::move_all(&kit, &list).unwrap();
    cache.with(&db, |c| looks::moved(c, "k", &list)).unwrap();
    assert_eq!(seen(), [("Empty/50%_top.png".into(), true), ("Props 2/Crates/crate.glb".into(), true), ("Props 2/barrel.obj".into(), false)]);

    let wanted: Vec<_> = ["Props 2/Crates/crate.glb", "Props 2/barrel.obj"].iter().map(|p| (p.to_string(), tree::stamp(&kit, p).unwrap())).collect();
    let packed = cache.with(&db, |c| looks::pack(c, "k", &wanted)).unwrap();
    let n = u32::from_be_bytes(packed[..4].try_into().unwrap()) as usize;
    let head: Value = serde_json::from_slice(&packed[4..4 + n]).unwrap();
    assert_eq!(head, json!({ "id": "Props 2/Crates/crate.glb", "version": wanted[0].1 .1.to_string(), "type": "image/png", "size": PNG.len() }));
    assert_eq!(&packed[4 + n..], PNG, "one without a picture is left out");

    // Changed on disk: nothing is known of it any more, and the row is gone for good.
    fs::write(kit.join("Props 2/Crates/crate.glb"), "a larger crate").unwrap();
    assert_eq!(seen().len(), 2);
    let left = |c: &mut rusqlite::Connection| c.query_row("SELECT COUNT(*) FROM looks", [], |r| r.get::<_, i64>(0));
    assert_eq!(cache.with(&db, left).unwrap(), 2);
    fs::remove_file(kit.join("Empty/50%_top.png")).unwrap();
    seen();
    assert_eq!(cache.with(&db, left).unwrap(), 1);
    cache.with(&db, |c| looks::forget(c, "k")).unwrap();
    assert!(seen().is_empty());

    // A damaged cache starts again.
    drop(cache);
    fs::write(&db, "not a database, but long enough to be looked at as one").unwrap();
    assert_eq!(Looks::default().with(&db, left).unwrap(), 0);
}

#[test]
fn finds_files_by_the_ids_of_a_unity_project() {
    let t = Temp::new();
    let (kit, guids) = (t.kit(), Guids::default());
    let (wood, stone) = ("0123456789abcdef0123456789abcdef", "ffffffffffffffffffffffffffffffff");
    let meta = |guid: &str| format!("fileFormatVersion: 2\r\nguid: {guid}\r\nTextureImporter:\r\n  guid: {stone}\r\n");
    put(&kit.join("Props/Wood.png.meta"), meta(wood));
    put(&kit.join("Props/Wood.png"), meta(stone));
    put(&kit.join(".git/Hidden.meta"), meta(stone));
    let find = |asked: &[&str]| guids.find("k", &kit, &asked.iter().map(|g| g.to_string()).collect::<Vec<_>>());
    assert_eq!(find(&[wood, stone]).unwrap(), [(wood.into(), vec!["Props/Wood.png.meta".into()])].into());

    // Other programs change these files too: a new one, one that moved, one with another id.
    put(&kit.join("A.META"), format!("guid: {stone}"));
    fs::rename(kit.join("Props/Wood.png.meta"), kit.join("Wood.png.meta")).unwrap();
    assert_eq!(find(&[wood, stone]).unwrap(), [(wood.into(), vec!["Wood.png.meta".into()]), (stone.into(), vec!["A.META".into()])].into());
    put(&kit.join("A.META"), "no id in here");
    assert!(find(&[stone]).unwrap().is_empty());
    assert!(guids.find("k", &kit, &vec![wood.to_string(); 501]).is_err());
}

#[test]
fn looks_are_checked() {
    let b64 = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
    let mut large = PNG.to_vec();
    large.resize(256 * 1024, 0);
    assert!(looks::check(&json!({}), Some(&b64(&large))).is_ok());
    large.push(0);
    for bad in [b64(&large), b64(b"<svg onload=x>"), b64(b"GIF89a"), "%%%".into(), String::new()] {
        assert!(looks::check(&json!({}), Some(&bad)).is_err());
    }
    assert!(looks::check(&json!({}), Some(&b64(b"RIFF\0\0\0\0WEBPVP8 "))).is_ok() && looks::check(&json!({}), Some(&b64(&[0xff, 0xd8, 0xff, 0xe0]))).is_ok());
    assert!(looks::check(&json!([1]), None).is_err() && looks::check(&json!({ "failed": "x".repeat(2048) }), None).is_err());
}

#[test]
fn copies_in_and_out() {
    let t = Temp::new();
    let kit = t.kit();
    let source = t.0.join("from.bin");
    let bytes: Vec<u8> = (0..3_000_000u32).map(|i| i as u8).collect();
    fs::write(&source, &bytes).unwrap();
    let told = Arc::new(Mutex::new(Vec::new()));
    let to = told.clone();
    let jobs = Jobs::default();
    let job = jobs.begin("j", move |p| to.lock().unwrap().push((p.done, p.total)));

    let f = copy_in(&job, &kit, s(&source), "New/Deep/a.bin", false).unwrap();
    assert_eq!((f.path.as_str(), f.size, Some((f.size, f.modified_ms))), ("New/Deep/a.bin", 3_000_000, tree::stamp(&kit, "New/Deep/a.bin")));
    assert_eq!(told.lock().unwrap().last(), Some(&(3_000_000, 3_000_000)));
    is_taken(copy_in(&job, &kit, s(&source), "top.png", false));
    is_taken(copy_in(&job, &kit, s(&source), "Props", true));
    assert_eq!(text(kit.join("top.png")), "top");
    copy_in(&job, &kit, s(&source), "top.png", true).unwrap();
    assert_eq!(fs::read(kit.join("top.png")).unwrap(), bytes);
    for bad in ["from.bin", "env://h/i/x", s(&t.0)] {
        assert!(copy_in(&job, &kit, bad, "x.bin", false).is_err(), "{bad}");
    }

    let out = t.0.join("out/deep");
    assert_eq!(save(&job, &kit, "Props/barrel.obj", s(&out), "b.obj", false), Ok(true));
    assert_eq!(save(&job, &kit, "top.png", s(&out), "b.obj", false), Ok(false));
    assert_eq!(text(out.join("b.obj")), "barrel");
    assert_eq!(save(&job, &kit, "Props/Crates/crate.glb", s(&out), "b.obj", true), Ok(true));
    assert_eq!(text(out.join("b.obj")), "crate");
    assert!(save(&job, &kit, "Props", s(&out), "x", false).is_err() && save(&job, &kit, "top.png", s(&out), "../x", false).is_err());
    // A name from a shared collection reaches no repository's hooks.
    assert!(save(&job, &kit, "top.png", s(&t.0.join("new/.git/hooks")), "pre-commit", false).is_err());
    assert!(!t.0.join("new").exists(), "the folders made for it are gone again");
    assert_eq!(fs::read_dir(&out).unwrap().count(), 1, "nothing is left beside it");

    assert_eq!(read(&kit.join("top.png"), "top.png", 10, 5).unwrap(), &bytes[10..15]);
    assert_eq!(read(&kit.join("top.png"), "top.png", 2_999_999, 500).unwrap().len(), 1);
    assert!(read(&kit.join("top.png"), "top.png", 9_000_000, 5).unwrap().is_empty());
    assert!(read(&kit.join("top.png"), "top.png", 0, (32 << 20) + 1).is_err());
}

#[test]
fn a_cancelled_copy_leaves_nothing() {
    let t = Temp::new();
    let kit = t.kit();
    let source = t.0.join("from.bin");
    fs::write(&source, vec![7; 4 << 20]).unwrap();
    let jobs = Arc::new(Jobs::default());
    let (inner, before) = (jobs.clone(), paths(&kit));
    // Stopped by what it says of itself, so in the middle.
    let job = jobs.begin("j", move |p| {
        assert!(p.done < p.total);
        inner.cancel("j");
    });
    assert_eq!(copy_in(&job, &kit, s(&source), "New/Deep/a.bin", false).unwrap_err(), "Cancelled.");
    assert!(copy_in(&job, &kit, s(&source), "top.png", true).is_err());
    assert_eq!((paths(&kit), text(kit.join("top.png"))), (before, "top".into()));
    assert!(fs::read_dir(&kit).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().ends_with(".part")));
    assert!(save(&job, &kit, "top.png", s(&t.0.join("out")), "a", false).is_err() && !t.0.join("out").exists());
    jobs.cancel("nobody");
}

#[test]
fn files_from_outside_with_their_folders() {
    let t = Temp::new();
    let kit = t.kit();
    put(&t.0.join("one.txt"), "1");
    let list = |max| tree::outside(&[s(&t.0.join("one.txt")).into(), s(&kit).into()], max).unwrap();
    let (mut files, more) = list(100);
    files.sort_by(|a, b| a.name.cmp(&b.name));
    let short: Vec<_> = files.iter().map(|f| (f.folder.as_str(), f.name.as_str(), f.size)).collect();
    assert_eq!(short, [("kit/Props", "barrel.obj", 6), ("kit/Props/Crates", "crate.glb", 5), ("", "one.txt", 1), ("kit", "top.png", 3)]);
    assert!(!more && files.iter().all(|f| Path::new(&f.path).is_file()));
    assert!(list(2).1 && list(2).0.len() == 2);
    assert!(tree::outside(&["relative".into()], 9).is_err());
}

/// `cargo test --release lists_50_000 -- --ignored --nocapture`
#[test]
#[ignore = "takes a while; says how long a listing takes"]
fn lists_50_000() {
    let t = Temp::new();
    for i in 0..50_000 {
        put(&t.0.join(format!("c/{:03}/{i}.png", i % 500)), "x");
    }
    let (kit, cache, db) = (t.0.join("c"), Looks::default(), t.0.join("db"));
    let checked = looks::check(&json!({ "width": 1 }), None).unwrap();
    let all = tree::list(&kit, 60_000).unwrap().0;
    cache.with(&db, |c| {
        c.execute_batch("BEGIN")?;
        for f in all.iter().filter(|f| !f.dir) {
            looks::put(c, "k", &f.path, (f.size, f.modified_ms), &checked)?;
        }
        c.execute_batch("COMMIT")
    })
    .unwrap();
    let from = std::time::Instant::now();
    let mut files = tree::list(&kit, 60_000).unwrap().0;
    let walked = from.elapsed();
    cache.with(&db, |c| looks::fill(c, "k", &mut files, true)).unwrap();
    println!("{} entries: {walked:?} to walk, {:?} with looks", files.len(), from.elapsed());
    assert!(files.iter().all(|f| f.dir || f.look.is_some()));
}
