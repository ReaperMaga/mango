fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/desktop_audio.m");
        cc::Build::new()
            .file("src/desktop_audio.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("mango_playback");
        println!("cargo:rustc-link-lib=framework=CoreMedia");
        println!("cargo:rustc-link-lib=framework=Foundation");
        // Keep launching on macOS 11 and 12, before audio capture was available.
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,ScreenCaptureKit");
    }
    tauri_build::build()
}
