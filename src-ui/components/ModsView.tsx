import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  FolderOpen,
  Layers,
  Loader2,
  Package,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type {
  FabricLoaderOption,
  InstalledModFile,
  InstanceProfile,
  LauncherConfig,
  ModCompatInfo,
  ModToggleItem,
  ModrinthSearchItem,
  ModrinthVersionItem,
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
type ReleaseChannelFilter = "all" | "release" | "beta" | "alpha";

interface VersionPickerTarget {
  mode: "change" | "add";
  listKind?: "default" | "extra";
  slug: string;
  name: string;
  description: string;
  iconUrl: string | null;
  currentVersionId: string | null;
  currentVersionNumber: string | null;
  currentFilename: string | null;
}

// In-memory session caches so icons & compat info appear immediately when returning to Edit Mods.
const compatSessionCache = new Map<string, ModCompatInfo>();
const iconSessionCache = new Map<string, string>();

function compatCacheKey(mcVersion: string, slug: string): string {
  return `${mcVersion.trim().toLowerCase()}::${slug.trim().toLowerCase()}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDateShort(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function findInstalledJarForMod(
  installedFiles: InstalledModFile[],
  modItem: ModToggleItem,
  compat?: ModCompatInfo
): InstalledModFile | null {
  const exactTargets = [modItem.filename, compat?.filename]
    .filter((f): f is string => Boolean(f && f.trim()))
    .map((f) => f.trim().toLowerCase());

  if (exactTargets.length > 0) {
    const hit = installedFiles.find((file) => {
      const lower = file.filename.toLowerCase();
      const base = lower.endsWith(".disabled") ? lower.slice(0, -".disabled".length) : lower;
      return exactTargets.includes(base);
    });
    if (hit) return hit;
  }

  return null;
}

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
  const [versionPicker, setVersionPicker] = useState<VersionPickerTarget | null>(null);

  const trackedSlugsKey = useMemo(
    () =>
      [
        ...instance.default_mods.map((m) => m.slug),
        ...instance.extra_modrinth_mods.map((m) => m.slug),
      ]
        .sort()
        .join(","),
    [instance.default_mods, instance.extra_modrinth_mods]
  );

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

  const checkCompatibility = async (force = false) => {
    const slugs = Array.from(
      new Set([
        ...instance.default_mods.map((m) => m.slug),
        ...instance.extra_modrinth_mods.map((m) => m.slug),
      ])
    );
    if (slugs.length === 0) return;

    const cachedSnapshot: Record<string, ModCompatInfo> = {};
    const missing: string[] = [];
    for (const slug of slugs) {
      const hit = compatSessionCache.get(compatCacheKey(instance.minecraft_version, slug));
      if (!force && hit) {
        cachedSnapshot[slug] = hit;
      } else {
        missing.push(slug);
      }
    }

    if (Object.keys(cachedSnapshot).length > 0) {
      setCompatMap((prev) => ({ ...prev, ...cachedSnapshot }));
    }
    if (missing.length === 0 || !isOnline) {
      return;
    }

    setCompatLoading(true);
    try {
      const results = await api.checkModsCompat(missing, instance.minecraft_version);
      const next: Record<string, ModCompatInfo> = { ...cachedSnapshot };
      for (const item of results) {
        compatSessionCache.set(compatCacheKey(instance.minecraft_version, item.slug), item);
        if (item.icon_url) {
          iconSessionCache.set(item.slug.toLowerCase(), item.icon_url);
        }
        next[item.slug] = item;
      }
      setCompatMap((prev) => ({ ...prev, ...next }));
    } catch {
      // ignore transient offline/API errors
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
      for (const hit of hits) {
        if (hit.icon_url) {
          iconSessionCache.set(hit.slug.toLowerCase(), hit.icon_url);
        }
      }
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
    setVersionPicker(null);
    if (isOnline) {
      loadFabricVersions();
    } else {
      setFabricError(null);
    }
    refreshInstalled();
  }, [instance.id, instance.minecraft_version, isOnline]);

  // Automatically fetch Modrinth icons & compatible version numbers for all tracked mods
  useEffect(() => {
    checkCompatibility(false);
  }, [instance.id, instance.minecraft_version, trackedSlugsKey, isOnline]);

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

  const findTrackedMod = (
    slug: string
  ): { listKind: "default" | "extra"; item: ModToggleItem } | null => {
    const def = instance.default_mods.find((m) => m.slug === slug);
    if (def) return { listKind: "default", item: def };
    const ext = instance.extra_modrinth_mods.find((m) => m.slug === slug);
    if (ext) return { listKind: "extra", item: ext };
    return null;
  };

  const resolveModIcon = (modItem: ModToggleItem): string | null =>
    modItem.icon_url ||
    compatMap[modItem.slug]?.icon_url ||
    iconSessionCache.get(modItem.slug.toLowerCase()) ||
    null;

  const addExtraMod = (
    hit: Pick<ModrinthSearchItem, "slug" | "title" | "description" | "icon_url">,
    chosenVersion?: ModrinthVersionItem | null
  ) => {
    if (findTrackedMod(hit.slug)) return;
    const item: ModToggleItem = {
      slug: hit.slug,
      name: hit.title,
      description: hit.description,
      category: "Modrinth",
      enabled: true,
      icon_url: hit.icon_url ?? iconSessionCache.get(hit.slug.toLowerCase()) ?? null,
      version_id: chosenVersion ? chosenVersion.id : null,
      version_number: chosenVersion ? chosenVersion.version_number : null,
      filename: chosenVersion?.filename ?? null,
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

  const openChangeVersionModal = (listKind: "default" | "extra", modItem: ModToggleItem) => {
    setVersionPicker({
      mode: "change",
      listKind,
      slug: modItem.slug,
      name: modItem.name,
      description: modItem.description,
      iconUrl: resolveModIcon(modItem),
      currentVersionId: modItem.version_id ?? null,
      currentVersionNumber: modItem.version_number ?? null,
      currentFilename: modItem.filename ?? null,
    });
  };

  const openAddWithVersionModal = (hit: ModrinthSearchItem) => {
    const tracked = findTrackedMod(hit.slug);
    if (tracked) {
      openChangeVersionModal(tracked.listKind, tracked.item);
      return;
    }
    setVersionPicker({
      mode: "add",
      slug: hit.slug,
      name: hit.title,
      description: hit.description,
      iconUrl: hit.icon_url ?? null,
      currentVersionId: null,
      currentVersionNumber: null,
      currentFilename: null,
    });
  };

  const handleConfirmVersionPick = async (
    chosen: ModrinthVersionItem | null,
    allKnownFilenames: string[]
  ) => {
    const target = versionPicker;
    if (!target) return;

    if (target.mode === "add") {
      addExtraMod(
        {
          slug: target.slug,
          title: target.name,
          description: target.description,
          icon_url: target.iconUrl,
        },
        chosen
      );
      setVersionPicker(null);
      return;
    }

    const patchItem = (m: ModToggleItem): ModToggleItem =>
      m.slug === target.slug
        ? {
            ...m,
            icon_url: m.icon_url || target.iconUrl,
            version_id: chosen ? chosen.id : null,
            version_number: chosen ? chosen.version_number : null,
            filename: chosen?.filename ?? null,
          }
        : m;

    if (target.listKind === "default") {
      onUpdateInstance(instance.id, {
        default_mods: instance.default_mods.map(patchItem),
      });
    } else {
      onUpdateInstance(instance.id, {
        extra_modrinth_mods: instance.extra_modrinth_mods.map(patchItem),
      });
    }

    const staleSet = new Set<string>(allKnownFilenames);
    if (target.currentFilename) staleSet.add(target.currentFilename);
    const compatFilename = compatMap[target.slug]?.filename;
    if (compatFilename) staleSet.add(compatFilename);

    const keepFile = chosen?.filename ?? (chosen === null ? compatFilename ?? null : null);
    if (staleSet.size > 0) {
      try {
        const refreshed = await api.cleanupModFiles(
          instance.id,
          Array.from(staleSet),
          keepFile
        );
        setInstalledFiles(refreshed);
      } catch {
        // ignore cleanup errors
      }
    }

    setVersionPicker(null);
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
          onClick={() => checkCompatibility(true)}
          disabled={compatLoading || !isOnline}
          title={isOnline ? undefined : "Butuh internet untuk cek kompatibilitas Modrinth"}
          className="px-3 py-1.5 text-xs bg-[#26262c] hover:bg-[#32323a] border border-[#3f3f48] text-stone-100 inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${compatLoading ? "animate-spin" : ""}`} />
          <span>Cek Versi MC {instance.minecraft_version}</span>
        </button>
      </div>

      {!isOnline && (
        <div className="bg-red-950/60 border border-red-700/70 px-4 py-2.5 text-xs text-red-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
          <span>
            <b>Mode Offline:</b> Pencarian Modrinth &amp; pemilihan versi online dinonaktifkan.
            Kamu tetap bisa mengaktifkan, menonaktifkan, atau menghapus file mod lokal di tab{" "}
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
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {instance.default_mods.map((modItem) => (
              <TrackedModCard
                key={modItem.slug}
                modItem={modItem}
                variant="default"
                mcVersion={instance.minecraft_version}
                iconUrl={resolveModIcon(modItem)}
                compat={compatMap[modItem.slug]}
                compatLoading={compatLoading}
                installedFile={findInstalledJarForMod(
                  installedFiles,
                  modItem,
                  compatMap[modItem.slug]
                )}
                isOnline={isOnline}
                onToggle={() => toggleDefaultMod(modItem.slug)}
                onChangeVersion={() => openChangeVersionModal("default", modItem)}
              />
            ))}
          </div>

          {instance.extra_modrinth_mods.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-orange-400 tracking-wider">
                  MOD TAMBAHAN UNTUK {instance.name.toUpperCase()} (
                  {instance.extra_modrinth_mods.length})
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {instance.extra_modrinth_mods.map((modItem) => (
                  <TrackedModCard
                    key={modItem.slug}
                    modItem={modItem}
                    variant="extra"
                    mcVersion={instance.minecraft_version}
                    iconUrl={resolveModIcon(modItem)}
                    compat={compatMap[modItem.slug]}
                    compatLoading={compatLoading}
                    installedFile={findInstalledJarForMod(
                      installedFiles,
                      modItem,
                      compatMap[modItem.slug]
                    )}
                    isOnline={isOnline}
                    onToggle={() => toggleExtraMod(modItem.slug)}
                    onChangeVersion={() => openChangeVersionModal("extra", modItem)}
                    onRemove={() => removeExtraMod(modItem.slug)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-Tab 2: Modrinth Search Browser (with Optional Version Picker) */}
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
              const tracked = findTrackedMod(hit.slug);
              return (
                <div key={hit.project_id} className="mc-card p-3 flex items-start gap-3">
                  <ModIconThumb iconUrl={hit.icon_url} name={hit.title} fallback="package" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-white truncate">{hit.title}</span>
                      <span className="text-[10px] text-stone-400 shrink-0">
                        {hit.downloads >= 1_000_000
                          ? `${(hit.downloads / 1_000_000).toFixed(1)}M dl`
                          : hit.downloads >= 1_000
                          ? `${(hit.downloads / 1_000).toFixed(0)}k dl`
                          : `${hit.downloads} dl`}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-400 truncate">oleh {hit.author}</div>
                    <p className="text-xs text-stone-300/90 mt-1 line-clamp-2">
                      {hit.description}
                    </p>
                    {tracked?.item.version_number && (
                      <div className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] bg-orange-950/60 border border-orange-500/50 text-orange-300">
                        <Tag className="w-2.5 h-2.5" />
                        <span>Pinned: {tracked.item.version_number}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(tracked)}
                      onClick={() => addExtraMod(hit, null)}
                      title={
                        tracked
                          ? "Mod sudah ada di instance ini"
                          : "Tambah langsung dengan versi terbaru kompatibel"
                      }
                      className={`px-2.5 py-1.5 text-xs inline-flex items-center justify-center gap-1 ${
                        tracked
                          ? "bg-[#1a2e18] border border-emerald-700/60 text-emerald-400"
                          : "mc-small-green-btn text-white"
                      }`}
                    >
                      {tracked ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>{tracked ? "Ditambah" : "Tambah"}</span>
                    </button>

                    <button
                      type="button"
                      data-sfx="tab"
                      disabled={!isOnline}
                      onClick={() => openAddWithVersionModal(hit)}
                      title={
                        tracked
                          ? "Ubah versi mod yang digunakan pada instance ini"
                          : "Pilih versi Modrinth spesifik (opsional) sebelum menambah"
                      }
                      className="px-2.5 py-1 text-[10.5px] bg-[#18181f] hover:bg-[#262632] border border-[#3a3a48] hover:border-orange-500/70 text-stone-200 hover:text-white inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-40"
                    >
                      <Tag className="w-3 h-3 text-orange-400" />
                      <span>{tracked ? "Ubah Versi" : "Pilih Versi"}</span>
                    </button>
                  </div>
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
                      {formatBytes(file.size_bytes)}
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

      {/* Shared Modrinth Version Picker Modal */}
      {versionPicker && (
        <ModVersionPickerModal
          target={versionPicker}
          mcVersion={instance.minecraft_version}
          isOnline={isOnline}
          onConfirm={handleConfirmVersionPick}
          onClose={() => setVersionPicker(null)}
        />
      )}
    </div>
  );
}

function ModIconThumb({
  iconUrl,
  name,
  fallback,
  sizeClass = "w-11 h-11",
}: {
  iconUrl: string | null | undefined;
  name: string;
  fallback: "sparkles" | "package";
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  if (iconUrl && !failed) {
    return (
      <div
        className={`${sizeClass} bg-[#141416] border border-[#36363c] shrink-0 overflow-hidden flex items-center justify-center`}
      >
        <img
          src={iconUrl}
          alt={name}
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} bg-[#141416] border border-[#36363c] shrink-0 flex items-center justify-center`}
    >
      {fallback === "sparkles" ? (
        <Sparkles className="w-5 h-5 text-orange-400" />
      ) : (
        <Package className="w-5 h-5 text-stone-400" />
      )}
    </div>
  );
}

function TrackedModCard({
  modItem,
  variant,
  mcVersion,
  iconUrl,
  compat,
  compatLoading,
  installedFile,
  isOnline,
  onToggle,
  onChangeVersion,
  onRemove,
}: {
  modItem: ModToggleItem;
  variant: "default" | "extra";
  mcVersion: string;
  iconUrl: string | null;
  compat?: ModCompatInfo;
  compatLoading: boolean;
  installedFile: InstalledModFile | null;
  isOnline: boolean;
  onToggle: () => void;
  onChangeVersion: () => void;
  onRemove?: () => void;
}) {
  const isPinned = Boolean(modItem.version_id);

  return (
    <div
      className={`mc-card p-3.5 flex items-start gap-3 ${
        variant === "extra"
          ? modItem.enabled
            ? "border-l-[3px] border-l-orange-500"
            : "border-l-[3px] border-l-stone-600 opacity-75"
          : modItem.enabled
          ? "border-l-[3px] border-l-[#46a832]"
          : "opacity-75"
      }`}
    >
      <ModIconThumb
        iconUrl={iconUrl}
        name={modItem.name}
        fallback={variant === "default" ? "sparkles" : "package"}
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-white truncate">{modItem.name}</span>
          <span className="text-[10px] px-1.5 py-0.5 bg-[#151518] border border-[#35353c] text-stone-400 shrink-0">
            {modItem.category}
          </span>
        </div>

        {/* Version Info Row */}
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          {isPinned ? (
            <span
              title={`Versi dikunci ke ${modItem.version_number ?? modItem.version_id}`}
              className="text-[10px] px-1.5 py-0.5 bg-orange-950/70 border border-orange-500/60 text-orange-300 inline-flex items-center gap-1 max-w-full"
            >
              <Tag className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">
                Pinned: {modItem.version_number ?? modItem.version_id}
              </span>
            </span>
          ) : compat ? (
            compat.compatible ? (
              <span
                title={`Otomatis menggunakan versi terbaru untuk MC ${mcVersion}`}
                className="text-[10px] px-1.5 py-0.5 bg-emerald-950/60 border border-emerald-600/50 text-emerald-300 inline-flex items-center gap-1 max-w-full"
              >
                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">Auto: {compat.version_number ?? "Terbaru"}</span>
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 bg-amber-950/60 border border-amber-600/50 text-amber-300 inline-flex items-center gap-1">
                <XCircle className="w-2.5 h-2.5 shrink-0" />
                <span>Belum rilis di MC {mcVersion}</span>
              </span>
            )
          ) : compatLoading && isOnline ? (
            <span className="text-[10px] px-1.5 py-0.5 bg-[#16161b] border border-[#343440] text-stone-400 inline-flex items-center gap-1">
              <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
              <span>Memuat versi...</span>
            </span>
          ) : (
            <span className="text-[10px] px-1.5 py-0.5 bg-[#16161b] border border-[#343440] text-stone-400 inline-flex items-center gap-1">
              <Tag className="w-2.5 h-2.5 shrink-0" />
              <span>Auto (Terbaru)</span>
            </span>
          )}

          {installedFile && (
            <span
              title={installedFile.filename}
              className={`text-[9.5px] px-1.5 py-0.5 border ${
                installedFile.enabled
                  ? "bg-[#172818] border-emerald-700/60 text-emerald-300"
                  : "bg-[#1a1a20] border-[#393944] text-stone-400"
              }`}
            >
              {installedFile.enabled ? "Terpasang" : "Nonaktif"}
            </span>
          )}
        </div>

        <p className="text-xs text-stone-400 mt-1.5 line-clamp-2 leading-relaxed">
          {modItem.description || modItem.slug}
        </p>
      </div>

      <div className="flex flex-col items-end gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <ModToggleSwitch checked={modItem.enabled} onChange={onToggle} />
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="p-1.5 text-stone-400 hover:text-red-400 transition-colors"
              title="Hapus mod dari instance ini"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          data-sfx="tab"
          disabled={!isOnline}
          onClick={onChangeVersion}
          title={
            isOnline
              ? "Ubah versi mod ini dari Modrinth"
              : "Butuh koneksi internet untuk memilih versi mod"
          }
          className="px-2 py-1 text-[10.5px] bg-[#17171d] hover:bg-[#252530] border border-[#393947] hover:border-orange-500/70 text-stone-200 hover:text-white inline-flex items-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Tag className="w-3 h-3 text-orange-400" />
          <span>Ubah Versi</span>
        </button>
      </div>
    </div>
  );
}

function ModVersionPickerModal({
  target,
  mcVersion,
  isOnline,
  onConfirm,
  onClose,
}: {
  target: VersionPickerTarget;
  mcVersion: string;
  isOnline: boolean;
  onConfirm: (chosen: ModrinthVersionItem | null, allKnownFilenames: string[]) => void;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<ModrinthVersionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [channel, setChannel] = useState<ReleaseChannelFilter>("all");
  const [showAllMcVersions, setShowAllMcVersions] = useState(false);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!isOnline) {
      setLoading(false);
      setError("Mode Offline: butuh internet untuk mengambil daftar versi Modrinth.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .fetchModrinthVersions(target.slug, mcVersion, !showAllMcVersions)
      .then((list) => {
        if (!cancelled) {
          setVersions(list);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(String(err));
          setVersions([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [target.slug, mcVersion, showAllMcVersions, isOnline]);

  const filteredVersions = useMemo(() => {
    if (channel === "all") return versions;
    return versions.filter((v) => v.version_type.toLowerCase() === channel);
  }, [versions, channel]);

  const allKnownFilenames = useMemo(
    () =>
      versions
        .map((v) => v.filename)
        .filter((f): f is string => Boolean(f && f.trim())),
    [versions]
  );

  const channelCounts = useMemo(() => {
    const counts = { all: versions.length, release: 0, beta: 0, alpha: 0 };
    for (const v of versions) {
      const t = v.version_type.toLowerCase();
      if (t === "release") counts.release += 1;
      else if (t === "beta") counts.beta += 1;
      else if (t === "alpha") counts.alpha += 1;
    }
    return counts;
  }, [versions]);

  const latestMatchingVersion = versions.find((v) => v.game_versions.includes(mcVersion));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[84vh] bg-[#18181d] border-2 border-[#3c3c48] shadow-[0_24px_60px_rgba(0,0,0,0.85)] flex flex-col">
        {/* Modal Header */}
        <div className="px-4 py-3.5 bg-[#141418] border-b border-[#2e2e38] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ModIconThumb
              iconUrl={target.iconUrl}
              name={target.name}
              fallback="package"
              sizeClass="w-10 h-10"
            />
            <div className="min-w-0">
              <div className="text-sm text-white truncate">
                {target.mode === "add" ? `Pilih Versi — ${target.name}` : `Ubah Versi — ${target.name}`}
              </div>
              <div className="text-[11px] text-stone-400 truncate mt-0.5">
                Modrinth: <span className="text-stone-300">{target.slug}</span> • Target:{" "}
                <span className="text-orange-300">MC {mcVersion} (Fabric)</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal versi"
            className="w-8 h-8 bg-[#222229] hover:bg-[#30303a] border border-[#3d3d4a] text-stone-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Toolbar */}
        <div className="px-4 py-2.5 bg-[#1b1b21] border-b border-[#2d2d36] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `Semua (${channelCounts.all})`],
                ["release", `Release (${channelCounts.release})`],
                ["beta", `Beta (${channelCounts.beta})`],
                ["alpha", `Alpha (${channelCounts.alpha})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-sfx="tab"
                onClick={() => setChannel(id)}
                className={`px-2.5 py-1 text-[11px] border transition-colors ${
                  channel === id
                    ? "bg-[#3a8626] border-[#6ace4a] text-white"
                    : "bg-[#15151a] hover:bg-[#23232c] border-[#343440] text-stone-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-stone-300">
            <input
              type="checkbox"
              checked={showAllMcVersions}
              onChange={(e) => setShowAllMcVersions(e.target.checked)}
              className="accent-orange-500"
            />
            <span>Tampilkan semua versi MC</span>
          </label>
        </div>

        {/* Auto / Latest Option */}
        <div className="px-4 pt-3 pb-2">
          <div
            className={`p-3 border flex items-center justify-between gap-3 ${
              target.currentVersionId === null
                ? "bg-[#1a2819] border-[#46a832]"
                : "bg-[#15151a] border-[#33333e]"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-white">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Otomatis (Versi Terbaru Kompatibel MC {mcVersion})</span>
                {target.mode === "change" && target.currentVersionId === null && (
                  <span className="px-1.5 py-0.5 text-[9.5px] bg-emerald-950 border border-emerald-500/70 text-emerald-300">
                    AKTIF
                  </span>
                )}
              </div>
              <div className="text-[11px] text-stone-400 mt-0.5 truncate">
                {latestMatchingVersion
                  ? `Terbaru saat ini: ${latestMatchingVersion.version_number}`
                  : "Launcher otomatis mengunduh rilis Fabric terbaru yang cocok saat PLAY."}
              </div>
            </div>
            <button
              type="button"
              data-sfx="success"
              onClick={() => onConfirm(null, allKnownFilenames)}
              className="mc-small-green-btn px-3 py-1.5 text-xs text-white shrink-0"
            >
              {target.mode === "add" ? "Tambah (Auto)" : "Pakai Auto"}
            </button>
          </div>
        </div>

        {/* Version List */}
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-2">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-stone-400">
              <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
              <span>Mengambil daftar versi dari Modrinth...</span>
            </div>
          ) : error ? (
            <div className="py-8 text-center text-xs text-red-400">⚠ {error}</div>
          ) : filteredVersions.length === 0 ? (
            <div className="py-8 text-center text-xs text-stone-400 space-y-2">
              <div>
                Tidak ditemukan versi Modrinth untuk filter{" "}
                {showAllMcVersions ? "channel ini" : `MC ${mcVersion} (Fabric)`}.
              </div>
              {!showAllMcVersions && (
                <button
                  type="button"
                  onClick={() => setShowAllMcVersions(true)}
                  className="px-3 py-1.5 bg-[#26262f] hover:bg-[#33333f] border border-[#424252] text-orange-300"
                >
                  Tampilkan semua versi MC
                </button>
              )}
            </div>
          ) : (
            filteredVersions.map((ver) => {
              const isSelected = target.currentVersionId === ver.id;
              const matchesInstanceMc = ver.game_versions.includes(mcVersion);
              const ch = ver.version_type.toLowerCase();
              const chClass =
                ch === "release"
                  ? "bg-emerald-950/75 border-emerald-600/60 text-emerald-300"
                  : ch === "beta"
                  ? "bg-amber-950/75 border-amber-600/60 text-amber-300"
                  : "bg-red-950/75 border-red-600/60 text-red-300";

              return (
                <div
                  key={ver.id}
                  className={`p-3 border flex items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? "bg-[#261f16] border-orange-500"
                      : "bg-[#141419] hover:bg-[#1c1c24] border-[#2e2e38]"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-white truncate">{ver.version_number}</span>
                      <span className={`px-1.5 py-0.5 text-[9px] uppercase border ${chClass}`}>
                        {ver.version_type}
                      </span>
                      {isSelected && (
                        <span className="px-1.5 py-0.5 text-[9px] bg-orange-500/20 border border-orange-500/70 text-orange-300">
                          TERPILIH
                        </span>
                      )}
                      {!matchesInstanceMc && (
                        <span className="px-1.5 py-0.5 text-[9px] bg-amber-950/70 border border-amber-600/60 text-amber-300">
                          Beda versi MC
                        </span>
                      )}
                    </div>

                    {ver.name && ver.name !== ver.version_number && (
                      <div className="text-[11px] text-stone-300 truncate">{ver.name}</div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-stone-400">
                      <span>
                        MC:{" "}
                        <span className="text-stone-300">
                          {ver.game_versions.slice(0, 4).join(", ")}
                          {ver.game_versions.length > 4
                            ? ` +${ver.game_versions.length - 4}`
                            : ""}
                        </span>
                      </span>
                      {ver.file_size > 0 && <span>• {formatBytes(ver.file_size)}</span>}
                      {ver.date_published && <span>• {formatDateShort(ver.date_published)}</span>}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-sfx="success"
                    onClick={() => onConfirm(ver, allKnownFilenames)}
                    className={`px-3 py-1.5 text-xs shrink-0 transition-colors ${
                      isSelected
                        ? "bg-orange-600 hover:bg-orange-500 border border-orange-400 text-white"
                        : "bg-[#262630] hover:bg-[#3a8626] border border-[#40404e] hover:border-[#6ace4a] text-stone-100 hover:text-white"
                    }`}
                  >
                    {target.mode === "add" ? "Tambah" : isSelected ? "Aktif" : "Pilih"}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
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
