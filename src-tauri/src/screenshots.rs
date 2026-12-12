//! Per-instance Minecraft screenshot discovery, safe data-URL reading, and deletion.

use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::config::{Edition, InstanceProfile, LauncherConfig};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotEntry {
    pub instance_id: String,
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotGroup {
    pub instance_id: String,
    pub instance_name: String,
    pub edition: Edition,
    pub minecraft_version: String,
    pub is_default: bool,
    pub screenshots_dir: String,
    pub items: Vec<ScreenshotEntry>,
}

/// Scans `instances/<id>/screenshots/` for each instance (optionally filtered by edition),
/// grouping screenshots by instance with newest files first.
pub fn list_grouped_screenshots(
    instances: &[InstanceProfile],
    edition_filter: Option<Edition>,
) -> Vec<ScreenshotGroup> {
    let mut groups = Vec::new();
    for inst in instances {
        if let Some(ed) = edition_filter
            && inst.edition != ed
        {
            continue;
        }
        let dir = LauncherConfig::instance_screenshots_dir(&inst.id);
        let items = scan_screenshots_dir(&inst.id, &dir);
        groups.push(ScreenshotGroup {
            instance_id: inst.id.clone(),
            instance_name: inst.name.clone(),
            edition: inst.edition,
            minecraft_version: inst.minecraft_version.clone(),
            is_default: inst.is_default,
            screenshots_dir: dir.display().to_string(),
            items,
        });
    }
    groups
}

fn scan_screenshots_dir(instance_id: &str, dir: &Path) -> Vec<ScreenshotEntry> {
    if !dir.exists() {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().into_owned();
        if image_mime_for(&filename).is_none() {
            continue;
        }
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_ms = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        items.push(ScreenshotEntry {
            instance_id: instance_id.to_string(),
            filename,
            path: path.display().to_string(),
            size_bytes,
            modified_ms,
        });
    }
    // Newest screenshots first; tie-break by filename descending (Minecraft timestamp format).
    items.sort_by(|a, b| {
        b.modified_ms
            .cmp(&a.modified_ms)
            .then_with(|| b.filename.cmp(&a.filename))
    });
    items
}

pub fn read_screenshot_data_url(instance_id: &str, filename: &str) -> anyhow::Result<String> {
    validate_safe_filename(filename)?;
    let mime = image_mime_for(filename)
        .ok_or_else(|| anyhow::anyhow!("Format file gambar tidak didukung: {filename}"))?;
    let path = LauncherConfig::instance_screenshots_dir(instance_id).join(filename);
    if !path.is_file() {
        anyhow::bail!("Screenshot tidak ditemukan: {filename}");
    }
    let bytes = std::fs::read(&path)?;
    let encoded = encode_base64(&bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

pub fn delete_screenshot(instance_id: &str, filename: &str) -> anyhow::Result<()> {
    validate_safe_filename(filename)?;
    let path = LauncherConfig::instance_screenshots_dir(instance_id).join(filename);
    if path.is_file() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub fn screenshot_file_path(instance_id: &str, filename: &str) -> anyhow::Result<std::path::PathBuf> {
    validate_safe_filename(filename)?;
    let path = LauncherConfig::instance_screenshots_dir(instance_id).join(filename);
    if !path.is_file() {
        anyhow::bail!("Screenshot tidak ditemukan: {filename}");
    }
    Ok(path)
}

/// Saves a user-uploaded background image into `instances/<id>/backgrounds/` and returns `"local:<filename>"`.
pub fn save_instance_background(
    instance_id: &str,
    original_filename: &str,
    base64_data: &str,
) -> anyhow::Result<String> {
    let ext = Path::new(original_filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .filter(|e| matches!(e.as_str(), "png" | "jpg" | "jpeg" | "webp"))
        .ok_or_else(|| anyhow::anyhow!("Format gambar harus PNG, JPG, atau WEBP."))?;

    let stem_raw = Path::new(original_filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("bg");
    let stem: String = stem_raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(40)
        .collect();
    let stem = if stem.is_empty() { "bg".to_string() } else { stem };

    let dir = LauncherConfig::instance_backgrounds_dir(instance_id);
    std::fs::create_dir_all(&dir)?;

    let mut final_name = format!("{stem}.{ext}");
    let mut counter = 2usize;
    while dir.join(&final_name).exists() {
        final_name = format!("{stem}-{counter}.{ext}");
        counter += 1;
    }

    // Strip optional data URL prefix ("data:image/png;base64,")
    let raw_b64 = base64_data
        .split_once(',')
        .map(|(_, rhs)| rhs)
        .unwrap_or(base64_data);
    let bytes = decode_base64(raw_b64)?;
    if bytes.is_empty() {
        anyhow::bail!("Data gambar kosong.");
    }
    if bytes.len() > 20 * 1024 * 1024 {
        anyhow::bail!("Ukuran gambar maksimal 20 MB.");
    }

    std::fs::write(dir.join(&final_name), &bytes)?;
    Ok(format!("local:{final_name}"))
}

pub fn read_instance_background_data_url(
    instance_id: &str,
    filename: &str,
) -> anyhow::Result<String> {
    validate_safe_filename(filename)?;
    let mime = image_mime_for(filename)
        .ok_or_else(|| anyhow::anyhow!("Format file gambar tidak didukung: {filename}"))?;
    let path = LauncherConfig::instance_backgrounds_dir(instance_id).join(filename);
    if !path.is_file() {
        anyhow::bail!("Background tidak ditemukan: {filename}");
    }
    let bytes = std::fs::read(&path)?;
    let encoded = encode_base64(&bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

pub fn delete_instance_background_file(instance_id: &str, filename: &str) -> anyhow::Result<()> {
    validate_safe_filename(filename)?;
    let path = LauncherConfig::instance_backgrounds_dir(instance_id).join(filename);
    if path.is_file() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub(crate) fn decode_base64(input: &str) -> anyhow::Result<Vec<u8>> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in input.bytes() {
        if b.is_ascii_whitespace() || b == b'=' {
            continue;
        }
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => anyhow::bail!("Karakter base64 tidak valid"),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

fn image_mime_for(filename: &str) -> Option<&'static str> {
    let lower = filename.to_lowercase();
    if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".webp") {
        Some("image/webp")
    } else {
        None
    }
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

pub(crate) fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);

        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_base64_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn rejects_unsafe_screenshot_filenames() {
        assert!(validate_safe_filename("2026-12-10_12.30.00.png").is_ok());
        assert!(validate_safe_filename("../secret.png").is_err());
        assert!(validate_safe_filename("a\\b.png").is_err());
    }
}
