import { FolderOpen, Minus, Monitor, Plus, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AppPaths, DiscordRpcStatus, InstanceProfile, LauncherConfig } from "../types";

interface SettingsViewProps {
  config: LauncherConfig;
  activeInstance: InstanceProfile;
  discordRpcStatus: DiscordRpcStatus;
  onUpdateConfig: (patch: Partial<LauncherConfig>) => void;
  onChangeUiScale: (scale: number) => void;
  onResetConfig: () => void;
}

const SCALE_PRESETS = [0.75, 0.85, 0.9, 1.0, 1.1, 1.25, 1.5] as const;

export function SettingsView({
  config,
  activeInstance,
  discordRpcStatus,
  onUpdateConfig,
  onChangeUiScale,
  onResetConfig,
}: SettingsViewProps) {
  const [paths, setPaths] = useState<AppPaths | null>(null);
  const currentScale = Math.min(1.5, Math.max(0.75, config.ui_scale || 1.0));
  const scalePercent = Math.round(currentScale * 100);

  useEffect(() => {
    api
      .getPaths(activeInstance.id)
      .then(setPaths)
      .catch(() => {});
  }, [activeInstance.id]);

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-4">
      {/* Display & Native WebView UI Scaling */}
      <div className="mc-card p-5 space-y-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-orange-400 tracking-wider">
            <Monitor className="w-4 h-4" />
            <span>TAMPILAN &amp; UI SCALING</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 bg-[#141418] border border-orange-500/60 text-orange-300 text-[11px]">
              {scalePercent}%
            </span>
            <button
              type="button"
              disabled={scalePercent === 100}
              onClick={() => onChangeUiScale(1.0)}
              className="px-2.5 py-1 bg-[#26262c] hover:bg-[#32323a] border border-[#3e3e48] text-stone-200 text-[11px] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Reset 100%
            </button>
          </div>
        </div>

        <p className="text-stone-400 text-[11px] leading-relaxed">
          Sesuaikan skala antarmuka launcher agar nyaman di layar laptop kecil, monitor 1080p,
          maupun 2K/4K. Shortcut cepat: <code className="text-stone-200">Ctrl +</code> /{" "}
          <code className="text-stone-200">Ctrl -</code> /{" "}
          <code className="text-stone-200">Ctrl 0</code>.
        </p>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={scalePercent <= 75}
            onClick={() => onChangeUiScale(currentScale - 0.05)}
            aria-label="Perkecil skala UI"
            className="w-8 h-8 bg-[#18181d] hover:bg-[#26262e] border border-[#383844] text-stone-200 flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={75}
            max={150}
            step={5}
            value={scalePercent}
            onChange={(e) => onChangeUiScale(Number(e.target.value) / 100)}
            className="flex-1 accent-orange-500 cursor-pointer"
          />
          <button
            type="button"
            disabled={scalePercent >= 150}
            onClick={() => onChangeUiScale(currentScale + 0.05)}
            aria-label="Perbesar skala UI"
            className="w-8 h-8 bg-[#18181d] hover:bg-[#26262e] border border-[#383844] text-stone-200 flex items-center justify-center shrink-0 disabled:opacity-40 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SCALE_PRESETS.map((preset) => {
            const pct = Math.round(preset * 100);
            const active = Math.abs(currentScale - preset) < 0.01;
            return (
              <button
                key={pct}
                type="button"
                data-sfx="tab"
                onClick={() => onChangeUiScale(preset)}
                className={`px-2.5 py-1 text-[11px] border transition-colors ${
                  active
                    ? "bg-[#3a8626] border-[#6ace4a] text-white"
                    : "bg-[#16161b] hover:bg-[#25252d] border-[#353540] text-stone-300"
                }`}
              >
                {pct}%{pct === 100 ? " (Default)" : ""}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mc-card p-5 space-y-3 text-xs">
        <div className="text-orange-400 tracking-wider">GENERAL &amp; HEMAT RAM</div>
        <div className="flex flex-col gap-2.5">
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-stone-200">
            <input
              type="checkbox"
              checked={config.close_on_launch}
              onChange={(e) => onUpdateConfig({ close_on_launch: e.target.checked })}
              className="accent-orange-500"
            />
            <span>
              Tutup launcher otomatis saat Minecraft berjalan{" "}
              <span className="text-emerald-400">(Hemat 100% RAM WebView2 untuk game)</span>
            </span>
          </label>
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-stone-200">
            <input
              type="checkbox"
              disabled={config.close_on_launch}
              checked={config.minimize_on_launch}
              onChange={(e) => onUpdateConfig({ minimize_on_launch: e.target.checked })}
              className="accent-[#3a8626] disabled:opacity-40"
            />
            <span className={config.close_on_launch ? "text-stone-500" : ""}>
              Minimize jendela launcher otomatis saat Minecraft berjalan
            </span>
          </label>
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-stone-200">
            <input
              type="checkbox"
              checked={config.minimize_to_tray ?? true}
              onChange={(e) => onUpdateConfig({ minimize_to_tray: e.target.checked })}
              className="accent-orange-500"
            />
            <span>
              Sembunyikan ke System Tray saat game sedang berjalan{" "}
              <span className="text-stone-400">
                (muncul otomatis kembali saat keluar dari game; klik X saat idle langsung menutup launcher)
              </span>
            </span>
          </label>
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-stone-200">
            <input
              type="checkbox"
              checked={config.sound_effects ?? true}
              onChange={(e) => onUpdateConfig({ sound_effects: e.target.checked })}
              className="accent-[#3a8626]"
            />
            <span>Aktifkan efek suara pixel UI (8-bit Web Audio)</span>
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2.5 cursor-pointer text-stone-200">
              <input
                type="checkbox"
                checked={config.discord_rpc ?? true}
                onChange={(e) => onUpdateConfig({ discord_rpc: e.target.checked })}
                className="accent-indigo-500"
              />
              <span>Aktifkan Discord Rich Presence (launcher hingga in-game)</span>
            </label>
            <span
              className={`px-2 py-0.5 text-[10px] border ${
                discordRpcStatus === "connected"
                  ? "bg-emerald-950/70 border-emerald-600/70 text-emerald-300"
                  : discordRpcStatus === "waiting_for_discord"
                  ? "bg-amber-950/70 border-amber-600/70 text-amber-300"
                  : discordRpcStatus === "missing_app_id"
                  ? "bg-indigo-950/70 border-indigo-600/70 text-indigo-300"
                  : "bg-[#222229] border-[#3a3a45] text-stone-400"
              }`}
            >
              {discordRpcStatus === "connected"
                ? "Terhubung ke Discord"
                : discordRpcStatus === "waiting_for_discord"
                ? "Menunggu Discord Desktop..."
                : discordRpcStatus === "missing_app_id"
                ? "App ID belum diset di backend"
                : "Nonaktif"}
            </span>
          </div>
          {(config.discord_rpc ?? true) && config.close_on_launch && (
            <div className="text-[11px] text-amber-300/90 pl-6">
              ⚠ Mode "Tutup launcher otomatis" aktif — status Discord in-game akan berhenti saat
              launcher tertutup. Gunakan "Minimize jendela" agar status in-game tetap aktif di
              Discord.
            </div>
          )}
        </div>
      </div>

      <div className="mc-card p-5 space-y-3 text-xs">
        <div className="text-orange-400 tracking-wider">LOKASI DATA LAUNCHER</div>
        <div className="text-stone-300">
          Instance aktif: <span className="text-white">{activeInstance.name}</span>{" "}
          <span className="text-stone-500">({activeInstance.id})</span>
        </div>
        {paths && (
          <div className="space-y-1 text-stone-400 font-mono text-[11px] select-text">
            <div>Root Dir: {paths.root_dir}</div>
            <div>Instances Dir: {paths.instances_dir}</div>
            <div>Active Instance: {paths.game_dir}</div>
            <div>Active Mods Dir: {paths.mods_dir}</div>
            <div>Java Dir (Shared): {paths.java_dir}</div>
            <div>Config: {paths.config_path}</div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => api.openFolder("root")}
            className="px-3 py-1.5 bg-[#2a2a30] hover:bg-[#35353d] border border-[#3e3e48] inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Folder Launcher</span>
          </button>
          <button
            type="button"
            onClick={() => api.openFolder("instances")}
            className="px-3 py-1.5 bg-[#2a2a30] hover:bg-[#35353d] border border-[#3e3e48] inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
            <span>Folder Instances</span>
          </button>
          <button
            type="button"
            onClick={() => api.openFolder("instance", activeInstance.id)}
            className="px-3 py-1.5 bg-[#2a2a30] hover:bg-[#35353d] border border-[#3e3e48] inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Instance Aktif</span>
          </button>
          <button
            type="button"
            onClick={() => api.openFolder("mods", activeInstance.id)}
            className="px-3 py-1.5 bg-[#2a2a30] hover:bg-[#35353d] border border-[#3e3e48] inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
            <span>Mods Aktif</span>
          </button>
          <button
            type="button"
            onClick={() => api.openFolder("java")}
            className="px-3 py-1.5 bg-[#2a2a30] hover:bg-[#35353d] border border-[#3e3e48] inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Folder Java</span>
          </button>
          <button
            type="button"
            onClick={onResetConfig}
            className="ml-auto px-3 py-1.5 bg-[#2f1d1d] hover:bg-[#412525] border border-red-800/70 text-red-200 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Pengaturan</span>
          </button>
        </div>
      </div>
    </div>
  );
}
