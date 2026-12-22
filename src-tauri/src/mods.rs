//! Fabric Meta loader lookup, Modrinth search/compatibility checks, and local mods folder management.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;

const MOJANG_MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FABRIC_META_BASE: &str = "https://meta.fabricmc.net/v2/versions/loader";
const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const USER_AGENT: &str = "PumpkinLauncher/0.3.0 (https://pumpkinproject.my.id)";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FabricLoaderOption {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthSearchItem {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub author: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModCompatInfo {
    pub slug: String,
    pub compatible: bool,
    pub version_id: Option<String>,
    pub version_number: Option<String>,
    pub filename: Option<String>,
    pub icon_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthVersionItem {
    pub id: String,
    pub name: String,
    pub version_number: String,
    pub version_type: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub date_published: String,
    pub downloads: u64,
    pub filename: Option<String>,
    pub file_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledModFile {
    pub filename: String,
    pub enabled: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Deserialize)]
struct MojangVersionManifest {
    versions: Vec<MojangVersionEntry>,
}

#[derive(Debug, Deserialize)]
struct MojangVersionEntry {
    id: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Debug, Deserialize)]
struct FabricMetaEntry {
    loader: FabricLoaderMeta,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderMeta {
    version: String,
    stable: bool,
}

#[derive(Debug, Deserialize)]
struct ModrinthSearchResponse {
    hits: Vec<ModrinthSearchHitRaw>,
}

#[derive(Debug, Deserialize)]
struct ModrinthSearchHitRaw {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    icon_url: Option<String>,
    downloads: u64,
    author: String,
}

#[derive(Debug, Deserialize)]
struct ModrinthProjectSummaryRaw {
    #[serde(default)]
    id: String,
    #[serde(default)]
    slug: String,
    icon_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersionRaw {
    id: String,
    #[serde(default)]
    name: String,
    version_number: String,
    #[serde(default)]
    version_type: String,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    date_published: String,
    #[serde(default)]
    downloads: u64,
    files: Vec<ModrinthFileRaw>,
}

#[derive(Debug, Deserialize)]
struct ModrinthFileRaw {
    filename: String,
    #[serde(default)]
    primary: bool,
    #[serde(default)]
    size: u64,
}

fn http_client() -> anyhow::Result<Client> {
    Ok(Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(12))
        .build()?)
}

/// Fetches official Minecraft release versions from Mojang's version manifest (newest first).
pub async fn fetch_mojang_release_versions() -> anyhow::Result<Vec<String>> {
    let resp = http_client()?.get(MOJANG_MANIFEST_URL).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("Mojang Manifest HTTP {}", resp.status());
    }
    let manifest: MojangVersionManifest = resp.json().await?;
    let versions: Vec<String> = manifest
        .versions
        .into_iter()
        .filter(|v| v.kind == "release")
        .map(|v| v.id)
        .take(60)
        .collect();
    Ok(versions)
}

/// Fetches available Fabric Loader versions compatible with `mc_version` from meta.fabricmc.net.
pub async fn fetch_fabric_versions(mc_version: &str) -> anyhow::Result<Vec<FabricLoaderOption>> {
    let mc = mc_version.trim();
    if mc.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!("{FABRIC_META_BASE}/{mc}");
    let resp = http_client()?.get(&url).send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("Fabric Meta HTTP {}", resp.status());
    }
    let entries: Vec<FabricMetaEntry> = resp.json().await?;
    let mut out: Vec<FabricLoaderOption> = entries
        .into_iter()
        .map(|e| FabricLoaderOption {
            version: e.loader.version,
            stable: e.loader.stable,
        })
        .collect();
    out.sort_by(|a, b| b.stable.cmp(&a.stable));
    Ok(out)
}

/// Searches Modrinth for Fabric mods compatible with `mc_version`.
pub async fn search_modrinth_mods(
    query: &str,
    mc_version: &str,
    loader: &str,
) -> anyhow::Result<Vec<ModrinthSearchItem>> {
    let mc = mc_version.trim();
    let facets = if mc.is_empty() {
        format!("[[\"project_type:mod\"],[\"categories:{loader}\"]]")
    } else {
        format!("[[\"project_type:mod\"],[\"categories:{loader}\"],[\"versions:{mc}\"]]")
    };

    let resp = http_client()?
        .get(format!("{MODRINTH_API_BASE}/search"))
        .query(&[
            ("query", query.trim()),
            ("facets", facets.as_str()),
            ("limit", "24"),
            ("index", "downloads"),
        ])
        .send()
        .await?;

    if !resp.status().is_success() {
        anyhow::bail!("Modrinth search HTTP {}", resp.status());
    }

    let parsed: ModrinthSearchResponse = resp.json().await?;
    Ok(parsed
        .hits
        .into_iter()
        .map(|h| ModrinthSearchItem {
            project_id: h.project_id,
            slug: h.slug,
            title: h.title,
            description: h.description,
            icon_url: h.icon_url,
            downloads: h.downloads,
            author: h.author,
        })
        .collect())
}

/// Batch-fetches Modrinth project icon URLs for multiple slugs in a single API call.
async fn fetch_modrinth_project_icons(client: &Client, slugs: &[String]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    if slugs.is_empty() {
        return map;
    }
    let Ok(ids_json) = serde_json::to_string(slugs) else {
        return map;
    };
    let Ok(resp) = client
        .get(format!("{MODRINTH_API_BASE}/projects"))
        .query(&[("ids", ids_json.as_str())])
        .send()
        .await
    else {
        return map;
    };
    if !resp.status().is_success() {
        return map;
    }
    let Ok(projects) = resp.json::<Vec<ModrinthProjectSummaryRaw>>().await else {
        return map;
    };
    for p in projects {
        if let Some(icon) = p.icon_url.filter(|u| !u.trim().is_empty()) {
            if !p.slug.is_empty() {
                map.insert(p.slug.to_ascii_lowercase(), icon.clone());
            }
            if !p.id.is_empty() {
                map.insert(p.id.to_ascii_lowercase(), icon);
            }
        }
    }
    map
}

/// Fetches available Modrinth versions for a given project slug & loader (optionally filtered by MC version).
pub async fn fetch_modrinth_versions(
    slug: &str,
    mc_version: &str,
    loader: &str,
    filter_mc_version: bool,
) -> anyhow::Result<Vec<ModrinthVersionItem>> {
    let clean_slug = slug.trim();
    if clean_slug.is_empty() {
        return Ok(Vec::new());
    }
    let loaders_json = format!("[\"{loader}\"]");
    let mc = mc_version.trim();
    let versions_json = format!("[\"{mc}\"]");

    let url = format!("{MODRINTH_API_BASE}/project/{clean_slug}/version");
    let mut req = http_client()?.get(&url).query(&[("loaders", loaders_json.as_str())]);
    if filter_mc_version && !mc.is_empty() {
        req = req.query(&[("game_versions", versions_json.as_str())]);
    }
    let resp = req.send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("Modrinth versions HTTP {}", resp.status());
    }

    let raw: Vec<ModrinthVersionRaw> = resp.json().await?;
    Ok(raw
        .into_iter()
        .take(80)
        .map(|v| {
            let primary = v
                .files
                .iter()
                .find(|f| f.primary)
                .or_else(|| v.files.first());
            ModrinthVersionItem {
                id: v.id,
                name: if v.name.trim().is_empty() {
                    v.version_number.clone()
                } else {
                    v.name
                },
                version_number: v.version_number,
                version_type: if v.version_type.trim().is_empty() {
                    "release".to_string()
                } else {
                    v.version_type
                },
                game_versions: v.game_versions,
                loaders: v.loaders,
                date_published: v.date_published,
                downloads: v.downloads,
                filename: primary.map(|f| f.filename.clone()),
                file_size: primary.map(|f| f.size).unwrap_or(0),
            }
        })
        .collect())
}

/// Concurrently checks whether each Modrinth slug has a release matching `mc_version` + `loader`,
/// and batch-resolves project icons so every default & extra mod displays its official Modrinth icon.
pub async fn check_modrinth_compat(
    slugs: &[String],
    mc_version: &str,
    loader: &str,
) -> anyhow::Result<Vec<ModCompatInfo>> {
    let client = Arc::new(http_client()?);
    let sem = Arc::new(Semaphore::new(6));
    let loaders_json = format!("[\"{loader}\"]");
    let versions_json = format!("[\"{}\"]", mc_version.trim());

    let icons_client = Arc::clone(&client);
    let icons_slugs = slugs.to_vec();
    let icons_handle = tokio::spawn(async move {
        fetch_modrinth_project_icons(&icons_client, &icons_slugs).await
    });

    let mut handles = Vec::with_capacity(slugs.len());
    for slug in slugs.iter().cloned() {
        let client = Arc::clone(&client);
        let sem = Arc::clone(&sem);
        let loaders_json = loaders_json.clone();
        let versions_json = versions_json.clone();
        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire().await.ok();
            let url = format!("{MODRINTH_API_BASE}/project/{slug}/version");
            let res = client
                .get(&url)
                .query(&[
                    ("loaders", loaders_json.as_str()),
                    ("game_versions", versions_json.as_str()),
                ])
                .send()
                .await;

            match res {
                Ok(resp) if resp.status().is_success() => {
                    if let Ok(versions) = resp.json::<Vec<ModrinthVersionRaw>>().await
                        && let Some(first) = versions.into_iter().next()
                    {
                        let filename = first
                            .files
                            .iter()
                            .find(|f| f.primary)
                            .or_else(|| first.files.first())
                            .map(|f| f.filename.clone());
                        return ModCompatInfo {
                            slug,
                            compatible: true,
                            version_id: Some(first.id),
                            version_number: Some(first.version_number),
                            filename,
                            icon_url: None,
                        };
                    }
                    ModCompatInfo {
                        slug,
                        compatible: false,
                        version_id: None,
                        version_number: None,
                        filename: None,
                        icon_url: None,
                    }
                }
                _ => ModCompatInfo {
                    slug,
                    compatible: false,
                    version_id: None,
                    version_number: None,
                    filename: None,
                    icon_url: None,
                },
            }
        }));
    }

    let icons_map = icons_handle.await.unwrap_or_default();
    let mut out = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(mut info) = h.await {
            info.icon_url = icons_map.get(&info.slug.to_ascii_lowercase()).cloned();
            out.push(info);
        }
    }
    Ok(out)
}

/// Lists all `.jar` and `.jar.disabled` mods inside `<game_dir>/mods`.
pub fn list_installed_mods(mods_dir: &Path) -> anyhow::Result<Vec<InstalledModFile>> {
    if !mods_dir.exists() {
        return Ok(Vec::new());
    }
    let mut list = Vec::new();
    for entry in std::fs::read_dir(mods_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let enabled = if name.ends_with(".jar") {
            true
        } else if name.ends_with(".jar.disabled") {
            false
        } else {
            continue;
        };
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        list.push(InstalledModFile {
            filename: name,
            enabled,
            size_bytes,
        });
    }
    list.sort_by(|a, b| a.filename.to_lowercase().cmp(&b.filename.to_lowercase()));
    Ok(list)
}

/// Renames a local mod between `.jar` and `.jar.disabled` (ATLauncher style toggle).
pub fn toggle_installed_mod(
    mods_dir: &Path,
    filename: &str,
    enable: bool,
) -> anyhow::Result<String> {
    validate_safe_filename(filename)?;
    let src = mods_dir.join(filename);
    if !src.exists() {
        anyhow::bail!("File mod tidak ditemukan: {filename}");
    }

    let new_name = if enable {
        filename
            .strip_suffix(".disabled")
            .unwrap_or(filename)
            .to_string()
    } else if filename.ends_with(".jar") {
        format!("{filename}.disabled")
    } else {
        filename.to_string()
    };

    if new_name != filename {
        let dst = mods_dir.join(&new_name);
        std::fs::rename(src, dst)?;
    }
    Ok(new_name)
}

pub fn delete_installed_mod(mods_dir: &Path, filename: &str) -> anyhow::Result<()> {
    validate_safe_filename(filename)?;
    let path = mods_dir.join(filename);
    if path.exists() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Surgically removes exact stale `.jar` / `.jar.disabled` files belonging to a specific Modrinth
/// project when switching a mod's pinned version, without touching unrelated mods.
pub fn cleanup_mod_files(
    mods_dir: &Path,
    stale_filenames: &[String],
    keep_filename: Option<&str>,
) -> anyhow::Result<usize> {
    if !mods_dir.exists() {
        return Ok(0);
    }
    let keep_lower = keep_filename
        .map(|s| s.trim().strip_suffix(".disabled").unwrap_or(s.trim()).to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    let mut removed = 0usize;
    for raw in stale_filenames {
        let base = raw.trim().strip_suffix(".disabled").unwrap_or(raw.trim());
        if base.is_empty() || validate_safe_filename(base).is_err() {
            continue;
        }
        if keep_lower.as_deref() == Some(base.to_ascii_lowercase().as_str()) {
            continue;
        }
        for candidate in [base.to_string(), format!("{base}.disabled")] {
            let path = mods_dir.join(&candidate);
            if path.is_file() && std::fs::remove_file(&path).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

/// Disables any `.jar` on disk matching disabled default mod slugs (or re-enables `.jar.disabled`).
pub fn sync_mod_toggles_on_disk(
    mods_dir: &Path,
    enabled_slugs: &[String],
    disabled_slugs: &[String],
) -> anyhow::Result<()> {
    if !mods_dir.exists() {
        return Ok(());
    }
    for entry in std::fs::read_dir(mods_dir)? {
        let entry = entry?;
        if !entry.path().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();

        if lower.ends_with(".jar")
            && disabled_slugs
                .iter()
                .any(|slug| matches_mod_slug(&lower, slug))
        {
            let _ = toggle_installed_mod(mods_dir, &name, false);
        } else if lower.ends_with(".jar.disabled")
            && enabled_slugs
                .iter()
                .any(|slug| matches_mod_slug(&lower, slug))
        {
            let _ = toggle_installed_mod(mods_dir, &name, true);
        }
    }
    Ok(())
}

fn matches_mod_slug(filename_lower: &str, slug: &str) -> bool {
    let s = slug.to_lowercase();
    let s_compact = s.replace('-', "");
    filename_lower.starts_with(&format!("{s}-"))
        || filename_lower.starts_with(&format!("{s}_"))
        || filename_lower.starts_with(&format!("{s_compact}-"))
        || filename_lower.starts_with(&format!("{s_compact}_"))
        || filename_lower == format!("{s}.jar")
        || filename_lower == format!("{s}.jar.disabled")
}

fn validate_safe_filename(filename: &str) -> anyhow::Result<()> {
    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
    {
        anyhow::bail!("Nama file tidak valid");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleanup_mod_files_removes_only_exact_stale_versions() {
        let dir = std::env::temp_dir().join(format!(
            "pumpkin_mods_cleanup_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        std::fs::write(dir.join("sodium-fabric-0.6.13.jar"), b"old").unwrap();
        std::fs::write(dir.join("sodium-fabric-0.6.10.jar"), b"target").unwrap();
        std::fs::write(dir.join("sodium-extra-0.6.0.jar"), b"unrelated").unwrap();

        let removed = cleanup_mod_files(
            &dir,
            &[
                "sodium-fabric-0.6.13.jar".into(),
                "sodium-fabric-0.6.10.jar".into(),
            ],
            Some("sodium-fabric-0.6.10.jar"),
        )
        .unwrap();

        assert_eq!(removed, 1);
        assert!(!dir.join("sodium-fabric-0.6.13.jar").exists());
        assert!(dir.join("sodium-fabric-0.6.10.jar").exists());
        assert!(dir.join("sodium-extra-0.6.0.jar").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
