//! Native Rust Edition client management: GitHub Releases lookup/download,
//! portable ZIP extraction, Horizon / custom binary detection, and process execution.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::Client;
use secrecy::ExposeSecret;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use crate::backend::{
    BackendInner, emit_inner_snapshot, resolve_minecraft_server_target,
};
use crate::config::{
    AuthMode, Edition, InstanceProfile, LauncherConfig, RustClientSource,
    validate_offline_username,
};
use crate::servers_dat::ensure_server_registered;

const USER_AGENT: &str = "PumpkinLauncher/0.4.0 (https://pumpkinproject.my.id)";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RustReleaseOption {
    pub tag_name: String,
    pub name: String,
    pub asset_name: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub published_at: String,
    pub is_zip: bool,
    pub prerelease: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RustBinaryStatus {
    pub installed: bool,
    pub executable_path: Option<String>,
    pub filename: Option<String>,
    pub bin_dir: String,
}

#[derive(Debug, Deserialize)]
struct GitHubReleaseRaw {
    tag_name: String,
    name: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    assets: Vec<GitHubAssetRaw>,
}

#[derive(Debug, Deserialize)]
struct GitHubAssetRaw {
    name: String,
    browser_download_url: String,
    size: u64,
}

fn http_client(timeout_secs: u64) -> anyhow::Result<Client> {
    Ok(Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(timeout_secs))
        .build()?)
}

/// Fetches releases from `https://api.github.com/repos/{owner}/{repo}/releases` and picks Windows x64 assets.
pub async fn fetch_github_releases(repo: &str) -> anyhow::Result<Vec<RustReleaseOption>> {
    let cleaned = normalize_repo_slug(repo)?;
    let url = format!("https://api.github.com/repos/{cleaned}/releases?per_page=15");
    let resp = http_client(15)?.get(&url).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("GitHub Releases HTTP {} untuk repo {cleaned}", resp.status());
    }
    let releases: Vec<GitHubReleaseRaw> = resp.json().await?;
    let mut out = Vec::new();
    for rel in releases {
        if let Some(asset) = pick_windows_asset(&rel.assets) {
            let is_zip = asset.name.to_lowercase().ends_with(".zip");
            out.push(RustReleaseOption {
                tag_name: rel.tag_name.clone(),
                name: rel
                    .name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(rel.tag_name),
                asset_name: asset.name.clone(),
                download_url: asset.browser_download_url.clone(),
                size_bytes: asset.size,
                published_at: rel.published_at.unwrap_or_default(),
                is_zip,
                prerelease: rel.prerelease,
            });
        }
    }
    Ok(out)
}

fn normalize_repo_slug(raw: &str) -> anyhow::Result<String> {
    let trimmed = raw
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_start_matches("http://github.com/")
        .trim_end_matches('/')
        .trim_end_matches(".git");
    let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() != 2 {
        anyhow::bail!("Format repo GitHub harus 'owner/repo' (contoh: PommeMC/Client).");
    }
    Ok(format!("{}/{}", parts[0], parts[1]))
}

fn pick_windows_asset(assets: &[GitHubAssetRaw]) -> Option<&GitHubAssetRaw> {
    let mut best: Option<(i32, &GitHubAssetRaw)> = None;
    for asset in assets {
        let lower = asset.name.to_lowercase();
        if !(lower.ends_with(".zip") || lower.ends_with(".exe")) {
            continue;
        }
        let is_win = lower.contains("win") || lower.ends_with(".exe");
        if !is_win {
            continue;
        }
        let mut score = 10;
        if lower.contains("x64") || lower.contains("x86_64") || lower.contains("amd64") {
            score += 20;
        }
        if lower.contains("arm64") || lower.contains("aarch64") {
            score -= 15;
        }
        if lower.ends_with(".zip") {
            // Prefer portable .zip over installer setup.exe
            score += 30;
        }
        if lower.contains("setup") || lower.contains("installer") {
            score -= 10;
        }
        if best.is_none_or(|(b, _)| score > b) {
            best = Some((score, asset));
        }
    }
    best.map(|(_, a)| a)
}

pub fn inspect_rust_binary(instance: &InstanceProfile) -> RustBinaryStatus {
    let bin_dir = LauncherConfig::instance_bin_dir(&instance.id);
    let found = find_installed_rust_binary(instance);
    let filename = found
        .as_ref()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().into_owned());
    RustBinaryStatus {
        installed: found.is_some(),
        executable_path: found.map(|p| p.display().to_string()),
        filename,
        bin_dir: bin_dir.display().to_string(),
    }
}

pub fn find_installed_rust_binary(instance: &InstanceProfile) -> Option<PathBuf> {
    let custom = instance.rust_executable_path.trim();
    if !custom.is_empty() {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return Some(p);
        }
        let rel = LauncherConfig::instance_dir(&instance.id).join(custom);
        if rel.is_file() {
            return Some(rel);
        }
    }

    let bin_dir = LauncherConfig::instance_bin_dir(&instance.id);
    if !bin_dir.exists() {
        return None;
    }

    let mut candidates = Vec::new();
    collect_exe_candidates(&bin_dir, 0, &mut candidates);
    candidates.sort_by_key(|p| {
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let penalty = if name.contains("unins") || name.contains("crash") {
            100
        } else if name.contains("setup") || name.contains("installer") {
            50
        } else {
            0
        };
        (penalty, name)
    });
    candidates.into_iter().next()
}

fn collect_exe_candidates(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_exe_candidates(&path, depth + 1, out);
        } else if path.is_file()
            && path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            out.push(path);
        }
    }
}

/// Downloads and extracts a Windows release from GitHub into `instances/<id>/bin/`.
pub async fn download_rust_release(
    app: &AppHandle,
    inner: &Arc<Mutex<BackendInner>>,
    instance_id: &str,
    repo: &str,
    requested_tag: &str,
) -> anyhow::Result<PathBuf> {
    let releases = fetch_github_releases(repo).await?;
    let selected = if !requested_tag.trim().is_empty() && requested_tag.trim() != "latest" {
        releases
            .iter()
            .find(|r| r.tag_name == requested_tag.trim())
            .or_else(|| releases.iter().find(|r| !r.prerelease))
            .or_else(|| releases.first())
    } else {
        releases
            .iter()
            .find(|r| !r.prerelease)
            .or_else(|| releases.first())
    }
    .ok_or_else(|| {
        anyhow::anyhow!(
            "Tidak ditemukan rilis Windows (.zip/.exe) di GitHub repo '{repo}'."
        )
    })?;

    if let Ok(mut s) = inner.lock() {
        s.phase = format!("Mengunduh {} ({})...", selected.asset_name, selected.tag_name);
        s.downloaded_bytes = 0;
        s.total_bytes = selected.size_bytes;
        s.progress = (selected.size_bytes > 0).then_some(0.0);
        s.push_log(format!(
            "[Rust] Mengunduh {} dari {repo} ({})...",
            selected.asset_name, selected.tag_name
        ));
    }
    emit_inner_snapshot(inner, app);

    let bin_dir = LauncherConfig::instance_bin_dir(instance_id);
    std::fs::create_dir_all(&bin_dir)?;

    let mut resp = http_client(300)?.get(&selected.download_url).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("Gagal unduh asset GitHub HTTP {}", resp.status());
    }

    let total = resp.content_length().unwrap_or(selected.size_bytes);
    if let Ok(mut s) = inner.lock() {
        s.total_bytes = total;
    }

    let temp_path = bin_dir.join(&selected.asset_name);
    let mut file = std::fs::File::create(&temp_path)?;
    let mut downloaded: u64 = 0;
    let mut last_emit: u64 = 0;

    while let Some(chunk) = resp.chunk().await? {
        file.write_all(&chunk)?;
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded.saturating_sub(last_emit) >= 256 * 1024 || downloaded == total {
            last_emit = downloaded;
            if let Ok(mut s) = inner.lock() {
                s.downloaded_bytes = downloaded;
                if total > 0 {
                    s.progress = Some((downloaded as f32 / total as f32).clamp(0.0, 1.0));
                }
            }
            emit_inner_snapshot(inner, app);
        }
    }
    file.flush()?;
    drop(file);

    if selected.is_zip {
        if let Ok(mut s) = inner.lock() {
            s.phase = format!("Mengekstrak {}...", selected.asset_name);
            s.progress = None;
            s.push_log(format!("[Rust] Mengekstrak arsip ke {}...", bin_dir.display()));
        }
        emit_inner_snapshot(inner, app);

        let zip_path = temp_path.clone();
        let extract_dir = bin_dir.clone();
        tokio::task::spawn_blocking(move || extract_zip_archive(&zip_path, &extract_dir))
            .await??;
        let _ = std::fs::remove_file(&temp_path);
    }

    let mut probe = InstanceProfile::default_rust_pumpkincraft();
    probe.id = instance_id.to_string();
    let exe = find_installed_rust_binary(&probe)
        .ok_or_else(|| anyhow::anyhow!("File .exe tidak ditemukan setelah ekstraksi di bin/."))?;

    if let Ok(mut s) = inner.lock() {
        s.phase = format!("Rust client siap: {}", exe.file_name().unwrap_or_default().to_string_lossy());
        s.progress = None;
        s.push_log(format!("[Rust] Binary siap: {}", exe.display()));
    }
    emit_inner_snapshot(inner, app);

    Ok(exe)
}

fn extract_zip_archive(zip_path: &Path, dst_dir: &Path) -> anyhow::Result<()> {
    let file = std::fs::File::open(zip_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    for idx in 0..archive.len() {
        let mut entry = archive.by_index(idx)?;
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = dst_dir.join(rel_path);
        if entry.is_dir() {
            std::fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out_file = std::fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_file)?;
        }
    }
    Ok(())
}

/// Launches a Rust Edition instance as a native process, streaming logs to Live Console.
pub async fn run_rust_launch(
    app: AppHandle,
    inner: Arc<Mutex<BackendInner>>,
    config: LauncherConfig,
    instance: InstanceProfile,
) {
    if let Ok(mut s) = inner.lock() {
        if s.busy || s.running_pid.is_some() {
            return;
        }
        s.busy = true;
        s.running_instance_id = Some(instance.id.clone());
        s.running_edition = Some(Edition::Rust);
        s.last_error = None;
        s.progress = None;
        s.downloaded_bytes = 0;
        s.total_bytes = 0;
        s.phase = format!("Menyiapkan Rust Edition '{}'...", instance.name);
        s.push_log(format!(
            "[Rust] Memulai instance '{}' [{}] ({:?})...",
            instance.name, instance.id, instance.rust_source
        ));
    }
    emit_inner_snapshot(&inner, &app);

    let Some(active_account) = config.active_account().cloned() else {
        finish_rust_error(
            &inner,
            &app,
            "Belum ada akun terdaftar. Daftarkan minimal 1 akun terlebih dahulu.",
        );
        return;
    };
    let (username, ms_uuid, ms_access_token) = match active_account.kind {
        AuthMode::Offline => {
            let name = active_account.username.trim();
            if let Err(msg) = validate_offline_username(name) {
                finish_rust_error(&inner, &app, msg);
                return;
            }
            (name.to_string(), None, None)
        }
        AuthMode::Microsoft => {
            let ms = inner
                .lock()
                .ok()
                .and_then(|s| s.ms_profiles.get(&active_account.id).cloned());
            match ms {
                Some(p) => (p.username, Some(p.uuid), p.access_token),
                None => (active_account.username, active_account.uuid, None),
            }
        }
    };

    let instance_dir = LauncherConfig::instance_dir(&instance.id);
    let bin_dir = LauncherConfig::instance_bin_dir(&instance.id);
    let _ = std::fs::create_dir_all(&instance_dir);
    let _ = std::fs::create_dir_all(&bin_dir);

    let server_target = resolve_minecraft_server_target(&instance.server_address)
        .await
        .map(|r| r.connect_addr());
    if instance.auto_register_server
        && let Some(ref addr) = server_target
    {
        let label = if instance.is_default {
            "PumpkinCraft"
        } else {
            instance.name.as_str()
        };
        if let Ok(true) = ensure_server_registered(&instance_dir, label, addr)
            && let Ok(mut s) = inner.lock()
        {
            s.push_log(format!(
                "[Servers] Server '{addr}' didaftarkan ke instances/{}/servers.dat",
                instance.id
            ));
        }
    }

    // Locate binary or auto-download if configured for GitHub Releases
    let exe_path = match find_installed_rust_binary(&instance) {
        Some(p) => p,
        None => match instance.rust_source {
            RustClientSource::GitHubRelease => {
                if instance.rust_github_repo.trim().is_empty() {
                    finish_rust_error(
                        &inner,
                        &app,
                        "Repo GitHub belum diisi. Buka Instances → Edit untuk mengatur repo.",
                    );
                    return;
                }
                match download_rust_release(
                    &app,
                    &inner,
                    &instance.id,
                    &instance.rust_github_repo,
                    &instance.rust_release_tag,
                )
                .await
                {
                    Ok(p) => p,
                    Err(err) => {
                        finish_rust_error(&inner, &app, &format!("Gagal unduh Rust client: {err}"));
                        return;
                    }
                }
            }
            RustClientSource::Horizon => {
                finish_rust_error(
                    &inner,
                    &app,
                    &format!(
                        "Binary Horizon belum terpasang. Unduh Horizon di playhorizon.dev/download lalu letakkan file .exe di instances/{}/bin/ (atau arahkan path .exe / ubah sumber ke PommeMC/Client di tab Instances → Edit).",
                        instance.id
                    ),
                );
                return;
            }
            RustClientSource::LocalBinary => {
                finish_rust_error(
                    &inner,
                    &app,
                    &format!(
                        "File executable Rust (.exe) belum ditemukan. Atur path .exe di tab Instances → Edit atau letakkan di instances/{}/bin/.",
                        instance.id
                    ),
                );
                return;
            }
        },
    };

    let mut args = build_client_default_args(
        &exe_path,
        &instance,
        &username,
        ms_uuid.as_deref(),
        ms_access_token.as_ref().map(|t| t.expose_secret()),
        server_target.as_deref(),
        &instance_dir,
    );
    args.extend(parse_launch_args(
        &instance.rust_launch_args,
        &username,
        server_target.as_deref().unwrap_or(""),
        &instance_dir.display().to_string(),
    ));

    if let Ok(mut s) = inner.lock() {
        s.phase = format!("Menjalankan {}...", exe_path.file_name().unwrap_or_default().to_string_lossy());
        s.push_log(format!("[Rust] Menjalankan: {} {:?}", exe_path.display(), args));
    }
    emit_inner_snapshot(&inner, &app);

    let mut cmd = Command::new(&exe_path);
    cmd.current_dir(&instance_dir)
        .args(&args)
        .env("PUMPKINCRAFT_USERNAME", &username)
        .env("PUMPKINCRAFT_GAME_DIR", &instance_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if let Some(ref addr) = server_target {
        cmd.env("PUMPKINCRAFT_SERVER", addr);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            finish_rust_error(&inner, &app, &format!("Gagal menjalankan binary Rust: {err}"));
            return;
        }
    };

    let pid = child.id().unwrap_or(0);
    if let Ok(mut s) = inner.lock() {
        s.busy = false;
        s.progress = None;
        s.running_pid = (pid > 0).then_some(pid);
        s.phase = format!("Rust Edition berjalan (PID {pid})");
        s.push_log(format!("[Rust] Proses berjalan (PID {pid})"));
        if config.close_on_launch {
            app.exit(0);
        } else if config.minimize_on_launch
            && let Some(win) = app.get_webview_window("main")
        {
            if config.minimize_to_tray {
                let _ = win.hide();
            } else {
                let _ = win.minimize();
            }
        }
    }
    emit_inner_snapshot(&inner, &app);

    if let Some(stdout) = child.stdout.take() {
        let log_inner = Arc::clone(&inner);
        let log_app = app.clone();
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Ok(mut s) = log_inner.lock() {
                    s.push_log(format!("[RUST] {line}"));
                }
                emit_inner_snapshot(&log_inner, &log_app);
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let log_inner = Arc::clone(&inner);
        let log_app = app.clone();
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Ok(mut s) = log_inner.lock() {
                    s.push_log(format!("[RUST/ERR] {line}"));
                }
                emit_inner_snapshot(&log_inner, &log_app);
            }
        });
    }

    let status = child.wait().await;
    if let Ok(mut s) = inner.lock() {
        if s.running_pid == Some(pid) || pid == 0 {
            s.running_pid = None;
            s.running_instance_id = None;
            s.running_edition = None;
        }
        match status {
            Ok(code) => {
                let code_str = code
                    .code()
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| "terminated".to_string());
                s.phase = format!("Rust Edition selesai (exit code: {code_str})");
                s.push_log(format!("[Rust] Proses PID {pid} keluar dengan kode {code_str}"));
            }
            Err(err) => {
                s.phase = "Rust Edition berhenti".to_string();
                s.push_log(format!("[Rust] Error menunggu proses: {err}"));
            }
        }
    }
    emit_inner_snapshot(&inner, &app);
    crate::backend::restore_main_window(&app);
}

pub async fn stop_native_process(pid: u32) -> anyhow::Result<()> {
    #[cfg(target_os = "windows")]
    {
        let status = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .status()
            .await?;
        if !status.success() {
            anyhow::bail!("taskkill keluar dengan status {status}");
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let status = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status()
            .await?;
        if !status.success() {
            anyhow::bail!("kill keluar dengan status {status}");
        }
    }
    Ok(())
}

fn finish_rust_error(inner: &Arc<Mutex<BackendInner>>, app: &AppHandle, message: &str) {
    if let Ok(mut s) = inner.lock() {
        s.busy = false;
        s.running_instance_id = None;
        s.running_edition = None;
        s.progress = None;
        s.last_error = Some(message.to_string());
        s.phase = "Gagal memulai Rust Edition".to_string();
        s.push_log(format!("[Error] {message}"));
    }
    emit_inner_snapshot(inner, app);
}

/// Builds native direct-launch CLI arguments for known Rust Minecraft clients
/// (e.g. PommeMC `pomme-client` or direct `horizon-client` binaries) so clicking PLAY
/// enters Minecraft directly without opening any third-party launcher UI.
fn build_client_default_args(
    exe_path: &Path,
    instance: &InstanceProfile,
    username: &str,
    uuid: Option<&str>,
    access_token: Option<&str>,
    server: Option<&str>,
    instance_dir: &Path,
) -> Vec<String> {
    let exe_lower = exe_path
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let repo_lower = instance.rust_github_repo.to_lowercase();
    let is_pomme = exe_lower.contains("pomme") || repo_lower.contains("pommemc");
    let is_horizon_game = exe_lower.contains("horizon") && !exe_lower.contains("launcher");

    let mut args = Vec::new();
    if is_pomme {
        args.push("--no-update".to_string());
        let mc_ver = instance.minecraft_version.trim();
        if !mc_ver.is_empty() {
            args.push("--version".to_string());
            args.push(mc_ver.to_string());
        }
        args.push("--game-dir".to_string());
        args.push(instance_dir.display().to_string());
        if !username.trim().is_empty() {
            args.push("--username".to_string());
            args.push(username.trim().to_string());
        }
        if let Some(u) = uuid.filter(|s| !s.trim().is_empty()) {
            args.push("--uuid".to_string());
            args.push(u.to_string());
        }
        if let Some(tok) = access_token.filter(|s| !s.trim().is_empty()) {
            args.push("--access-token".to_string());
            args.push(tok.to_string());
        }
        if instance.auto_join_server
            && let Some(addr) = server.filter(|s| !s.trim().is_empty())
        {
            args.push("--quick-access-multiplayer".to_string());
            args.push(addr.to_string());
        }
    } else if is_horizon_game {
        args.push("--home".to_string());
        args.push(instance_dir.display().to_string());
        args.push("--game-dir".to_string());
        args.push(instance_dir.display().to_string());
    }
    args
}

pub fn parse_launch_args(template: &str, username: &str, server: &str, game_dir: &str) -> Vec<String> {
    let expanded = template
        .replace("{username}", username)
        .replace("{server}", server)
        .replace("{game_dir}", game_dir);

    let mut out = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for ch in expanded.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !current.is_empty() {
                    out.push(std::mem::take(&mut current));
                }
            }
            c => current.push(c),
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_launch_args_with_placeholders_and_quotes() {
        let args = parse_launch_args(
            "--username {username} --server {server} --dir \"{game_dir}\"",
            "Steve",
            "play.pumpkincraft.net:25565",
            "D:\\Games\\Pumpkin Craft",
        );
        assert_eq!(
            args,
            vec![
                "--username",
                "Steve",
                "--server",
                "play.pumpkincraft.net:25565",
                "--dir",
                "D:\\Games\\Pumpkin Craft"
            ]
        );
    }

    #[test]
    fn normalizes_github_repo_slugs() {
        assert_eq!(
            normalize_repo_slug("https://github.com/PommeMC/Client/").unwrap(),
            "PommeMC/Client"
        );
        assert_eq!(
            normalize_repo_slug("PommeMC/Client").unwrap(),
            "PommeMC/Client"
        );
        assert!(normalize_repo_slug("invalid-slug").is_err());
    }
}
