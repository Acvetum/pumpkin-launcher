import {
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { useMcVersionPanoramas, useOfficialBackgrounds } from "../lib/sessionCache";
import type { InstanceProfile } from "../types";

interface BackgroundsEditorProps {
  instance: InstanceProfile;
  isOnline?: boolean;
  onUpdateInstance: (id: string, patch: Partial<InstanceProfile>) => void;
}

export function BackgroundsEditor({
  instance,
  isOnline = true,
  onUpdateInstance,
}: BackgroundsEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [officialPreviews, setOfficialPreviews] = useState<Record<string, string>>({});
  const [mcPreviews, setMcPreviews] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const useOfficial = Boolean(instance.use_official_backgrounds);
  const {
    items: officialItems,
    loading: officialLoading,
    refresh: refreshOfficial,
  } = useOfficialBackgrounds(useOfficial, isOnline);

  const customBackgrounds = useMemo(
    () =>
      (instance.hero_backgrounds || []).filter(
        (b) => b.startsWith("local:") || b.startsWith("http://") || b.startsWith("https://")
      ),
    [instance.hero_backgrounds]
  );

  const needMcPanorama =
    (!useOfficial && customBackgrounds.length === 0) ||
    (useOfficial && officialItems.length === 0);

  const { items: mcPanoramas, loading: mcPanoramaLoading } = useMcVersionPanoramas(
    instance.id,
    instance.minecraft_version,
    needMcPanorama,
    isOnline
  );

  useEffect(() => {
    if (useOfficial) return;
    for (const bg of customBackgrounds) {
      if (bg.startsWith("local:")) {
        const filename = bg.slice("local:".length);
        if (!previews[bg]) {
          api
            .readInstanceBackgroundDataUrl(instance.id, filename)
            .then((url) => {
              setPreviews((prev) => (prev[bg] ? prev : { ...prev, [bg]: url }));
            })
            .catch(() => {});
        }
      }
    }
  }, [instance.id, customBackgrounds, useOfficial]);

  useEffect(() => {
    if (!useOfficial) return;
    for (const item of officialItems) {
      if (!officialPreviews[item.filename]) {
        api
          .readOfficialBackgroundDataUrl(item.filename)
          .then((url) => {
            setOfficialPreviews((prev) =>
              prev[item.filename] ? prev : { ...prev, [item.filename]: url }
            );
          })
          .catch(() => {});
      }
    }
  }, [useOfficial, officialItems]);

  useEffect(() => {
    if (!needMcPanorama) return;
    for (const item of mcPanoramas) {
      const cacheKey = `${instance.minecraft_version}::${item.filename}`;
      if (!mcPreviews[cacheKey]) {
        api
          .readMcPanoramaDataUrl(instance.minecraft_version, item.filename)
          .then((url) => {
            setMcPreviews((prev) => (prev[cacheKey] ? prev : { ...prev, [cacheKey]: url }));
          })
          .catch(() => {});
      }
    }
  }, [needMcPanorama, instance.minecraft_version, mcPanoramas]);

  const resolveSrc = (key: string): string | null => {
    if (key.startsWith("local:")) {
      return previews[key] ?? null;
    }
    return key;
  };

  const labelFor = (key: string): string => {
    if (key.startsWith("local:")) return key.slice("local:".length);
    return key;
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const addedKeys: string[] = [];
      for (const file of Array.from(files)) {
        const dataUrl = await readFileAsDataUrl(file);
        const key = await api.uploadInstanceBackground(instance.id, file.name, dataUrl);
        addedKeys.push(key);
        setPreviews((prev) => ({ ...prev, [key]: dataUrl }));
      }
      if (addedKeys.length > 0) {
        onUpdateInstance(instance.id, {
          hero_backgrounds: [...customBackgrounds, ...addedKeys],
        });
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeBackground = async (index: number) => {
    const removed = customBackgrounds[index];
    const next = customBackgrounds.filter((_, i) => i !== index);
    onUpdateInstance(instance.id, { hero_backgrounds: next });
    if (removed && removed.startsWith("local:") && !next.includes(removed)) {
      const filename = removed.slice("local:".length);
      api.deleteInstanceBackground(instance.id, filename).catch(() => {});
    }
  };

  const moveBackground = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= customBackgrounds.length) return;
    const next = [...customBackgrounds];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onUpdateInstance(instance.id, { hero_backgrounds: next });
  };

  const headerCountLabel = useOfficial
    ? officialItems.length > 0
      ? `${officialItems.length} official`
      : `fallback MC ${instance.minecraft_version}`
    : customBackgrounds.length > 0
    ? `${customBackgrounds.length} kustom`
    : `MC ${instance.minecraft_version} panorama`;

  const renderMcPanoramaGrid = (bannerNote?: string) => (
    <div className="space-y-2.5">
      {bannerNote && (
        <div className="bg-[#18181f] border border-[#2f2f39] px-3 py-2 text-[11px] text-stone-300 flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{bannerNote}</span>
        </div>
      )}
      {mcPanoramas.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {mcPanoramas.map((item) => {
            const cacheKey = `${instance.minecraft_version}::${item.filename}`;
            const src = mcPreviews[cacheKey] ?? null;
            return (
              <div
                key={item.filename}
                className="bg-[#1b1b21] border border-emerald-500/30 overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-[#101014] flex items-center justify-center overflow-hidden">
                  {src ? (
                    <img src={src} alt={item.label} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-stone-500">Memuat panorama...</span>
                  )}
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[9.5px] bg-emerald-700/85 border border-black/60 text-white">
                    MC {instance.minecraft_version} #{item.index + 1}
                  </span>
                </div>
                <div className="px-2 py-1.5 text-[10.5px] text-stone-300 truncate" title={item.label}>
                  {item.label}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#18181f] border border-[#2f2f39] px-3.5 py-3 text-[11px] text-stone-400">
          {mcPanoramaLoading
            ? `Mengambil panorama resmi Minecraft ${instance.minecraft_version}...`
            : `Panorama Minecraft ${instance.minecraft_version} belum tersedia di cache lokal${
                isOnline ? "" : " (Mode Offline)"
              }. Akan otomatis terisi saat online atau setelah instance di-install.`}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-3 bg-[#141418] border border-[#2f2f38] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-orange-300 inline-flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5" />
          <span>MULTI-BACKGROUND SLIDESHOW ({headerCountLabel})</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-stone-300">
            <span>Ganti tiap:</span>
            <select
              value={instance.hero_bg_interval_secs || 8}
              onChange={(e) =>
                onUpdateInstance(instance.id, {
                  hero_bg_interval_secs: Number(e.target.value),
                })
              }
              className="bg-[#1b1b22] border border-[#3a3a45] px-2 py-1 text-white outline-none"
            >
              {[3, 5, 8, 10, 15, 20, 30].map((s) => (
                <option key={s} value={s}>
                  {s} detik
                </option>
              ))}
            </select>
          </label>

          {useOfficial ? (
            <button
              type="button"
              disabled={!isOnline || officialLoading}
              onClick={() => refreshOfficial()}
              title={
                isOnline
                  ? "Sinkronkan ulang Official Background dari website PumpkinCraft"
                  : "Mode Offline: menampilkan cache Official Background terakhir"
              }
              className="px-2.5 py-1 bg-[#26262c] hover:bg-[#32323a] border border-[#3d3d46] text-stone-200 inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${officialLoading ? "animate-spin" : ""}`} />
              <span>{officialLoading ? "Memuat..." : "Refresh Official"}</span>
            </button>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => handleFilesSelected(e.target.files)}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="mc-small-green-btn px-3 py-1 text-white inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? "Menyimpan..." : "Upload Gambar"}</span>
              </button>

              <button
                type="button"
                onClick={() => api.openFolder("backgrounds", instance.id)}
                className="px-2.5 py-1 bg-[#26262c] hover:bg-[#32323a] border border-[#3d3d46] text-stone-200 inline-flex items-center gap-1"
                title={`Buka folder instances/${instance.id}/backgrounds/`}
              >
                <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                <span>Folder</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Official PumpkinCraft Background Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1a1a21] border border-[#2d2d37] px-3 py-2">
        <label className="inline-flex items-center gap-2 cursor-pointer text-stone-100">
          <input
            type="checkbox"
            checked={useOfficial}
            onChange={(e) =>
              onUpdateInstance(instance.id, {
                use_official_backgrounds: e.target.checked,
              })
            }
            className="accent-orange-500"
          />
          <Globe className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          <span>Official PumpkinCraft Background</span>
        </label>
        <span className="text-[10.5px] text-stone-400">
          {useOfficial
            ? "Otomatis sinkron dari website admin & fallback ke panorama Minecraft versi instance"
            : `Mode Kustom: pakai panorama resmi MC ${instance.minecraft_version} atau upload gambar sendiri`}
        </span>
      </div>

      {error && <div className="text-[11px] text-red-400">⚠ {error}</div>}

      {useOfficial ? (
        officialItems.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {officialItems.map((item, idx) => {
              const src = officialPreviews[item.filename] ?? null;
              return (
                <div
                  key={item.id}
                  className="bg-[#1b1b21] border border-orange-500/35 overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-video bg-[#101014] flex items-center justify-center overflow-hidden">
                    {src ? (
                      <img src={src} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-stone-500">Memuat cache...</span>
                    )}
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[9.5px] bg-orange-600/85 border border-black/60 text-white">
                      OFFICIAL #{idx + 1}
                    </span>
                  </div>
                  <div className="px-2 py-1.5 text-[10.5px] text-stone-200 truncate" title={item.title}>
                    {item.title}
                  </div>
                </div>
              );
            })}
          </div>
        ) : officialLoading ? (
          <div className="bg-[#18181f] border border-[#2f2f39] px-3.5 py-3 text-[11px] text-stone-400">
            Mengambil daftar Official PumpkinCraft Background dari website...
          </div>
        ) : (
          renderMcPanoramaGrid(
            `Official Background belum tersedia di website/cache. Otomatis memakai panorama resmi Minecraft ${instance.minecraft_version}:`
          )
        )
      ) : customBackgrounds.length > 0 ? (
        /* User Uploaded Custom Backgrounds (deleting all returns to MC version panorama) */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {customBackgrounds.map((bg, idx) => {
            const src = resolveSrc(bg);
            return (
              <div
                key={`${bg}-${idx}`}
                className="bg-[#1b1b21] border border-[#34343f] overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-[#101014] flex items-center justify-center overflow-hidden">
                  {src ? (
                    <img src={src} alt={labelFor(bg)} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-stone-500">Memuat...</span>
                  )}
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[9.5px] bg-black/75 border border-white/15 text-stone-200">
                    #{idx + 1}
                  </span>
                </div>
                <div className="px-2 py-1.5 flex items-center justify-between gap-1 text-[10.5px]">
                  <span className="text-stone-300 truncate" title={labelFor(bg)}>
                    {labelFor(bg)}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBackground(idx, -1)}
                      className="p-0.5 text-stone-400 hover:text-white disabled:opacity-25"
                      title="Geser kiri"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === customBackgrounds.length - 1}
                      onClick={() => moveBackground(idx, 1)}
                      className="p-0.5 text-stone-400 hover:text-white disabled:opacity-25"
                      title="Geser kanan"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBackground(idx)}
                      className="p-0.5 text-stone-400 hover:text-red-400"
                      title="Hapus background (hapus semua untuk kembali ke panorama MC)"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        renderMcPanoramaGrid(
          `Default otomatis: Panorama resmi title-screen Minecraft ${instance.minecraft_version}. Upload gambar sendiri kapan saja untuk menggantinya.`
        )
      )}
    </div>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}
