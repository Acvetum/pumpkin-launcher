use std::path::PathBuf;

fn main() {
    tauri_build::build();
    copy_webview2_loader_for_gnu();
}

/// On `x86_64-pc-windows-gnu`, `webview2-com-sys` dynamically links `WebView2Loader.dll`.
/// Copy it beside the compiled executable so `pumpkincraft-tauri.exe` launches standalone.
fn copy_webview2_loader_for_gnu() {
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        return;
    }
    let Ok(out_dir) = std::env::var("OUT_DIR") else {
        return;
    };
    let out_path = PathBuf::from(out_dir);
    let Some(build_dir) = out_path.parent().and_then(|p| p.parent()) else {
        return;
    };
    let Some(profile_dir) = build_dir.parent() else {
        return;
    };

    let Ok(entries) = std::fs::read_dir(build_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with("webview2-com-sys-") {
            let candidate = entry.path().join("out").join("x64").join("WebView2Loader.dll");
            if candidate.exists() {
                let dest = profile_dir.join("WebView2Loader.dll");
                if !dest.exists() {
                    let _ = std::fs::copy(candidate, dest);
                }
                break;
            }
        }
    }
}
