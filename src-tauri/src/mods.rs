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
    #[serde(default)]
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthSearchPage {
    pub hits: Vec<ModrinthSearchItem>,
    pub total_hits: u64,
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
    #[serde(default)]
    pub icon_data_url: Option<String>,
    #[serde(default)]
    pub mod_id: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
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
    #[serde(default)]
    total_hits: u64,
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
    #[serde(default)]
    display_categories: Vec<String>,
    #[serde(default)]
    categories: Vec<String>,
}

const LOADER_OR_PLATFORM_TAGS: &[&str] = &[
    "fabric",
    "forge",
    "neoforge",
    "quilt",
    "liteloader",
    "modloader",
    "rift",
    "datapack",
    "minecraft",
    "bukkit",
    "spigot",
    "paper",
    "purpur",
    "folia",
    "velocity",
    "bungeecord",
    "waterfall",
    "sponge",
    "risugami",
    "babric",
    "bta-babric",
    "java-agent",
    "legacy-fabric",
    "ornithe",
    "niloader",
];

fn format_category_label(raw: &str) -> String {
    raw.trim()
        .split(['-', '_'])
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn pick_primary_category(display_categories: &[String], all_categories: &[String]) -> Option<String> {
    let pick_from = |list: &[String]| {
        list.iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .find(|s| !s.is_empty() && !LOADER_OR_PLATFORM_TAGS.contains(&s.as_str()))
            .map(|s| format_category_label(&s))
    };
    pick_from(display_categories).or_else(|| pick_from(all_categories))
}

#[derive(Debug, Deserialize)]
struct ModrinthProjectSummaryRaw {
    #[serde(default)]
    id: String,
    #[serde(default)]
    slug: String,
    icon_url: Option<String>,
    #[serde(default)]
    categories: Vec<String>,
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

/// Searches Modrinth for mods compatible with `mc_version`, `loader`, and optional `category`, supporting `offset` pagination.
pub async fn search_modrinth_mods(
    query: &str,
    mc_version: &str,
    loader: &str,
    category: Option<&str>,
    offset: u32,
) -> anyhow::Result<ModrinthSearchPage> {
    let mc = mc_version.trim();
    let mut facet_parts = vec![
        "[\"project_type:mod\"]".to_string(),
        format!("[\"categories:{loader}\"]"),
    ];
    if let Some(cat) = category.map(str::trim).filter(|c| !c.is_empty() && *c != "all") {
        facet_parts.push(format!("[\"categories:{cat}\"]"));
    }
    if !mc.is_empty() {
        facet_parts.push(format!("[\"versions:{mc}\"]"));
    }
    let facets = format!("[{}]", facet_parts.join(","));
    let offset_str = offset.to_string();

    let resp = http_client()?
        .get(format!("{MODRINTH_API_BASE}/search"))
        .query(&[
            ("query", query.trim()),
            ("facets", facets.as_str()),
            ("limit", "24"),
            ("offset", offset_str.as_str()),
            ("index", "downloads"),
        ])
        .send()
        .await?;

    if !resp.status().is_success() {
        anyhow::bail!("Modrinth search HTTP {}", resp.status());
    }

    let parsed: ModrinthSearchResponse = resp.json().await?;
    let hits = parsed
        .hits
        .into_iter()
        .map(|h| {
            let category = pick_primary_category(&h.display_categories, &h.categories);
            ModrinthSearchItem {
                project_id: h.project_id,
                slug: h.slug,
                title: h.title,
                description: h.description,
                icon_url: h.icon_url,
                downloads: h.downloads,
                author: h.author,
                category,
            }
        })
        .collect();
    Ok(ModrinthSearchPage {
        hits,
        total_hits: parsed.total_hits,
    })
}

/// Batch-fetches primary Modrinth category labels for a list of project slugs via `/v2/projects?ids=[...]`.
pub async fn fetch_modrinth_categories(slugs: &[String]) -> anyhow::Result<HashMap<String, String>> {
    let clean: Vec<String> = slugs
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if clean.is_empty() {
        return Ok(HashMap::new());
    }
    let client = http_client()?;
    let mut map = HashMap::new();
    for chunk in clean.chunks(50) {
        let ids_json = serde_json::to_string(chunk)?;
        let resp = client
            .get(format!("{MODRINTH_API_BASE}/projects"))
            .query(&[("ids", ids_json.as_str())])
            .send()
            .await?;
        if !resp.status().is_success() {
            anyhow::bail!("Modrinth projects HTTP {}", resp.status());
        }
        let items: Vec<ModrinthProjectSummaryRaw> = resp.json().await?;
        for item in items {
            if let Some(cat) = pick_primary_category(&[], &item.categories)
                && !item.slug.is_empty()
            {
                map.insert(item.slug, cat);
            }
        }
    }
    Ok(map)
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

#[derive(Default)]
struct JarMetadata {
    icon_data_url: Option<String>,
    mod_id: Option<String>,
    version: Option<String>,
}

/// Extracts embedded icon, mod id, and version from a `.jar` (or `.jar.disabled`) archive in a single pass.
fn extract_jar_metadata(jar_path: &Path) -> JarMetadata {
    use std::io::Read;
    let mut meta = JarMetadata::default();
    let Ok(file) = std::fs::File::open(jar_path) else {
        return meta;
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return meta;
    };

    let mut icon_path: Option<String> = None;

    // 1. Try Fabric: `fabric.mod.json` -> id, version, icon
    if let Ok(f) = archive.by_name("fabric.mod.json") {
        let mut raw = String::new();
        if f.take(64 * 1024).read_to_string(&mut raw).is_ok()
            && let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw)
        {
            if let Some(id) = val.get("id").and_then(|v| v.as_str()).map(str::trim)
                && !id.is_empty()
            {
                meta.mod_id = Some(id.to_string());
            }
            if let Some(ver) = val.get("version").and_then(|v| v.as_str()).map(str::trim)
                && !ver.is_empty()
                && !ver.contains("${")
            {
                meta.version = Some(ver.to_string());
            }
            if let Some(s) = val.get("icon").and_then(|v| v.as_str()) {
                icon_path = Some(s.to_string());
            } else if let Some(obj) = val.get("icon").and_then(|v| v.as_object()) {
                icon_path = obj
                    .values()
                    .filter_map(|v| v.as_str())
                    .next()
                    .map(|s| s.to_string());
            }
        }
    }

    // 2. Try Quilt: `quilt.mod.json` -> quilt_loader.{id, version, metadata.icon}
    if (icon_path.is_none() || meta.mod_id.is_none() || meta.version.is_none())
        && let Ok(f) = archive.by_name("quilt.mod.json")
    {
        let mut raw = String::new();
        if f.take(64 * 1024).read_to_string(&mut raw).is_ok()
            && let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw)
        {
            if meta.mod_id.is_none()
                && let Some(id) = val
                    .pointer("/quilt_loader/id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                && !id.is_empty()
            {
                meta.mod_id = Some(id.to_string());
            }
            if meta.version.is_none()
                && let Some(ver) = val
                    .pointer("/quilt_loader/version")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                && !ver.is_empty()
                && !ver.contains("${")
            {
                meta.version = Some(ver.to_string());
            }
            if icon_path.is_none() {
                let icon_val = val.pointer("/quilt_loader/metadata/icon");
                if let Some(s) = icon_val.and_then(|v| v.as_str()) {
                    icon_path = Some(s.to_string());
                } else if let Some(obj) = icon_val.and_then(|v| v.as_object()) {
                    icon_path = obj
                        .values()
                        .filter_map(|v| v.as_str())
                        .next()
                        .map(|s| s.to_string());
                }
            }
        }
    }

    // 3. Try Forge / NeoForge: `META-INF/neoforge.mods.toml` or `META-INF/mods.toml`
    if icon_path.is_none() || meta.mod_id.is_none() || meta.version.is_none() {
        for toml_name in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
            if let Ok(f) = archive.by_name(toml_name) {
                let mut raw = String::new();
                if f.take(64 * 1024).read_to_string(&mut raw).is_ok() {
                    for line in raw.lines() {
                        let trimmed = line.trim();
                        if let Some((lhs, rhs)) = trimmed.split_once('=') {
                            let key = lhs.trim();
                            let cleaned = rhs.trim().trim_matches('"').trim_matches('\'');
                            if cleaned.is_empty() {
                                continue;
                            }
                            if key == "logoFile" && icon_path.is_none() {
                                icon_path = Some(cleaned.to_string());
                            } else if key == "modId" && meta.mod_id.is_none() {
                                meta.mod_id = Some(cleaned.to_string());
                            } else if key == "version"
                                && meta.version.is_none()
                                && !cleaned.contains("${")
                            {
                                meta.version = Some(cleaned.to_string());
                            }
                        }
                    }
                }
                if icon_path.is_some() && meta.mod_id.is_some() && meta.version.is_some() {
                    break;
                }
            }
        }
    }

    if let Some(raw_path) = icon_path {
        let candidate = raw_path.trim_start_matches('/').to_string();
        if !candidate.is_empty()
            && let Ok(mut img_entry) = archive.by_name(&candidate)
            && img_entry.size() <= 256 * 1024
        {
            let mut bytes = Vec::with_capacity(img_entry.size() as usize);
            if img_entry.read_to_end(&mut bytes).is_ok() {
                let mime = if candidate.to_ascii_lowercase().ends_with(".webp") {
                    "image/webp"
                } else if candidate.to_ascii_lowercase().ends_with(".jpg")
                    || candidate.to_ascii_lowercase().ends_with(".jpeg")
                {
                    "image/jpeg"
                } else {
                    "image/png"
                };
                meta.icon_data_url = Some(format!(
                    "data:{mime};base64,{}",
                    crate::screenshots::encode_base64(&bytes)
                ));
            }
        }
    }

    meta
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
        let meta = extract_jar_metadata(&path);
        list.push(InstalledModFile {
            filename: name,
            enabled,
            size_bytes,
            icon_data_url: meta.icon_data_url,
            mod_id: meta.mod_id,
            version: meta.version,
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
