# Pumpkin Launcher (Tauri v2 + React + Tailwind)

Launcher Minecraft native ringan dan **portabel (ala ATLauncher)** berbasis **Tauri v2 (Rust backend + WebView2 React/Tailwind UI)** dan **`lighty-launcher`** untuk komunitas **PumpkinCraft / SkyCore**.

## Fitur Utama
- **Official Minecraft Launcher + PumpkinCraft UI:** Sidebar navigasi, multi-background hero slideshow (Official PumpkinCraft Background dari web admin, upload kustom, atau panorama resmi Minecraft per versi), live server MOTD & daftar player online, serta bottom Play Dock dengan tombol 3D beveled **PLAY**.
- **Multi-Instance Independen (ala ATLauncher):**
  - Tab **Instances** untuk membuat, menduplikasi, pin, mengedit, mengelola mod, dan menghapus instance Minecraft secara terpisah (`instances/<id>/`).
  - Pengurutan otomatis berdasarkan **Pin** & **terakhir dimainkan**, serta ikon server otomatis (fallback ke ikon `unknown_server.png` khas Minecraft).
- **Mod Manager Per-Instance (Fabric & Modrinth):**
  - Preset **Default Mods** (*Sodium, Fabric API, Lithium, FerriteCore, ImmediatelyFast, Entity Culling, Mod Menu, Iris Shaders*) + browser **Modrinth** + toggle `.jar` ↔ `.jar.disabled`.
- **Dressing Room Multi-Akun (Cracked & Microsoft Premium) + Offline Mode:**
  - Preview karakter 3D `skinview3d` akurat, cache skin/cape persisten (`cache/skins/`) untuk tampilan offline & Singleplayer, serta deteksi koneksi otomatis.
- **Updates & Logs + Portable Self-Updater:**
  - Sinkronisasi Patch Notes & cek versi terbaru dari website admin (`/api/launcher/patch-notes`), cache offline (`cache/patch-notes/`), **1-klik Update & Restart** (dukungan `.zip`/`.exe` + verifikasi SHA-256), serta live console logs dengan filter level.
- **Discord Rich Presence & Single-Instance Lock:** Integrasi Discord IPC murni Rust dan pencegahan buka 2 window launcher bersamaan.
- **Portable Mode:** Menyimpan `configs/`, `instances/`, `jre/`, dan `cache/` sejajar dengan `PumpkinLauncher.exe`.

## Cara Build & Rilis
```powershell
cd d:\Project\skycore2\launcher
npm.cmd install
npm.cmd run build
cargo test --manifest-path src-tauri\Cargo.toml
cargo build --release --manifest-path src-tauri\Cargo.toml --features custom-protocol
```

Untuk rilis versi baru secara otomatis (bump versi, build frontend & release, buat ZIP portable, dan hitung SHA-256):
```powershell
powershell -ExecutionPolicy Bypass -File .\release.ps1 -Version 0.3.0
```
