import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { Edition, InstanceProfile, ScreenshotEntry, ScreenshotGroup } from "../types";
import { InstanceIcon } from "./InstanceIcon";

interface ScreenshotsViewProps {
  edition: Edition;
  activeInstanceId: string;
  editionInstances: InstanceProfile[];
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatTimestamp(ms: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function downscaleToThumb(dataUrl: string, maxWidth = 360): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      try {
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function ScreenshotsView({
  edition,
  activeInstanceId,
  editionInstances,
}: ScreenshotsViewProps) {
  const [groups, setGroups] = useState<ScreenshotGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedInstanceFilter, setSelectedInstanceFilter] = useState<string>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});
  const [lightboxFullUrl, setLightboxFullUrl] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<{
    groupName: string;
    entry: ScreenshotEntry;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadGroups = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await api.listScreenshots(edition);
      setGroups(list);
      // Default collapse state: active instance always expanded; other empty instances auto-collapsed
      setCollapsed((prev) => {
        const next = { ...prev };
        for (const g of list) {
          if (g.instance_id === activeInstanceId) {
            next[g.instance_id] = false;
          } else if (next[g.instance_id] === undefined && g.items.length === 0) {
            next[g.instance_id] = true;
          }
        }
        return next;
      });
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedInstanceFilter("all");
    setLightboxItem(null);
    loadGroups();
  }, [edition]);

  // Ensure switching active instance immediately opens its group at the top
  useEffect(() => {
    if (!activeInstanceId) return;
    setCollapsed((prev) => ({ ...prev, [activeInstanceId]: false }));
  }, [activeInstanceId]);

  const instanceById = useMemo(() => {
    const map = new Map<string, InstanceProfile>();
    for (const inst of editionInstances) {
      map.set(inst.id, inst);
    }
    return map;
  }, [editionInstances]);

  const instanceOrderIndex = useMemo(() => {
    const map = new Map<string, number>();
    editionInstances.forEach((inst, idx) => map.set(inst.id, idx));
    return map;
  }, [editionInstances]);

  // Active instance is always #1; remaining groups follow the sorted Instances order (Pinned -> Last Played)
  const orderedGroups = useMemo(() => {
    return [...groups].sort((a, b) => {
      const aActive = a.instance_id === activeInstanceId;
      const bActive = b.instance_id === activeInstanceId;
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aIdx = instanceOrderIndex.get(a.instance_id) ?? Number.MAX_SAFE_INTEGER;
      const bIdx = instanceOrderIndex.get(b.instance_id) ?? Number.MAX_SAFE_INTEGER;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.instance_name.localeCompare(b.instance_name);
    });
  }, [groups, activeInstanceId, instanceOrderIndex]);

  const query = search.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    return orderedGroups
      .filter((g) => selectedInstanceFilter === "all" || g.instance_id === selectedInstanceFilter)
      .map((g) => ({
        ...g,
        items: query
          ? g.items.filter((item) => item.filename.toLowerCase().includes(query))
          : g.items,
      }));
  }, [orderedGroups, selectedInstanceFilter, query]);

  const flatVisibleEntries = useMemo(
    () =>
      filteredGroups.flatMap((g) =>
        g.items.map((entry) => ({ groupName: g.instance_name, entry }))
      ),
    [filteredGroups]
  );

  const totalScreenshots = useMemo(
    () => groups.reduce((acc, g) => acc + g.items.length, 0),
    [groups]
  );

  // Keyboard navigation in Lightbox
  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxItem(null);
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const idx = flatVisibleEntries.findIndex(
          (x) =>
            x.entry.instance_id === lightboxItem.entry.instance_id &&
            x.entry.filename === lightboxItem.entry.filename
        );
        if (idx === -1 || flatVisibleEntries.length <= 1) return;
        const nextIdx =
          e.key === "ArrowRight"
            ? (idx + 1) % flatVisibleEntries.length
            : (idx - 1 + flatVisibleEntries.length) % flatVisibleEntries.length;
        setLightboxItem(flatVisibleEntries[nextIdx]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxItem, flatVisibleEntries]);

  // Load full-resolution screenshot ONLY while Lightbox is open, and free it on close
  useEffect(() => {
    if (!lightboxItem) {
      setLightboxFullUrl(null);
      return;
    }
    let cancelled = false;
    setLightboxFullUrl(null);
    api
      .readScreenshotDataUrl(lightboxItem.entry.instance_id, lightboxItem.entry.filename)
      .then((fullUrl) => {
        if (!cancelled) setLightboxFullUrl(fullUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lightboxItem?.entry.instance_id, lightboxItem?.entry.filename]);

  const ensureThumbLoaded = (entry: ScreenshotEntry) => {
    const key = `${entry.instance_id}::${entry.filename}`;
    if (thumbCache[key]) return;
    api
      .readScreenshotDataUrl(entry.instance_id, entry.filename)
      .then((fullDataUrl) => downscaleToThumb(fullDataUrl, 360))
      .then((smallThumb) => {
        setThumbCache((prev) => (prev[key] ? prev : { ...prev, [key]: smallThumb }));
      })
      .catch(() => {});
  };

  const handleDelete = async (entry: ScreenshotEntry) => {
    setErrorMsg(null);
    try {
      await api.deleteScreenshot(entry.instance_id, entry.filename);
      const key = `${entry.instance_id}::${entry.filename}`;
      setThumbCache((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      if (
        lightboxItem &&
        lightboxItem.entry.instance_id === entry.instance_id &&
        lightboxItem.entry.filename === entry.filename
      ) {
        setLightboxItem(null);
      }
      await loadGroups();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const lightboxIndex = lightboxItem
    ? flatVisibleEntries.findIndex(
        (x) =>
          x.entry.instance_id === lightboxItem.entry.instance_id &&
          x.entry.filename === lightboxItem.entry.filename
      )
    : -1;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm text-white flex items-center gap-2">
            <Camera className="w-4 h-4 text-orange-400" />
            <span>
              SCREENSHOTS — {edition.toUpperCase()} EDITION ({totalScreenshots})
            </span>
          </div>
          <p className="text-xs text-stone-400 mt-0.5">
            Daftar tangkapan layar (<code>F2</code> di dalam game) dikelompokkan per folder{" "}
            <code>instances/&lt;id&gt;/screenshots/</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={selectedInstanceFilter}
            onChange={(e) => setSelectedInstanceFilter(e.target.value)}
            className="bg-[#151518] border border-[#3a3a42] px-3 py-1.5 text-white outline-none focus:border-[#46a832]"
          >
            <option value="all">Semua Instance ({orderedGroups.length})</option>
            {orderedGroups.map((g) => (
              <option key={g.instance_id} value={g.instance_id}>
                {g.instance_name}
                {g.instance_id === activeInstanceId ? " (Aktif)" : ""} ({g.items.length})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 bg-[#151518] border border-[#3a3a42] px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama file..."
              className="bg-transparent text-xs text-white w-36 outline-none"
            />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={loadGroups}
            className="px-3 py-1.5 bg-[#26262c] hover:bg-[#32323a] border border-[#3d3d46] text-stone-200 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-950/60 border border-red-700/70 px-4 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
          <span>⚠ {errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Grouped Instance Sections */}
      <div className="space-y-4">
        {filteredGroups.map((group) => {
          const isCollapsed = Boolean(collapsed[group.instance_id]);
          const isActiveGroup = group.instance_id === activeInstanceId;
          const matchedInstance = instanceById.get(group.instance_id);
          return (
            <section
              key={group.instance_id}
              className={`mc-card overflow-hidden ${
                isActiveGroup ? "border-[#46a832]/70" : ""
              }`}
            >
              {/* Group Header */}
              <div className="px-4 py-3 bg-[#1c1c21] border-b border-[#303038] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((prev) => ({
                      ...prev,
                      [group.instance_id]: !prev[group.instance_id],
                    }))
                  }
                  className="flex items-center gap-3 text-left min-w-0 flex-1"
                >
                  <ChevronDown
                    className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${
                      isCollapsed ? "-rotate-90" : ""
                    }`}
                  />
                  {matchedInstance ? (
                    <InstanceIcon
                      instance={matchedInstance}
                      className="w-7 h-7 pixelated shrink-0"
                    />
                  ) : (
                    <img
                      src={group.is_default ? "/assets/brand.png" : "/assets/pumpkin_coin.png"}
                      alt={group.instance_name}
                      className="w-7 h-7 pixelated shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-white truncate">{group.instance_name}</span>
                      {isActiveGroup && (
                        <span className="px-1.5 py-0.5 text-[10px] bg-emerald-950/85 border border-emerald-500/70 text-emerald-300">
                          AKTIF
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 text-[10px] bg-[#141418] border border-orange-500/50 text-orange-300">
                        MC {group.minecraft_version}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] bg-[#24242c] border border-[#3a3a45] text-stone-300">
                        {group.items.length} screenshot
                      </span>
                    </div>
                    <div className="text-[10.5px] text-stone-500 font-mono truncate mt-0.5">
                      instances/{group.instance_id}/screenshots/
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => api.openFolder("screenshots", group.instance_id)}
                  className="px-3 py-1.5 text-xs bg-[#26262c] hover:bg-[#32323a] border border-[#3d3d46] text-stone-200 inline-flex items-center gap-1.5 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                  <span>Buka Folder</span>
                </button>
              </div>

              {/* Group Content Grid */}
              {!isCollapsed && (
                <div className="p-4">
                  {group.items.length === 0 ? (
                    <div className="py-7 px-4 text-center bg-[#16161a] border border-dashed border-[#32323b] space-y-1.5">
                      <ImageIcon className="w-7 h-7 text-stone-600 mx-auto" />
                      <div className="text-xs text-stone-400">
                        {query
                          ? `Tidak ada screenshot yang cocok dengan "${search}".`
                          : "Belum ada screenshot pada instance ini."}
                      </div>
                      {!query && (
                        <div className="text-[11px] text-stone-500">
                          Tekan <code>F2</code> saat bermain Minecraft di instance{" "}
                          <b>{group.instance_name}</b>, atau klik <b>Buka Folder</b> untuk menaruh
                          gambar.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                      {group.items.map((entry) => {
                        const key = `${entry.instance_id}::${entry.filename}`;
                        return (
                          <ScreenshotCard
                            key={key}
                            entry={entry}
                            dataUrl={thumbCache[key]}
                            onVisible={() => ensureThumbLoaded(entry)}
                            onOpenLightbox={() =>
                              setLightboxItem({ groupName: group.instance_name, entry })
                            }
                            onOpenExternal={() =>
                              api.openScreenshotFile(entry.instance_id, entry.filename)
                            }
                            onDelete={() => handleDelete(entry)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/88 backdrop-blur-sm flex flex-col p-6"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="flex items-center justify-between gap-4 pb-3 border-b border-white/15 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <div className="text-white truncate">{lightboxItem.entry.filename}</div>
              <div className="text-[11px] text-stone-400 mt-0.5">
                {lightboxItem.groupName} • {formatBytes(lightboxItem.entry.size_bytes)}
                {lightboxItem.entry.modified_ms
                  ? ` • ${formatTimestamp(lightboxItem.entry.modified_ms)}`
                  : ""}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  api.openScreenshotFile(
                    lightboxItem.entry.instance_id,
                    lightboxItem.entry.filename
                  )
                }
                className="px-3 py-1.5 bg-[#26262e] hover:bg-[#343440] border border-white/15 text-stone-100 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Viewer</span>
              </button>
              <button
                type="button"
                onClick={() => api.openFolder("screenshots", lightboxItem.entry.instance_id)}
                className="px-3 py-1.5 bg-[#26262e] hover:bg-[#343440] border border-white/15 text-stone-100 inline-flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                <span>Folder</span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(lightboxItem.entry)}
                className="px-3 py-1.5 bg-[#311c1c] hover:bg-[#492525] border border-red-800/70 text-red-200 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 bg-[#26262e] hover:bg-[#343440] border border-white/15 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 min-h-0 flex items-center justify-center py-4"
            onClick={(e) => e.stopPropagation()}
          >
            {flatVisibleEntries.length > 1 && lightboxIndex >= 0 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxItem(
                    flatVisibleEntries[
                      (lightboxIndex - 1 + flatVisibleEntries.length) % flatVisibleEntries.length
                    ]
                  )
                }
                className="absolute left-2 p-2.5 bg-black/70 hover:bg-black/90 border border-white/20 text-white"
                title="Sebelumnya (←)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {lightboxFullUrl ||
            thumbCache[`${lightboxItem.entry.instance_id}::${lightboxItem.entry.filename}`] ? (
              <img
                src={
                  lightboxFullUrl ??
                  thumbCache[`${lightboxItem.entry.instance_id}::${lightboxItem.entry.filename}`]
                }
                alt={lightboxItem.entry.filename}
                className="max-w-full max-h-full object-contain border border-white/15 shadow-2xl"
              />
            ) : (
              <div className="text-xs text-stone-400">Memuat gambar...</div>
            )}

            {flatVisibleEntries.length > 1 && lightboxIndex >= 0 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxItem(
                    flatVisibleEntries[(lightboxIndex + 1) % flatVisibleEntries.length]
                  )
                }
                className="absolute right-2 p-2.5 bg-black/70 hover:bg-black/90 border border-white/20 text-white"
                title="Berikutnya (→)"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ScreenshotCard({
  entry,
  dataUrl,
  onVisible,
  onOpenLightbox,
  onOpenExternal,
  onDelete,
}: {
  entry: ScreenshotEntry;
  dataUrl?: string;
  onVisible: () => void;
  onOpenLightbox: () => void;
  onOpenExternal: () => void;
  onDelete: () => void;
}) {
  useEffect(() => {
    onVisible();
  }, [entry.instance_id, entry.filename]);

  return (
    <div className="group bg-[#151519] border border-[#2f2f38] hover:border-orange-500/60 overflow-hidden flex flex-col transition-colors">
      <div
        onClick={onOpenLightbox}
        className="relative aspect-video bg-[#101014] overflow-hidden cursor-pointer flex items-center justify-center"
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={entry.filename}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
          />
        ) : (
          <div className="text-[11px] text-stone-500 animate-pulse">Memuat...</div>
        )}

        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
          <span className="p-2 bg-black/75 border border-white/25 text-white">
            <Maximize2 className="w-4 h-4" />
          </span>
        </div>
      </div>

      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
        <div className="min-w-0">
          <div className="text-stone-200 truncate" title={entry.filename}>
            {entry.filename}
          </div>
          <div className="text-[10px] text-stone-500 truncate mt-0.5">
            {formatBytes(entry.size_bytes)}
            {entry.modified_ms ? ` • ${formatTimestamp(entry.modified_ms)}` : ""}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenExternal}
            title="Buka di Photos Viewer"
            className="p-1 text-stone-400 hover:text-white hover:bg-[#26262f]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Hapus screenshot"
            className="p-1 text-stone-400 hover:text-red-400 hover:bg-[#2e1b1b]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
