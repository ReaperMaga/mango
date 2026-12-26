//! Puts the built dashboard into the binary. Without one (`pnpm --dir server/dashboard build` was not run) the server
//! still builds and shows a small page that says so; a release sets `MANGO_SERVER_REQUIRE_DASHBOARD=1` and fails instead.

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk(&path, out);
        } else {
            out.push(path);
        }
    }
}

fn main() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let public = root.join("dashboard/.output/public");
    println!("cargo:rerun-if-env-changed=MANGO_SERVER_REQUIRE_DASHBOARD");
    println!("cargo:rerun-if-changed=build.rs");
    let built = public.join("index.html").is_file();
    // A folder that is not there yet can't be watched by itself without rebuilding every time: its nearest parent is.
    let watched = public.ancestors().find(|p| p.is_dir()).unwrap_or(&root);
    if built {
        println!("cargo:rerun-if-changed={}", public.display());
    } else if watched != root && watched != root.join("dashboard") {
        println!("cargo:rerun-if-changed={}", watched.display());
    } else {
        println!("cargo:rerun-if-changed={}", root.join("dashboard/package.json").display());
        println!("cargo:rerun-if-changed={}", public.join("index.html").display());
    }
    if !built && std::env::var_os("MANGO_SERVER_REQUIRE_DASHBOARD").is_some_and(|v| v == "1") {
        panic!("The dashboard has not been built: {} is missing.", public.join("index.html").display());
    }

    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let mut files = Vec::new();
    if built {
        walk(&public, &mut files);
        files.sort();
    }
    let mut code = String::from("pub static FILES: &[File] = &[\n");
    for (i, file) in files.iter().enumerate() {
        let name = file.strip_prefix(&public).unwrap().to_string_lossy().replace('\\', "/");
        let bytes = std::fs::read(file).unwrap();
        let text = ["html", "js", "mjs", "css", "svg", "json", "txt", "map", "webmanifest"]
            .iter()
            .any(|e| file.extension().is_some_and(|x| x == *e));
        let mut packed = "None".to_string();
        if text && bytes.len() > 1024 {
            let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
            gz.write_all(&bytes).unwrap();
            let to = out.join(format!("{i}.gz"));
            std::fs::write(&to, gz.finish().unwrap()).unwrap();
            packed = format!("Some(include_bytes!({:?}))", to);
        }
        // A copy: the dashboard may be built again while the compiler is still reading.
        let kept = out.join(format!("{i}.file"));
        std::fs::write(&kept, &bytes).unwrap();
        writeln!(code, "    File {{ path: {name:?}, bytes: include_bytes!({kept:?}), gzip: {packed} }},").unwrap();
    }
    code.push_str("];\n");
    std::fs::write(out.join("dashboard.rs"), code).unwrap();
}
