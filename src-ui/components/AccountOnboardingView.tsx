import { Check, Copy, Crown, ExternalLink, ShieldCheck, User, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { api, validateOfflineUsername } from "../lib/api";
import { useSkinHead } from "../lib/sessionCache";
import { playSuccess } from "../lib/sfx";
import type { LauncherConfig, RuntimeSnapshot, SkinVariant } from "../types";

interface AccountOnboardingViewProps {
  snapshot: RuntimeSnapshot;
  onConfigReplaced: (cfg: LauncherConfig) => void;
  onLoginMicrosoft: () => void;
  onOpenExternal: (url: string) => void;
}

const ACCENT_SWATCHES = [
  { hex: "#f97316", label: "Pumpkin" },
  { hex: "#46a832", label: "Emerald" },
  { hex: "#38bdf8", label: "Diamond" },
  { hex: "#a855f7", label: "Amethyst" },
  { hex: "#ef4444", label: "Redstone" },
];

export function AccountOnboardingView({
  snapshot,
  onConfigReplaced,
  onLoginMicrosoft,
  onOpenExternal,
}: AccountOnboardingViewProps) {
  const [kind, setKind] = useState<"Offline" | "Microsoft">("Offline");
  const [username, setUsername] = useState("");
  const [debouncedName, setDebouncedName] = useState("");
  const [skinVariant, setSkinVariant] = useState<SkinVariant>("classic");
  const [accent, setAccent] = useState("#f97316");
  const [submitting, setSubmitting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const trimmed = username.trim();
  const validationErr = trimmed.length > 0 ? validateOfflineUsername(trimmed) : null;

  useEffect(() => {
    if (trimmed.length < 3 || validateOfflineUsername(trimmed)) {
      setDebouncedName("");
      return;
    }
    const t = window.setTimeout(() => setDebouncedName(trimmed), 450);
    return () => window.clearTimeout(t);
  }, [trimmed]);

  const previewSkinHead = useSkinHead(debouncedName);

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleSubmitOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const err = validateOfflineUsername(trimmed);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setSubmitting(true);
    try {
      const updated = await api.addOfflineAccount({
        username: trimmed,
        skinVariant,
        accentColor: accent,
        cape: "auto",
      });
      playSuccess();
      onConfigReplaced(updated);
    } catch (e2) {
      setErrorMsg(String(e2));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#121216] text-stone-100 flex flex-col">
      {/* Full-bleed atmospheric pixel night sky backdrop */}
      <img
        src="/assets/discord_sky.png"
        alt=""
        className="absolute inset-0 w-full h-full object-cover object-center scale-[1.02] opacity-40 pixelated pointer-events-none"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(circle at 50% 42%, rgba(249,115,22,0.14) 0%, rgba(14,14,18,0.88) 58%, rgba(10,10,14,0.98) 100%)",
        }}
      />
      <div className="relative z-10 pixel-checker-strip w-full shrink-0" aria-hidden="true" />

      {/* Centered First-Time Account Registration Card */}
      <div className="relative z-10 flex-1 overflow-y-auto flex items-center justify-center p-6">
        <div className="w-full max-w-[540px] bg-[#18181f]/95 border-2 border-stone-600 shadow-[0_28px_70px_rgba(0,0,0,0.88),inset_0_2px_0_rgba(255,255,255,0.12)] overflow-hidden">
          {/* Header Banner */}
          <div className="bg-[#21212a] border-b-2 border-stone-800 px-6 py-4 flex items-center gap-3.5">
            <img
              src="/assets/brand.png"
              alt="Pumpkin Launcher"
              className="w-12 h-12 object-contain pixelated shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]"
            />
            <div className="min-w-0">
              <div className="text-[10px] tracking-[0.2em] text-orange-400">
                SELAMAT DATANG • LANGKAH PERTAMA
              </div>
              <h1 className="font-minecrafter text-2xl leading-tight text-white tracking-wider mt-0.5">
                PUMPKIN LAUNCHER
              </h1>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Daftarkan minimal 1 akun terlebih dahulu untuk masuk ke launcher.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5 text-xs">
            {/* Account Type Selector */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-sfx="tab"
                onClick={() => {
                  setKind("Offline");
                  setErrorMsg(null);
                }}
                className={`p-3 border-2 text-left transition-colors ${
                  kind === "Offline"
                    ? "bg-orange-600/20 border-orange-500 text-white"
                    : "bg-stone-950 border-stone-800 text-stone-300 hover:bg-[#202029]"
                }`}
              >
                <div className="flex items-center gap-1.5 text-orange-300">
                  <User className="w-4 h-4" />
                  <span>Cracked (Offline)</span>
                </div>
                <div className="text-[10.5px] text-stone-400 mt-1">
                  Langsung siap main di SkyCore-Auth
                </div>
              </button>

              <button
                type="button"
                data-sfx="tab"
                onClick={() => {
                  setKind("Microsoft");
                  setErrorMsg(null);
                }}
                className={`p-3 border-2 text-left transition-colors ${
                  kind === "Microsoft"
                    ? "bg-sky-600/20 border-sky-400 text-white"
                    : "bg-stone-950 border-stone-800 text-stone-300 hover:bg-[#202029]"
                }`}
              >
                <div className="flex items-center gap-1.5 text-sky-300">
                  <Crown className="w-4 h-4" />
                  <span>Premium (Microsoft)</span>
                </div>
                <div className="text-[10.5px] text-stone-400 mt-1">
                  Login resmi Microsoft + skin &amp; cape asli
                </div>
              </button>
            </div>

            {(errorMsg || snapshot.last_error) && (
              <div className="bg-red-950/85 border-2 border-red-700 px-3.5 py-2.5 text-red-200">
                ⚠ {errorMsg || snapshot.last_error}
              </div>
            )}

            {kind === "Offline" ? (
              <form onSubmit={handleSubmitOffline} className="space-y-4">
                {/* Live Skin Head Preview + Username Input */}
                <div className="flex items-center gap-3.5 bg-stone-950/90 border-2 border-stone-800 p-3.5">
                  <div
                    className="w-16 h-16 shrink-0 bg-[#181820] border-2 flex items-center justify-center overflow-hidden"
                    style={{
                      borderColor: accent,
                      boxShadow: `0 0 18px ${accent}33`,
                    }}
                  >
                    <img
                      src={previewSkinHead ?? "/assets/default_avatar.png"}
                      alt="Preview Skin"
                      className="w-14 h-14 pixelated"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <label className="text-stone-300 block">Username Minecraft:</label>
                    <input
                      type="text"
                      maxLength={16}
                      required
                      autoFocus
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        setErrorMsg(null);
                      }}
                      placeholder="Contoh: LowScarlet (3-16 karakter)"
                      className="w-full bg-[#121216] border-2 border-stone-700 px-3 py-2 text-white outline-none focus:border-[#46a832]"
                    />
                    {validationErr ? (
                      <div className="text-[10.5px] text-red-400">{validationErr}</div>
                    ) : (
                      <div className="text-[10px] text-stone-500">
                        Hanya huruf, angka, dan underscore (_).
                      </div>
                    )}
                  </div>
                </div>

                {/* Model Fallback & Aura Accent */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label className="text-stone-300 block">Model Fallback:</label>
                    <select
                      value={skinVariant}
                      onChange={(e) => setSkinVariant(e.target.value as SkinVariant)}
                      className="w-full bg-stone-950 border-2 border-stone-700 px-2.5 py-2 text-white outline-none"
                    >
                      <option value="classic">Classic (Steve)</option>
                      <option value="slim">Slim (Alex)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-stone-300 block">Warna Aura Kartu:</label>
                    <div className="flex items-center gap-2 pt-1">
                      {ACCENT_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          onClick={() => setAccent(sw.hex)}
                          title={sw.label}
                          className={`w-7 h-7 border-2 transition-transform ${
                            accent === sw.hex ? "border-white scale-110" : "border-black"
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  data-sfx="none"
                  disabled={submitting || trimmed.length < 3 || Boolean(validationErr)}
                  className="mc-play-btn w-full h-[50px] text-sm tracking-[0.14em] text-white inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{submitting ? "MENYIMPAN AKUN..." : "DAFTARKAN & MASUK LAUNCHER"}</span>
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="bg-stone-950 border-2 border-stone-800 p-4 text-stone-300 leading-relaxed space-y-2">
                  {!snapshot.is_online ? (
                    <div className="text-red-300">
                      Perangkat sedang dalam <b>Mode Offline</b>. Login Microsoft membutuhkan
                      koneksi internet — gunakan tab <b>Cracked (Offline)</b> untuk langsung masuk.
                    </div>
                  ) : (
                    <div>
                      Klik tombol di bawah untuk login akun <b>Microsoft / Minecraft Premium</b>{" "}
                      menggunakan Device Code Flow. Setelah selesai di browser, kamu akan langsung
                      masuk ke launcher.
                    </div>
                  )}
                </div>

                {snapshot.device_code && (
                  <div className="bg-[#121822] border-2 border-sky-500 p-4 space-y-2.5">
                    <div className="text-sky-300">
                      Masukkan kode ini di halaman login Microsoft:
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-lg text-white tracking-widest px-3 py-1 bg-[#1b1b22] border-2 border-sky-400">
                        {snapshot.device_code.user_code}
                      </span>
                      <button
                        type="button"
                        data-sfx="success"
                        onClick={() => copyCode(snapshot.device_code!.user_code)}
                        className="pixel-btn px-3 py-1.5 bg-[#2a2a33] hover:bg-[#383844] text-white inline-flex items-center gap-1.5"
                      >
                        {copiedCode ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedCode ? "Disalin" : "Copy Kode"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenExternal(snapshot.device_code!.verification_uri)}
                        className="pixel-btn px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-black inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Browser</span>
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={snapshot.busy || !snapshot.is_online}
                  onClick={onLoginMicrosoft}
                  className="pixel-btn w-full py-3 bg-sky-600 hover:bg-sky-500 text-white text-sm tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {!snapshot.is_online
                      ? "OFFLINE (BUTUH INTERNET)"
                      : snapshot.busy
                      ? "MENUNGGU LOGIN MICROSOFT..."
                      : "LOGIN MICROSOFT"}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="bg-[#131318] border-t-2 border-stone-800 px-6 py-2.5 text-[10px] text-stone-500 flex items-center justify-between">
            <span>© PumpkinProject 2017 - Latest</span>
            <span>Kamu bisa menambah atau mengganti akun kapan saja di Dressing Room</span>
          </div>
        </div>
      </div>
    </div>
  );
}
