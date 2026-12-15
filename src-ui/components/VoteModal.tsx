import { Check, Copy, ExternalLink, RefreshCw, WifiOff, X } from "lucide-react";
import { useState } from "react";
import type { PumpkinServerHub } from "../types";

interface VoteModalProps {
  username: string;
  skinHead: string | null;
  isOnline: boolean;
  hub: PumpkinServerHub | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenExternal: (url: string) => void;
  onClose: () => void;
}

function extractDomain(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
}

export function VoteModal({
  username,
  skinHead,
  isOnline,
  hub,
  loading,
  onRefresh,
  onOpenExternal,
  onClose,
}: VoteModalProps) {
  const [copiedUser, setCopiedUser] = useState(false);
  const [openedUrls, setOpenedUrls] = useState<Record<string, boolean>>({});

  const sites = hub?.vote_sites ?? [];

  const handleCopyUsername = () => {
    navigator.clipboard.writeText(username);
    setCopiedUser(true);
    window.setTimeout(() => setCopiedUser(false), 1800);
  };

  const handleOpenVote = (href: string) => {
    setOpenedUrls((prev) => ({ ...prev, [href]: true }));
    onOpenExternal(href);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[500px] bg-[#17171d] border-2 border-[#46a832] shadow-[0_24px_64px_rgba(0,0,0,0.9),inset_0_2px_0_rgba(255,255,255,0.1)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#202028] border-b-2 border-[#2e2e38] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 bg-[#141418] border border-emerald-500/60 flex items-center justify-center">
              <img
                src="/assets/pumpkin_coin.png"
                alt="Vote Server"
                className="w-7 h-7 object-contain pixelated"
              />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] tracking-widest text-emerald-400">
                PUMPKINCRAFT • SERVER VOTE
              </div>
              <h2 className="text-base text-white tracking-wide mt-0.5 truncate">
                Vote Server ({sites.length} Link)
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!isOnline || loading}
              onClick={() => onRefresh()}
              title="Muat ulang daftar situs vote dari website Pumpkin"
              className="p-1.5 bg-[#262630] hover:bg-[#323240] border border-[#3c3c4a] text-stone-200 disabled:opacity-40 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="p-1.5 text-stone-400 hover:text-white hover:bg-[#2c2c36] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* 1-Click Copy Active Username Helper */}
          <div className="bg-[#121216] border border-[#2f2f3a] px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={skinHead ?? "/assets/default_avatar.png"}
                alt={username}
                className="w-7 h-7 pixelated shrink-0 border border-white/15"
              />
              <div className="min-w-0">
                <div className="text-[10px] text-stone-400">Username Akun Aktif:</div>
                <div className="text-xs text-white truncate">{username}</div>
              </div>
            </div>

            <button
              type="button"
              data-sfx="success"
              onClick={handleCopyUsername}
              className="px-3 py-1.5 bg-[#24242d] hover:bg-[#31313e] border border-[#3f3f4e] text-[11px] text-stone-100 inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {copiedUser ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Disalin!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-orange-400" />
                  <span>Copy Username</span>
                </>
              )}
            </button>
          </div>

          {!isOnline && (
            <div className="bg-amber-950/60 border border-amber-500/60 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Offline — butuh koneksi internet untuk membuka halaman vote.</span>
            </div>
          )}

          {/* Vote Sites List */}
          {loading && sites.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 bg-[#1c1c23] border border-[#2d2d37] animate-pulse"
                />
              ))}
            </div>
          ) : sites.length === 0 ? (
            <div className="bg-[#121216] border border-dashed border-[#343440] p-6 text-center text-stone-400 space-y-1.5">
              <div className="text-stone-200">Belum ada daftar situs vote yang tersedia.</div>
              <div className="text-[11px] text-stone-500">
                Pastikan link vote sudah diatur di website admin PumpkinCraft atau klik tombol
                Refresh saat online.
              </div>
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
              {sites.map((site, idx) => {
                const opened = Boolean(openedUrls[site.href]);
                return (
                  <div
                    key={`${site.name}-${idx}`}
                    className={`px-3.5 py-2.5 border flex items-center justify-between gap-3 transition-colors ${
                      opened
                        ? "bg-[#162217] border-emerald-600/60"
                        : "bg-[#1b1b22] border-[#31313d] hover:border-orange-500/50"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-[10px] text-stone-500 font-mono w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <img
                        src={isOnline && site.icon ? site.icon : "/assets/pumpkin_coin.png"}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = "/assets/pumpkin_coin.png";
                        }}
                        alt=""
                        className="w-6 h-6 object-contain pixelated shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{site.name}</span>
                          {opened && (
                            <span className="px-1.5 py-0.5 text-[9px] bg-emerald-950/90 border border-emerald-500/70 text-emerald-300 shrink-0">
                              DIBUKA
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-stone-400 truncate">
                          {extractDomain(site.href)}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => handleOpenVote(site.href)}
                      className="mc-small-green-btn px-3.5 py-1.5 text-[11px] text-white inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                    >
                      <span>Vote</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="text-[10.5px] text-stone-400 text-center pt-1">
            Daftar situs vote tersinkron otomatis dari website resmi Pumpkin Project.
          </div>
        </div>
      </div>
    </div>
  );
}
