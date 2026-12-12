import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FolderOpen,
  Layers,
  Package,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  WifiOff,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type {
  FabricLoaderOption,
  InstalledModFile,
  InstanceProfile,
  LauncherConfig,
  ModCompatInfo,
  ModToggleItem,
  ModrinthSearchItem,
} from "../types";

interface ModsViewProps {
  config: LauncherConfig;
  instance: InstanceProfile;
  isOnline: boolean;
  isInstalled: boolean;
  onSelectInstance: (id: string) => void;
  onUpdateInstance: (id: string, patch: Partial<InstanceProfile>) => void;
  onBack: () => void;
  onLaunchInstance?: (id: string) => void;
}

type ModsSubTab = "recommended" | "browse" | "installed";

export function ModsView({
  config,
  instance,
  isOnline,
  isInstalled,
  onSelectInstance,
  onUpdateInstance,
  onBack,
  onLaunchInstance,
}: ModsViewProps) {
  const [subTab, setSubTab] = useState<ModsSubTab>("recommended");
  const [fabricVersions, setFabricVersions] = useState<FabricLoaderOption[]>([]);
  const [fabricLoading, setFabricLoading] = useState(false);
  const [fabricError, setFabricError] = useState<string | null>(null);

  const [compatMap, setCompatMap] = useState<Record<string, ModCompatInfo>>({});
  const [compatLoading, setCompatLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ModrinthSearchItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [installedFiles, setInstalledFiles] = useState<InstalledModFile[]>([]);

  const loadFabricVersions = async () => {
    setFabricLoading(true);
    setFabricError(null);
    try {
      const list = await api.fetchFabricLoaderVersions(instance.minecraft_version);
      setFabricVersions(list);
      if (list.length === 0) {
        setFabricError(`Belum ada rilis Fabric Loader untuk MC ${instance.minecraft_version}.`);
      }
    } catch (err) {
      setFabricError(String(err));
    } finally {
      setFabricLoading(false);
    }
  };

  const refreshInstalled = async () => {
    try {
      const files = await api.listInstalledMods(instance.id);
      setInstalledFiles(files);
    } catch {
      setInstalledFiles([]);
    }
  };

  const checkCompatibility = async () => {
    setCompatLoading(true);
    try {
      const slugs = [
        ...instance.default_mods.map((m) => m.slug),
        ...instance.extra_modrinth_mods.map((m) => m.slug),
      ];
      const results = await api.checkModsCompat(slugs, instance.minecraft_version);
      const next: Record<string, ModCompatInfo> = {};
      for (const item of results) {
        next[item.slug] = item;
      }
      setCompatMap(next);
    } finally {
      setCompatLoading(false);
    }
  };

  const runSearch = async (queryOverride?: string) => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const hits = await api.searchModrinth(
        queryOverride ?? searchQuery,
        instance.minecraft_version
      );
      setSearchResults(hits);
    } catch (err) {
      setSearchError(String(err));
    } finally {
      setSearchLoading(false);
    }
  };

  // Reload per-instance state whenever selected instance or its MC version changes.
  useEffect(() => {
    setCompatMap({});
    setSearchResults([]);
    if (isOnline) {
      loadFabricVersions();
    } else {
      setFabricError(null);
    }
    refreshInstalled();
  }, [instance.id, instance.minecraft_version, isOnline]);

  useEffect(() => {
    if (!isOnline && subTab === "browse") {
      setSubTab("installed");
      return;
    }
    if (subTab === "browse" && isOnline && searchResults.length === 0) {
      runSearch("");
    } else if (subTab === "installed") {
      refreshInstalled();
    }
  }, [subTab, instance.id, isOnline]);

  const toggleDefaultMod = (slug: string) => {
    const updated = instance.default_mods.map((m) =>
      m.slug === slug ? { ...m, enabled: !m.enabled } : m
    );
    onUpdateInstance(instance.id, { default_mods: updated });
  };

  const enableAllRecommended = () => {
    const updated = instance.default_mods.map((m) => ({ ...m, enabled: true }));
    onUpdateInstance(instance.id, { default_mods: updated });
  };

  const isModTracked = (slug: string) =>
    instance.default_mods.some((m) => m.slug === slug) ||
    instance.extra_modrinth_mods.some((m) => m.slug === slug);

  const addExtraMod = (hit: ModrinthSearchItem) => {
    if (isModTracked(hit.slug)) return;
    const item: ModToggleItem = {
      slug: hit.slug,
      name: hit.title,
      description: hit.description,
      category: "Modrinth",
      enabled: true,
    };
    onUpdateInstance(instance.id, {
      extra_modrinth_mods: [...instance.extra_modrinth_mods, item],
    });
  };

  const toggleExtraMod = (slug: string) => {
    const updated = instance.extra_modrinth_mods.map((m) =>
      m.slug === slug ? { ...m, enabled: !m.enabled } : m
    );
    onUpdateInstance(instance.id, { extra_modrinth_mods: updated });
  };

  const removeExtraMod = (slug: string) => {
    onUpdateInstance(instance.id, {
      extra_modrinth_mods: instance.extra_modrinth_mods.filter((m) => m.slug !== slug),
    });
  };

  const toggleDiskFile = async (filename: string, enable: boolean) => {
    const updated = await api.toggleInstalledMod(instance.id, filename, enable);
    setInstalledFiles(updated);
  };

  const deleteDiskFile = async (filename: string) => {
    const updated = await api.deleteInstalledMod(instance.id, filename);
    setInstalledFiles(updated);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-4">
      {/* Per-Instance Editor Header (Embedded Inside Instances Menu) */}
      <div className="mc-card p-3.5 border-l-[3px] border-l-orange-500 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 bg-[#2a2a32] hover:bg-[#363640] border border-[#444450] text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Instances</span>
          </button>
          <span className="text-stone-600">|</span>
          <Layers className="w-4 h-4 text-orange-400" />
          <span className="text-stone-400">EDIT MODS:</span>
          <select
            value={instance.id}
            onChange={(e) => onSelectInstance(e.target.value)}
            className="bg-[#141417] border border-[#3c3c45] px-3 py-1.5 text-white outline-none focus:border-[#46a832]"
          >
            {config.instances
              .filter((inst) => inst.edition === "Java")
              .map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name} (MC {inst.minecraft_version} • {inst.loader_mode})
                </option>
              ))}
          </select>
          <span className="text-[11px] text-stone-500 font-mono">
            instances/{instance.id}/mods/
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => api.openFolder("mods", instance.id)}
            className="px-3 py-1.5 text-xs bg-[#26262c] hover:bg-[#32323a] border border-[#3f3f48] text-stone-100 inline-flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
            <span>Buka Folder mods/</span>
          </button>
          {onLaunchInstance && (
            <button
              type="button"
              data-sfx="play"
              disabled={!isOnline && !isInstalled}
              title={
                !isOnline && !isInstalled
                  ? "Mode Offline: butuh internet untuk mengunduh instance ini pertama kali"
                  : undefined
              }
              onClick={() => onLaunchInstance(instance.id)}
              className="mc-small-green-btn px-3.5 py-1.5 text-xs text-white inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{!isOnline ? "Play Offline" : "Play Instance"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Loader & Fabric Control Card (Scoped to Selected Instance) */}
      <div className="mc-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-stone-400">MOD LOADER:</span>
          <div className="inline-flex border border-[#3a3a42] bg-[#151518]">
            {(["Fabric", "Vanilla"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateInstance(instance.id, { loader_mode: mode })}
                className={`px-3.5 py-1.5 text-xs transition-colors ${
                  instance.loader_mode === mode
                    ? "bg-[#3a8626] text-white"
                    : "text-stone-300 hover:bg-[#26262c]"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {instance.loader_mode === "Fabric" && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-stone-400">Fabric Loader:</span>
              <select
                value={instance.fabric_loader_version}
                onChange={(e) =>
                  onUpdateInstance(instance.id, { fabric_loader_version: e.target.value })
                }
                className="bg-[#151518] border border-[#3a3a42] px-2.5 py-1.5 text-xs text-stone-100 outline-none"
              >
                <option value="">Auto (Latest Stable)</option>
                {fabricVersions.map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.version} {v.stable ? "(Stable)" : "(Beta)"}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={loadFabricVersions}
                disabled={fabricLoading || !isOnline}
                className="p-1.5 bg-[#26262c] hover:bg-[#32323a] border border-[#3d3d45] text-stone-200 disabled:opacity-40"
                title={
                  isOnline
                    ? "Refresh daftar Fabric Loader"
                    : "Butuh internet untuk memuat daftar Fabric Loader"
                }
              >
                <RefreshCw className={`w-3.5 h-3.5 ${fabricLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={checkCompatibility}
          disabled={compatLoading || !isOnline}
          title={
            isOnline ? undefined : "Butuh internet untuk cek kompatibilitas Modrinth"
          }
          className="px-3 py-1.5 text-xs bg-[#26262c] hover:bg-[#32323a] border border-[#3f3f48] text-stone-100 inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${compatLoading ? "animate-spin" : ""}`} />
          <span>Cek Kompatibilitas MC {instance.minecraft_version}</span>
        </button>
      </div>

      {!isOnline && (
        <div className="bg-red-950/60 border border-red-700/70 px-4 py-2.5 text-xs text-red-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <b>Mode Offline:</b> Pencarian Modrinth &amp; cek kompatibilitas dinonaktifkan. Kamu
            tetap bisa mengaktifkan, menonaktifkan, atau menghapus file mod lokal di tab{" "}
            <b>File di mods/</b>.
          </span>
        </div>
      )}

      {fabricError && instance.loader_mode === "Fabric" && (
        <div className="bg-amber-950/60 border border-amber-700/70 px-4 py-2.5 text-xs text-amber-200">
          ⚠ {fabricError} Ubah versi Minecraft instance ini di tab <b>Instances</b> atau beralih ke{" "}
          <b>Vanilla</b>.
        </div>
      )}

      {/* ATLauncher-style Sub-Tabs */}
      <div className="flex items-center justify-between border-b border-[#323238]">
        <div className="flex items-center gap-1">
          {(
            [
              [
                "recommended",
                `Default Mods (${instance.default_mods.filter((m) => m.enabled).length}/${instance.default_mods.length})`,
              ],
              ["browse", "Cari Modrinth"],
              ["installed", `File di mods/ (${installedFiles.length})`],
            ] as const
          ).map(([id, label]) => {
            const disabled = id === "browse" && !isOnline;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                title={disabled ? "Butuh internet untuk mencari mod di Modrinth" : undefined}
                onClick={() => setSubTab(id)}
                className={`px-4 py-2 text-xs border-b-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  subTab === id
                    ? "border-[#46a832] text-white bg-[#222226]"
                    : "border-transparent text-stone-400 hover:text-stone-200"
                }`}
              >
                {label}
                {disabled ? " (Offline)" : ""}
              </button>
            );
          })}
        </div>

        {subTab === "recommended" && (
          <button
            type="button"
            onClick={enableAllRecommended}
            className="text-xs text-emerald-400 hover:text-emerald-300 px-2 py-1"
          >
            Aktifkan Semua Default
          </button>
        )}
      </div>

      {/* Sub-Tab 1: Default Recommended Mods + User Added Modrinth Mods */}
      {subTab === "recommended" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {instance.default_mods.map((modItem) => {
              const compat = compatMap[modItem.slug];
              return (
                <div
                  key={modItem.slug}
                  className={`mc-card p-3.5 flex items-start justify-between gap-3 ${
                    modItem.enabled ? "border-l-[3px] border-l-[#46a832]" : "opacity-75"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                      <span className="text-sm text-white">{modItem.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#151518] border border-[#35353c] text-stone-400">
                        {modItem.category}
                      </span>
                      {compat &&
                        (compat.compatible ? (
                          <span className="text-[10px] text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {compat.version_number ?? "Kompatibel"}
                          </span>
                        ) : (
                          <span className="text-[10px] text-amber-400 inline-flex items-center gap-1">
                            <XCircle className="w-3 h-3" />
                            Belum rilis di {instance.minecraft_version}
                          </span>
                        ))}
                    </div>
                    <p className="text-xs text-stone-400 mt-1 leading-relaxed">
                      {modItem.description}
                    </p>
                  </div>

                  <ModToggleSwitch
                    checked={modItem.enabled}
                    onChange={() => toggleDefaultMod(modItem.slug)}
                  />
                </div>
              );
            })}
          </div>

          {instance.extra_modrinth_mods.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs text-orange-400">
                MOD TAMBAHAN UNTUK {instance.name.toUpperCase()}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {instance.extra_modrinth_mods.map((modItem) => (
                  <div
                    key={modItem.slug}
                    className="mc-card p-3.5 flex items-center justify-between gap-3 border-l-[3px] border-l-orange-500"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-white truncate">{modItem.name}</div>
                      <div className="text-[11px] text-stone-400 truncate">{modItem.slug}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <ModToggleSwitch
                        checked={modItem.enabled}
                        onChange={() => toggleExtraMod(modItem.slug)}
                      />
                      <button
                        type="button"
                        onClick={() => removeExtraMod(modItem.slug)}
                        className="p-1.5 text-stone-400 hover:text-red-400"
                        title="Hapus dari instance ini"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-Tab 2: Modrinth Search Browser */}
      {subTab === "browse" && (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
            className="flex items-center gap-2"
          >
            <div className="flex-1 flex items-center gap-2 bg-[#151518] border border-[#3a3a42] px-3 py-2">
              <Search className="w-4 h-4 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Cari mod Fabric untuk ${instance.name} (MC ${instance.minecraft_version})...`}
                className="bg-transparent text-xs text-white w-full outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searchLoading}
              className="mc-small-green-btn px-4 py-2 text-xs text-white"
            >
              {searchLoading ? "Mencari..." : "Cari"}
            </button>
          </form>

          {searchError && <div className="text-xs text-red-400">⚠ {searchError}</div>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {searchResults.map((hit) => {
              const added = isModTracked(hit.slug);
              return (
                <div key={hit.project_id} className="mc-card p-3 flex items-start gap-3">
                  {hit.icon_url ? (
                    <img
                      src={hit.icon_url}
                      alt={hit.title}
                      className="w-11 h-11 object-cover bg-[#141416] border border-[#36363c] shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 bg-[#141416] border border-[#36363c] flex items-center justify-center shrink-0">
                      <Package className="w-5 h-5 text-stone-500" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-white truncate">{hit.title}</span>
                      <span className="text-[10px] text-stone-400 shrink-0">
                        {(hit.downloads / 1000).toFixed(0)}k dl
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-400 truncate">oleh {hit.author}</div>
                    <p className="text-xs text-stone-300/90 mt-1 line-clamp-2">
                      {hit.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={added}
                    onClick={() => addExtraMod(hit)}
                    className={`px-2.5 py-1.5 text-xs shrink-0 inline-flex items-center gap-1 ${
                      added
                        ? "bg-[#1a2e18] border border-emerald-700/60 text-emerald-400"
                        : "mc-small-green-btn text-white"
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{added ? "Ditambah" : "Tambah"}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Actual .jar files inside `instances/<id>/mods/` */}
      {subTab === "installed" && (
        <div className="mc-card p-4 space-y-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-stone-300">
              File mod di <code>instances/{instance.id}/mods/</code> (toggle ON/OFF rename{" "}
              <code>.jar</code> ↔ <code>.jar.disabled</code>)
            </span>
            <button
              type="button"
              onClick={refreshInstalled}
              className="px-2.5 py-1 text-xs bg-[#26262c] hover:bg-[#32323a] border border-[#3e3e46] text-stone-200 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          </div>

          {installedFiles.length === 0 ? (
            <div className="text-xs text-stone-400 py-6 text-center">
              Belum ada file mod di <code>instances/{instance.id}/mods/</code>. Klik <b>PLAY</b>{" "}
              pada instance ini dengan mode <b>Fabric</b> untuk mengunduh mod aktif otomatis.
            </div>
          ) : (
            <div className="divide-y divide-[#2e2e34]">
              {installedFiles.map((file) => (
                <div
                  key={file.filename}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs truncate ${
                        file.enabled ? "text-stone-100" : "text-stone-500 line-through"
                      }`}
                    >
                      {file.filename}
                    </div>
                    <div className="text-[10px] text-stone-500">
                      {(file.size_bytes / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <ModToggleSwitch
                      checked={file.enabled}
                      onChange={() => toggleDiskFile(file.filename, !file.enabled)}
                    />
                    <button
                      type="button"
                      onClick={() => deleteDiskFile(file.filename)}
                      className="p-1.5 text-stone-400 hover:text-red-400"
                      title="Hapus file .jar"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ModToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`w-11 h-6 p-0.5 border transition-colors flex items-center shrink-0 ${
        checked
          ? "bg-[#3a8626] border-[#6ace4a] justify-end"
          : "bg-[#161618] border-[#3d3d45] justify-start"
      }`}
    >
      <span className="w-4 h-4 bg-white block" />
    </button>
  );
}
