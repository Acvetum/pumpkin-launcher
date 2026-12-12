//! Official PumpkinCraft multi-background synchronization and persistent disk cache
//! (`cache/official-backgrounds/`). Fetches from `<PUMPKIN_WEB_URL>/api/launcher/backgrounds`
//! when online, caches image binaries locally for offline playback, and cleans up stale files.

use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::config::{LauncherConfig, sanitize_instance_id};
use crate::screenshots::encode_base64;

const MANIFEST_FILENAME: &str = "manifest.json";
const MAX_OFFICIAL_BG_BYTES: usize = 10 * 1024 * 1024; // 10 MB safety limit
const MOJANG_MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MOJANG_RESOURCES_BASE: &str = "https://resources.download.minecraft.net";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McPanoramaItem {
    pub index: usize,
    pub label: String,
    pub filename: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OfficialBackgroundItem {
    pub id: String,
    pub title: String,
    pub filename: String,
    pub url: String,
}

#[derive(Debug, Deserialize)]
struct RemoteBackgroundsResp {
    #[serde(default)]
    backgrounds: Vec<RemoteBackgroundEntry>,
}

#[derive(Debug, Deserialize)]
struct RemoteBackgroundEntry {
    id: String,
    title: String,
    url: String,
    #[serde(default, rename = "updatedAt")]
    updated_at: String,
}

fn sanitize_id(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(48)
        .collect();
    if cleaned.is_empty() {
        "bg".to_string()
    } else {
        cleaned
    }
}

fn short_hash(input: &str) -> String {
    // Simple deterministic FNV-1a 64-bit hex fingerprint for cache invalidation when URL changes
    let mut h: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn ext_from_content_type_or_url(ct: Option<&str>, url: &str) -> &'static str {
    if let Some(c) = ct {
        let lower = c.to_ascii_lowercase();
        if lower.contains("image/png") {
            return "png";
        }
        if lower.contains("image/webp") {
            return "webp";
        }
        if lower.contains("image/jpeg") || lower.contains("image/jpg") {
            return "jpg";
        }
    }
    let path_part = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    if path_part.ends_with(".png") {
        "png"
    } else if path_part.ends_with(".webp") {
        "webp"
    } else {
        "jpg"
    }
}

fn mime_for_filename(filename: &str) -> &'static str {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

fn is_safe_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.contains("..")
        && !name.contains('/')
        && !name.contains('\\')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

pub fn load_cached_manifest() -> Vec<OfficialBackgroundItem> {
    load_cached_manifest_in(&LauncherConfig::official_backgrounds_dir())
}

pub fn load_cached_manifest_in(dir: &Path) -> Vec<OfficialBackgroundItem> {
    let manifest_path = dir.join(MANIFEST_FILENAME);
    let Ok(raw) = std::fs::read_to_string(&manifest_path) else {
        return Vec::new();
    };
    let Ok(items) = serde_json::from_str::<Vec<OfficialBackgroundItem>>(&raw) else {
        return Vec::new();
    };
    items
        .into_iter()
        .filter(|item| is_safe_filename(&item.filename) && dir.join(&item.filename).is_file())
        .collect()
}

pub fn save_cached_manifest_in(dir: &Path, items: &[OfficialBackgroundItem]) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let raw = serde_json::to_string_pretty(items).map_err(std::io::Error::other)?;
    std::fs::write(dir.join(MANIFEST_FILENAME), raw)?;

    // Prune stale cached files no longer referenced by manifest
    let keep: HashSet<&str> = items.iter().map(|i| i.filename.as_str()).collect();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str != MANIFEST_FILENAME && !keep.contains(name_str.as_ref()) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
}

/// Synchronizes official backgrounds from `<effective_web_url>/api/launcher/backgrounds`.
/// - Offline: returns locally cached manifest immediately (zero network).
/// - Online: downloads new/changed backgrounds to `cache/official-backgrounds/`, prunes removed
///   ones, and falls back to existing cache if the website is unreachable.
pub async fn sync_official_backgrounds(is_online: bool) -> Vec<OfficialBackgroundItem> {
    let cache_dir = LauncherConfig::official_backgrounds_dir();
    if !is_online {
        return load_cached_manifest_in(&cache_dir);
    }

    let base_url = LauncherConfig::effective_web_url();
    let endpoint = format!("{base_url}/api/launcher/backgrounds");

    let Ok(client) = reqwest::Client::builder()
        .user_agent("PumpkinLauncher/0.7.0")
        .timeout(Duration::from_secs(7))
        .build()
    else {
        return load_cached_manifest_in(&cache_dir);
    };

    let Ok(resp) = client.get(&endpoint).send().await else {
        return load_cached_manifest_in(&cache_dir);
    };
    if !resp.status().is_success() {
        return load_cached_manifest_in(&cache_dir);
    }
    let Ok(parsed) = resp.json::<RemoteBackgroundsResp>().await else {
        return load_cached_manifest_in(&cache_dir);
    };

    // If admin intentionally cleared all official backgrounds on web, clear cache so launcher
    // falls back cleanly to built-in static assets.
    if parsed.backgrounds.is_empty() {
        let _ = save_cached_manifest_in(&cache_dir, &[]);
        return Vec::new();
    }

    let _ = std::fs::create_dir_all(&cache_dir);
    let mut synced = Vec::with_capacity(parsed.backgrounds.len());

    for entry in parsed.backgrounds {
        let full_url = if entry.url.starts_with("http://") || entry.url.starts_with("https://") {
            entry.url.clone()
        } else if entry.url.starts_with('/') {
            format!("{base_url}{}", entry.url)
        } else {
            format!("{base_url}/{}", entry.url)
        };

        let fingerprint = short_hash(&format!("{}::{}", full_url, entry.updated_at));
        let prefix = format!("{}_{}", sanitize_id(&entry.id), &fingerprint[..10]);

        // Reuse already-cached file if fingerprint matches any supported extension
        let existing_file = ["png", "jpg", "webp"]
            .iter()
            .map(|ext| format!("{prefix}.{ext}"))
            .find(|fname| cache_dir.join(fname).is_file());

        let filename = if let Some(found) = existing_file {
            found
        } else {
            let Ok(img_resp) = client.get(&full_url).send().await else {
                continue;
            };
            if !img_resp.status().is_success() {
                continue;
            }
            let ct = img_resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let Ok(bytes) = img_resp.bytes().await else {
                continue;
            };
            if bytes.is_empty() || bytes.len() > MAX_OFFICIAL_BG_BYTES {
                continue;
            }
            let ext = ext_from_content_type_or_url(ct.as_deref(), &full_url);
            let fname = format!("{prefix}.{ext}");
            if std::fs::write(cache_dir.join(&fname), &bytes).is_err() {
                continue;
            }
            fname
        };

        synced.push(OfficialBackgroundItem {
            id: entry.id,
            title: entry.title,
            filename,
            url: full_url,
        });
    }

    if !synced.is_empty() {
        let _ = save_cached_manifest_in(&cache_dir, &synced);
        synced
    } else {
        load_cached_manifest_in(&cache_dir)
    }
}

pub fn read_official_background_data_url(filename: &str) -> anyhow::Result<String> {
    if !is_safe_filename(filename) {
        anyhow::bail!("Nama file background official tidak valid.");
    }
    let path: PathBuf = LauncherConfig::official_backgrounds_dir().join(filename);
    let bytes = std::fs::read(&path)?;
    if bytes.is_empty() {
        anyhow::bail!("File background official kosong.");
    }
    let mime = mime_for_filename(filename);
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

fn sanitize_mc_version_dir(mc_version: &str) -> String {
    let cleaned: String = mc_version
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .take(40)
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

fn list_cached_mc_panoramas_in(ver_dir: &Path, mc_version: &str) -> Vec<McPanoramaItem> {
    let mut out = Vec::new();
    for idx in 0..4 {
        let filename = format!("panorama_{idx}.png");
        let path = ver_dir.join(&filename);
        if path
            .metadata()
            .map(|m| m.is_file() && m.len() > 1000)
            .unwrap_or(false)
        {
            out.push(McPanoramaItem {
                index: idx,
                label: format!("MC {} Panorama #{}", mc_version.trim(), idx + 1),
                filename,
            });
        }
    }
    out
}

fn extract_panoramas_from_local_instance(instance_dir: &Path, ver_dir: &Path) -> bool {
    let assets_dir = instance_dir.join("assets");
    let indexes_dir = assets_dir.join("indexes");
    let objects_dir = assets_dir.join("objects");

    // 1. Try modern Minecraft hashed assets (`assets/indexes/*.json` -> `assets/objects/xx/hash`)
    if indexes_dir.is_dir() && objects_dir.is_dir() {
        let mut index_files: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(&indexes_dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| {
                let p = e.path();
                let mt = e
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                (mt, p)
            })
            .filter(|(_, p)| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("json"))
            })
            .collect();
        index_files.sort_by(|a, b| b.0.cmp(&a.0));

        for (_, idx_path) in index_files {
            let Ok(raw) = std::fs::read_to_string(&idx_path) else {
                continue;
            };
            let Ok(root) = serde_json::from_str::<serde_json::Value>(&raw) else {
                continue;
            };
            let Some(objects) = root.get("objects").and_then(|v| v.as_object()) else {
                continue;
            };

            let mut copied = 0usize;
            for idx in 0..4 {
                let key = format!("minecraft/textures/gui/title/background/panorama_{idx}.png");
                let Some(hash) = objects
                    .get(&key)
                    .and_then(|v| v.get("hash"))
                    .and_then(|v| v.as_str())
                else {
                    continue;
                };
                if hash.len() < 4 {
                    continue;
                }
                let src = objects_dir.join(&hash[..2]).join(hash);
                if src
                    .metadata()
                    .map(|m| m.is_file() && m.len() > 1000)
                    .unwrap_or(false)
                {
                    let _ = std::fs::create_dir_all(ver_dir);
                    if std::fs::copy(&src, ver_dir.join(format!("panorama_{idx}.png"))).is_ok() {
                        copied += 1;
                    }
                }
            }
            if copied > 0 {
                return true;
            }
        }
    }

    // 2. Fallback: older Minecraft versions storing full panorama PNGs directly inside `<id>.jar`
    let jar_candidates: Vec<PathBuf> = std::fs::read_dir(instance_dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("jar"))
        })
        .collect();

    for jar_path in jar_candidates {
        let Ok(file) = std::fs::File::open(&jar_path) else {
            continue;
        };
        let Ok(mut archive) = zip::ZipArchive::new(file) else {
            continue;
        };
        let mut copied = 0usize;
        for idx in 0..4 {
            let entry_name = format!("assets/minecraft/textures/gui/title/background/panorama_{idx}.png");
            let Ok(mut entry) = archive.by_name(&entry_name) else {
                continue;
            };
            if entry.size() <= 1000 || entry.size() > MAX_OFFICIAL_BG_BYTES as u64 {
                continue;
            }
            let mut bytes = Vec::new();
            if entry.read_to_end(&mut bytes).is_ok() && bytes.len() > 1000 {
                let _ = std::fs::create_dir_all(ver_dir);
                if std::fs::write(ver_dir.join(format!("panorama_{idx}.png")), &bytes).is_ok() {
                    copied += 1;
                }
            }
        }
        if copied > 0 {
            return true;
        }
    }

    false
}

/// Resolves official Minecraft title-screen panoramas (`panorama_0..3.png`) for a given MC version:
/// 1) Persistent disk cache `cache/mc-panoramas/<mc_version>/`
/// 2) Local installed instance assets (`instances/<id>/assets/objects/...` or client JAR)
/// 3) Mojang official asset server (when online & not yet installed locally)
pub async fn sync_mc_version_panoramas(
    instance_id: &str,
    mc_version: &str,
    is_online: bool,
) -> Vec<McPanoramaItem> {
    let ver_trimmed = mc_version.trim();
    if ver_trimmed.is_empty() {
        return Vec::new();
    }

    let ver_dir = LauncherConfig::mc_panoramas_dir().join(sanitize_mc_version_dir(ver_trimmed));

    // 1. Disk cache hit
    let cached = list_cached_mc_panoramas_in(&ver_dir, ver_trimmed);
    if !cached.is_empty() {
        return cached;
    }

    // 2. Local installed instance extraction (zero network!)
    if !instance_id.trim().is_empty() {
        let inst_dir = LauncherConfig::instance_dir(&sanitize_instance_id(instance_id));
        if extract_panoramas_from_local_instance(&inst_dir, &ver_dir) {
            let extracted = list_cached_mc_panoramas_in(&ver_dir, ver_trimmed);
            if !extracted.is_empty() {
                return extracted;
            }
        }
    }

    // 3. Online Mojang asset fetch for uninstalled Minecraft versions
    if !is_online {
        return Vec::new();
    }

    let Ok(client) = reqwest::Client::builder()
        .user_agent("PumpkinLauncher/0.7.0")
        .timeout(Duration::from_secs(10))
        .build()
    else {
        return Vec::new();
    };

    let Ok(manifest_resp) = client.get(MOJANG_MANIFEST_URL).send().await else {
        return Vec::new();
    };
    let Ok(manifest_json) = manifest_resp.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let Some(version_url) = manifest_json
        .get("versions")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter()
                .find(|v| v.get("id").and_then(|id| id.as_str()) == Some(ver_trimmed))
        })
        .and_then(|v| v.get("url"))
        .and_then(|u| u.as_str())
    else {
        return Vec::new();
    };

    let Ok(ver_resp) = client.get(version_url).send().await else {
        return Vec::new();
    };
    let Ok(ver_json) = ver_resp.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let Some(asset_index_url) = ver_json
        .get("assetIndex")
        .and_then(|a| a.get("url"))
        .and_then(|u| u.as_str())
    else {
        return Vec::new();
    };

    let Ok(idx_resp) = client.get(asset_index_url).send().await else {
        return Vec::new();
    };
    let Ok(idx_json) = idx_resp.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let Some(objects) = idx_json.get("objects").and_then(|v| v.as_object()) else {
        return Vec::new();
    };

    let _ = std::fs::create_dir_all(&ver_dir);
    for idx in 0..4 {
        let key = format!("minecraft/textures/gui/title/background/panorama_{idx}.png");
        let Some(hash) = objects
            .get(&key)
            .and_then(|v| v.get("hash"))
            .and_then(|h| h.as_str())
        else {
            continue;
        };
        if hash.len() < 4 {
            continue;
        }
        let res_url = format!("{MOJANG_RESOURCES_BASE}/{}/{hash}", &hash[..2]);
        let Ok(img_resp) = client.get(&res_url).send().await else {
            continue;
        };
        if !img_resp.status().is_success() {
            continue;
        }
        let Ok(bytes) = img_resp.bytes().await else {
            continue;
        };
        if bytes.len() > 1000 && bytes.len() <= MAX_OFFICIAL_BG_BYTES {
            let _ = std::fs::write(ver_dir.join(format!("panorama_{idx}.png")), &bytes);
        }
    }

    list_cached_mc_panoramas_in(&ver_dir, ver_trimmed)
}

pub fn read_mc_panorama_data_url(mc_version: &str, filename: &str) -> anyhow::Result<String> {
    if !is_safe_filename(filename) {
        anyhow::bail!("Nama file panorama Minecraft tidak valid.");
    }
    let path = LauncherConfig::mc_panoramas_dir()
        .join(sanitize_mc_version_dir(mc_version))
        .join(filename);
    let bytes = std::fs::read(&path)?;
    if bytes.is_empty() {
        anyhow::bail!("File panorama Minecraft kosong.");
    }
    Ok(format!("data:image/png;base64,{}", encode_base64(&bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_roundtrip_and_stale_file_pruning() {
        let root = std::env::temp_dir().join(format!(
            "pumpkin_official_bg_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();

        std::fs::write(root.join("keep_123.png"), b"PNGDATA").unwrap();
        std::fs::write(root.join("stale_999.jpg"), b"OLD").unwrap();

        let items = vec![OfficialBackgroundItem {
            id: "1".into(),
            title: "Event Banner".into(),
            filename: "keep_123.png".into(),
            url: "https://pumpkincraft.net/bg.png".into(),
        }];
        save_cached_manifest_in(&root, &items).unwrap();

        assert!(root.join("keep_123.png").exists());
        assert!(!root.join("stale_999.jpg").exists());

        let loaded = load_cached_manifest_in(&root);
        assert_eq!(loaded, items);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn extract_mc_panoramas_from_local_hashed_assets() {
        let root = std::env::temp_dir().join(format!(
            "pumpkin_mc_panorama_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let inst_dir = root.join("inst");
        let indexes_dir = inst_dir.join("assets").join("indexes");
        let objects_dir = inst_dir.join("assets").join("objects");
        let ver_dir = root.join("cache").join("26.3");
        std::fs::create_dir_all(&indexes_dir).unwrap();
        std::fs::create_dir_all(objects_dir.join("aa")).unwrap();
        std::fs::create_dir_all(objects_dir.join("bb")).unwrap();

        let fake_png = vec![0x89u8; 2048];
        let hash0 = "aa11223344556677889900aabbccddeeff001122";
        let hash1 = "bb11223344556677889900aabbccddeeff001122";
        std::fs::write(objects_dir.join("aa").join(hash0), &fake_png).unwrap();
        std::fs::write(objects_dir.join("bb").join(hash1), &fake_png).unwrap();

        let index_json = serde_json::json!({
            "objects": {
                "minecraft/textures/gui/title/background/panorama_0.png": { "hash": hash0, "size": 2048 },
                "minecraft/textures/gui/title/background/panorama_1.png": { "hash": hash1, "size": 2048 }
            }
        });
        std::fs::write(indexes_dir.join("34.json"), index_json.to_string()).unwrap();

        assert!(extract_panoramas_from_local_instance(&inst_dir, &ver_dir));
        let items = list_cached_mc_panoramas_in(&ver_dir, "26.3");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].filename, "panorama_0.png");
        assert_eq!(items[1].filename, "panorama_1.png");

        let _ = std::fs::remove_dir_all(&root);
    }
}
