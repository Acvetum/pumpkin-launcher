import {
  AlertTriangle,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { LauncherReleaseInfo, RuntimeSnapshot } from "../types";

interface UpdateModalProps {
  release: LauncherReleaseInfo;
  snapshot: RuntimeSnapshot;
  updating: boolean;
  error: string | null;
  onAutoUpdate: () => void;
  onManualDownload: (url: string) => void;
  onDismiss: () => void;
}

export function UpdateModal({
  release,
  snapshot,
  updating,
  error,
  onAutoUpdate,
  onManualDownload,
  onDismiss,
}: UpdateModalProps) {
  const canDismiss = !release.mandatory && !updating;
  const progressPct =
    snapshot.progress !== null ? Math.round(snapshot.progress * 100) : null;
  const gameRunning = snapshot.running_pid !== null;
  const hasDownloadUrl = Boolean(release.download_url?.trim());

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
      onClick={() => {
        if (canDismiss) onDismiss();
      }}
    >
      <div
        className={`w-full max-w-[500px] bg-[#17171d] border-2 shadow-[0_24px_64px_rgba(0,0,0,0.9),inset_0_2px_0_rgba(255,255,255,0.1)] overflow-hidden ${
          release.mandatory ? "border-orange-500" : "border-[#46a832]"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#202028] border-b-2 border-[#2e2e38] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/brand.png"
              alt="Pumpkin Launcher"
              className="w-10 h-10 object-contain pixelated shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[10px] tracking-widest">
                <span
                  className={
                    release.mandatory ? "text-orange-400" : "text-emerald-400"
                  }
                >
                  {release.mandatory ? "UPDATE WAJIB" : "UPDATE TERSEDIA"}
                </span>
                {release.download_sha256 && (
                  <span className="px-1.5 py-0.5 bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 inline-flex items-center gap-1">
                    <ShieldCheck className="w-2.5 h-2.5" />
                    <span>SHA-256</span>
                  </span>
                )}
              </div>
              <h2 className="text-base text-white tracking-wide mt-0.5 truncate">
                Pumpkin Launcher v{release.latest_version}
              </h2>
            </div>
          </div>

          {canDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup"
              className="p-1.5 text-stone-400 hover:text-white hover:bg-[#2c2c36] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 bg-[#121216] border border-[#343440] text-stone-300">
              Terpasang: v{release.current_version}
            </span>
            <span className="text-stone-500">→</span>
            <span className="px-2 py-0.5 bg-emerald-950/80 border border-emerald-500/70 text-emerald-300 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              <span>Terbaru: v{release.latest_version}</span>
            </span>
          </div>

          <div className="bg-[#121216] border border-[#2d2d37] p-3.5 text-stone-200 leading-relaxed space-y-1.5">
            <div>
              {release.release_notes ||
                "Versi baru Pumpkin Launcher telah dirilis dengan peningkatan fitur, stabilitas, dan perbaikan bug."}
            </div>
            <div className="text-[10.5px] text-stone-400">
              Data portable kamu (<code>instances/</code>, <code>configs/</code>, akun, &amp;
              screenshot) tetap 100% aman saat update.
            </div>
          </div>

          {gameRunning && (
            <div className="bg-amber-950/75 border border-amber-500/70 px-3.5 py-2.5 text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>Hentikan Minecraft terlebih dahulu sebelum menjalankan Auto-Update.</span>
            </div>
          )}

          {updating && (
            <div className="bg-[#121216] border border-[#383844] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-stone-200 truncate">{snapshot.phase}</span>
                <span className="text-emerald-300 shrink-0">
                  {snapshot.total_bytes > 0
                    ? `${(snapshot.downloaded_bytes / (1024 * 1024)).toFixed(1)} / ${(
                        snapshot.total_bytes /
                        (1024 * 1024)
                      ).toFixed(1)} MB${progressPct !== null ? ` (${progressPct}%)` : ""}`
                    : progressPct !== null
                    ? `${progressPct}%`
                    : "..."}
                </span>
              </div>
              <div className="w-full h-3 bg-[#1e1e26] border border-[#3a3a46] overflow-hidden">
                <div
                  className={`h-full bg-gradient-to-r from-[#2e741e] via-[#46a832] to-[#5cd444] transition-all duration-150 ${
                    progressPct === null ? "w-full opacity-40 animate-pulse" : ""
                  }`}
                  style={progressPct !== null ? { width: `${progressPct}%` } : undefined}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="bg-red-950/80 border border-red-700/80 px-3.5 py-2.5 text-red-200 space-y-1">
              <div>⚠ {error}</div>
              {hasDownloadUrl && (
                <div className="text-[10.5px] text-red-300/90">
                  Kamu tetap bisa mengunduh secara manual lewat tombol <b>Download Manual</b> di
                  bawah lalu menimpa <code>PumpkinLauncher.exe</code>.
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            {canDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="px-3.5 py-2 bg-[#23232b] hover:bg-[#2f2f39] border border-[#3d3d49] text-stone-300"
              >
                Nanti Saja
              </button>
            )}

            {hasDownloadUrl && (
              <button
                type="button"
                disabled={updating}
                onClick={() => onManualDownload(release.download_url)}
                className="px-3.5 py-2 bg-[#26262f] hover:bg-[#32323e] border border-[#424250] text-stone-100 inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <ExternalLink className="w-3.5 h-3.5 text-orange-400" />
                <span>Download Manual</span>
              </button>
            )}

            {hasDownloadUrl && (
              <button
                type="button"
                data-sfx="success"
                disabled={updating || !snapshot.is_online || gameRunning}
                onClick={onAutoUpdate}
                className="mc-small-green-btn px-4 py-2 text-white inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                {updating ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{updating ? "Mengunduh..." : "Update & Restart"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
