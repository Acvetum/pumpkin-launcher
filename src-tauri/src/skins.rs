//! Persistent local Mojang skin/cape disk cache (`cache/skins/`) and automatic
//! offline Singleplayer Resource Pack generator (`PumpkinSkinCache.zip`).

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;

use crate::backend::MinecraftTextures;
use crate::config::LauncherConfig;
use crate::screenshots::encode_base64;

pub const OFFLINE_SKIN_PACK_FILENAME: &str = "PumpkinSkinCache.zip";
const OPTIONS_PACK_ENTRY: &str = "file/PumpkinSkinCache.zip";

const DEFAULT_SKIN_NAMES: &[&str] = &[
    "alex", "ari", "efe", "kai", "makena", "noor", "steve", "sunny", "zuri",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SkinCacheMeta {
    username: String,
    is_slim: bool,
    cached_at_ms: u64,
}

fn sanitize_username_key(username: &str) -> Option<String> {
    let trimmed = username.trim();
    if trimmed.is_empty() || !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(trimmed.to_ascii_lowercase())
}

fn cache_paths_in(base_dir: &Path, key: &str) -> (PathBuf, PathBuf, PathBuf) {
    (
        base_dir.join(format!("{key}.skin.png")),
        base_dir.join(format!("{key}.cape.png")),
        base_dir.join(format!("{key}.json")),
    )
}

pub fn load_cached_textures(username: &str) -> Option<MinecraftTextures> {
    load_cached_textures_in(&LauncherConfig::skins_cache_dir(), username)
}

pub fn load_cached_textures_in(base_dir: &Path, username: &str) -> Option<MinecraftTextures> {
    let key = sanitize_username_key(username)?;
    let (skin_path, cape_path, meta_path) = cache_paths_in(base_dir, &key);
    let skin_bytes = std::fs::read(&skin_path).ok()?;
    if skin_bytes.is_empty() {
        return None;
    }

    let meta = std::fs::read_to_string(&meta_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<SkinCacheMeta>(&raw).ok());

    let cape_data_url = std::fs::read(&cape_path)
        .ok()
        .filter(|b| !b.is_empty())
        .map(|b| format!("data:image/png;base64,{}", encode_base64(&b)));

    Some(MinecraftTextures {
        username: meta
            .as_ref()
            .map(|m| m.username.clone())
            .unwrap_or_else(|| username.trim().to_string()),
        skin_data_url: Some(format!(
            "data:image/png;base64,{}",
            encode_base64(&skin_bytes)
        )),
        cape_data_url,
        is_slim: meta.map(|m| m.is_slim).unwrap_or(false),
    })
}

pub fn save_cached_textures(
    username: &str,
    skin_png: Option<&[u8]>,
    cape_png: Option<&[u8]>,
    is_slim: bool,
) -> std::io::Result<()> {
    save_cached_textures_in(
        &LauncherConfig::skins_cache_dir(),
        username,
        skin_png,
        cape_png,
        is_slim,
    )
}

pub fn save_cached_textures_in(
    base_dir: &Path,
    username: &str,
    skin_png: Option<&[u8]>,
    cape_png: Option<&[u8]>,
    is_slim: bool,
) -> std::io::Result<()> {
    let Some(key) = sanitize_username_key(username) else {
        return Ok(());
    };
    let Some(skin_bytes) = skin_png.filter(|b| !b.is_empty()) else {
        return Ok(());
    };

    std::fs::create_dir_all(base_dir)?;
    let (skin_path, cape_path, meta_path) = cache_paths_in(base_dir, &key);
    std::fs::write(&skin_path, skin_bytes)?;

    if let Some(cape_bytes) = cape_png.filter(|b| !b.is_empty()) {
        std::fs::write(&cape_path, cape_bytes)?;
    } else if cape_path.exists() {
        let _ = std::fs::remove_file(&cape_path);
    }

    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let meta = SkinCacheMeta {
        username: username.trim().to_string(),
        is_slim,
        cached_at_ms: now_ms,
    };
    let meta_json = serde_json::to_string_pretty(&meta).map_err(std::io::Error::other)?;
    std::fs::write(&meta_path, meta_json)?;
    Ok(())
}

/// Synchronizes `instances/<id>/resourcepacks/PumpkinSkinCache.zip` and `options.txt`.
/// - When `enable == true` and a cached Mojang skin exists on disk: writes the pack replacing
///   default offline skins (`wide/*`, `slim/*`, legacy `steve.png`/`alex.png`) and enables it
///   in `options.txt`.
/// - When `enable == false` (e.g. Online Multiplayer): removes `file/PumpkinSkinCache.zip`
///   from `options.txt` so other players' default skins are never overridden.
pub fn sync_offline_skin_resource_pack(
    instance_dir: &Path,
    username: &str,
    enable: bool,
) -> std::io::Result<bool> {
    sync_offline_skin_resource_pack_in(
        &LauncherConfig::skins_cache_dir(),
        instance_dir,
        username,
        enable,
    )
}

pub fn sync_offline_skin_resource_pack_in(
    skins_base_dir: &Path,
    instance_dir: &Path,
    username: &str,
    enable: bool,
) -> std::io::Result<bool> {
    if !enable {
        update_options_resource_packs(instance_dir, false)?;
        return Ok(false);
    }

    let Some(key) = sanitize_username_key(username) else {
        update_options_resource_packs(instance_dir, false)?;
        return Ok(false);
    };
    let (skin_path, _, _) = cache_paths_in(skins_base_dir, &key);
    let Ok(skin_bytes) = std::fs::read(&skin_path) else {
        update_options_resource_packs(instance_dir, false)?;
        return Ok(false);
    };
    if skin_bytes.is_empty() {
        update_options_resource_packs(instance_dir, false)?;
        return Ok(false);
    }

    let rp_dir = instance_dir.join("resourcepacks");
    std::fs::create_dir_all(&rp_dir)?;
    let zip_path = rp_dir.join(OFFLINE_SKIN_PACK_FILENAME);
    write_skin_resource_pack_zip(&zip_path, &skin_bytes, username.trim())?;
    update_options_resource_packs(instance_dir, true)?;
    Ok(true)
}

fn write_skin_resource_pack_zip(
    zip_path: &Path,
    skin_png: &[u8],
    username: &str,
) -> std::io::Result<()> {
    let file = std::fs::File::create(zip_path)?;
    let mut writer = zip::ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    let mcmeta = serde_json::json!({
        "pack": {
            "pack_format": 34,
            "supported_formats": [1, 999],
            "min_format": 1,
            "max_format": 999,
            "description": format!("Pumpkin Launcher Offline Skin ({username})")
        }
    });
    let mcmeta_bytes = serde_json::to_vec_pretty(&mcmeta).map_err(std::io::Error::other)?;
    writer
        .start_file("pack.mcmeta", opts)
        .map_err(std::io::Error::other)?;
    writer.write_all(&mcmeta_bytes)?;

    for folder in ["wide", "slim"] {
        for name in DEFAULT_SKIN_NAMES {
            let entry = format!("assets/minecraft/textures/entity/player/{folder}/{name}.png");
            writer
                .start_file(entry, opts)
                .map_err(std::io::Error::other)?;
            writer.write_all(skin_png)?;
        }
    }

    // Legacy MC (< 1.19.3) default player textures
    for legacy in [
        "assets/minecraft/textures/entity/steve.png",
        "assets/minecraft/textures/entity/alex.png",
    ] {
        writer
            .start_file(legacy, opts)
            .map_err(std::io::Error::other)?;
        writer.write_all(skin_png)?;
    }

    writer.finish().map_err(std::io::Error::other)?;
    Ok(())
}

fn update_options_resource_packs(instance_dir: &Path, enable: bool) -> std::io::Result<()> {
    let options_path = instance_dir.join("options.txt");
    if !options_path.exists() {
        if !enable {
            return Ok(());
        }
        std::fs::create_dir_all(instance_dir)?;
        let initial = format!("resourcePacks:[\"vanilla\",\"{OPTIONS_PACK_ENTRY}\"]\n");
        return std::fs::write(&options_path, initial);
    }

    let raw = std::fs::read_to_string(&options_path)?;
    let mut lines: Vec<String> = raw.lines().map(|l| l.to_string()).collect();
    let mut found_rp = false;
    let mut changed = false;

    for line in &mut lines {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found_rp = true;
            let mut list: Vec<String> = serde_json::from_str(rest.trim())
                .unwrap_or_else(|_| vec!["vanilla".to_string()]);
            let had_entry = list.iter().any(|p| p == OPTIONS_PACK_ENTRY);
            if enable && !had_entry {
                list.push(OPTIONS_PACK_ENTRY.to_string());
                changed = true;
            } else if !enable && had_entry {
                list.retain(|p| p != OPTIONS_PACK_ENTRY);
                changed = true;
            }
            if changed {
                let encoded = serde_json::to_string(&list).map_err(std::io::Error::other)?;
                *line = format!("resourcePacks:{encoded}");
            }
        } else if let Some(rest) = line.strip_prefix("incompatibleResourcePacks:") {
            // Ensure our pack isn't stuck in incompatibleResourcePacks when switching MC versions.
            if let Ok(mut list) = serde_json::from_str::<Vec<String>>(rest.trim())
                && list.iter().any(|p| p == OPTIONS_PACK_ENTRY)
            {
                list.retain(|p| p != OPTIONS_PACK_ENTRY);
                let encoded = serde_json::to_string(&list).map_err(std::io::Error::other)?;
                *line = format!("incompatibleResourcePacks:{encoded}");
                changed = true;
            }
        }
    }

    if !found_rp && enable {
        lines.push(format!(
            "resourcePacks:[\"vanilla\",\"{OPTIONS_PACK_ENTRY}\"]"
        ));
        changed = true;
    }

    if changed {
        let mut out = lines.join("\n");
        out.push('\n');
        std::fs::write(&options_path, out)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disk_skin_cache_roundtrip_and_resource_pack_toggle() {
        let root = std::env::temp_dir().join(format!(
            "pumpkin_skin_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let skins_dir = root.join("cache").join("skins");
        let inst_dir = root.join("instances").join("test");
        std::fs::create_dir_all(&inst_dir).unwrap();

        let fake_skin = b"\x89PNG\r\n\x1a\nFAKE_SKIN_DATA";
        let fake_cape = b"\x89PNG\r\n\x1a\nFAKE_CAPE_DATA";
        save_cached_textures_in(&skins_dir, "LowScarlet", Some(fake_skin), Some(fake_cape), true)
            .unwrap();

        let loaded = load_cached_textures_in(&skins_dir, "lowscarlet").expect("cached textures");
        assert_eq!(loaded.username, "LowScarlet");
        assert!(loaded.is_slim);
        assert!(loaded.skin_data_url.as_deref().unwrap().starts_with("data:image/png;base64,"));
        assert!(loaded.cape_data_url.as_deref().unwrap().starts_with("data:image/png;base64,"));

        // Pre-populate options.txt with a user pack to confirm preservation
        std::fs::write(
            inst_dir.join("options.txt"),
            "fov:0.0\nresourcePacks:[\"vanilla\",\"file/MyShaderPack.zip\"]\n",
        )
        .unwrap();

        let enabled = sync_offline_skin_resource_pack_in(&skins_dir, &inst_dir, "LowScarlet", true)
            .unwrap();
        assert!(enabled);
        assert!(inst_dir.join("resourcepacks").join(OFFLINE_SKIN_PACK_FILENAME).exists());
        let opts_on = std::fs::read_to_string(inst_dir.join("options.txt")).unwrap();
        assert!(opts_on.contains("file/MyShaderPack.zip"));
        assert!(opts_on.contains(OPTIONS_PACK_ENTRY));

        // Disabling (e.g. online multiplayer) removes only our skin pack
        let disabled =
            sync_offline_skin_resource_pack_in(&skins_dir, &inst_dir, "LowScarlet", false).unwrap();
        assert!(!disabled);
        let opts_off = std::fs::read_to_string(inst_dir.join("options.txt")).unwrap();
        assert!(opts_off.contains("file/MyShaderPack.zip"));
        assert!(!opts_off.contains(OPTIONS_PACK_ENTRY));

        let _ = std::fs::remove_dir_all(&root);
    }
}
