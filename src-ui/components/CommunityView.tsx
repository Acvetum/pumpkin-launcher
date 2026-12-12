import { RefreshCw, Sparkles, Volume2, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { DiscordWidgetData } from "../types";

interface CommunityViewProps {
  isOnline: boolean;
  onCheckConnectivity: () => void;
  onOpenExternal: (url: string) => void;
}

type MemberFilter = "members" | "bots" | "all";

const STATUS_COLORS: Record<string, string> = {
  online: "bg-emerald-400",
  idle: "bg-amber-400",
  dnd: "bg-red-500",
};

const FALLBACK_DISCORD: DiscordWidgetData = {
  id: "637896558435893248",
  name: "Pumpkin Project Community",
  instant_invite: "https://discord.com/invite/re4WNZVY",
  presence_count: 0,
  channels: [],
  members: [],
};

const FLOAT_POSITIONS = [
  "top-8 left-6 animate-pixel-float",
  "top-32 left-20 animate-pixel-float-slow",
  "bottom-28 left-8 animate-pixel-float-slow",
  "bottom-8 left-24 animate-pixel-float",
  "top-10 right-8 animate-pixel-float-slow",
  "top-36 right-20 animate-pixel-float",
  "bottom-28 right-8 animate-pixel-float",
  "bottom-10 right-24 animate-pixel-float-slow",
];

// Client-side cache so returning to Community renders instantly without layout jumps
let cachedDiscordData: DiscordWidgetData | null = null;
let inflightDiscordFetch: Promise<DiscordWidgetData> | null = null;

export function prefetchDiscordWidget(): Promise<DiscordWidgetData> {
  if (!inflightDiscordFetch) {
    inflightDiscordFetch = api
      .fetchDiscordWidget()
      .then((fresh) => {
        cachedDiscordData = fresh;
        return fresh;
      })
      .finally(() => {
        inflightDiscordFetch = null;
      });
  }
  return inflightDiscordFetch;
}

export function CommunityView({
  isOnline,
  onCheckConnectivity,
  onOpenExternal,
}: CommunityViewProps) {
  const [data, setData] = useState<DiscordWidgetData | null>(cachedDiscordData);
  const [refreshing, setRefreshing] = useState(cachedDiscordData === null);
  const [filter, setFilter] = useState<MemberFilter>("members");

  const refresh = async (force = false) => {
    if (!isOnline) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    try {
      const fresh = force ? await api.fetchDiscordWidget() : await prefetchDiscordWidget();
      cachedDiscordData = fresh;
      setData(fresh);
    } catch {
      if (!cachedDiscordData) {
        setData(FALLBACK_DISCORD);
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isOnline) {
      refresh(false);
    } else {
      setRefreshing(false);
    }
  }, [isOnline]);

  if (!isOnline) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-[#0f0f14] text-center">
        <div className="max-w-md bg-[#181820] border-2 border-stone-700 p-7 space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto bg-red-950/70 border-2 border-red-700/80 flex items-center justify-center">
            <WifiOff className="w-7 h-7 text-red-400" />
          </div>
          <div className="text-sm text-white tracking-wider">COMMUNITY MEMBUTUHKAN INTERNET</div>
          <p className="text-xs text-stone-400 leading-relaxed">
            Halaman Community Discord dinonaktifkan sementara karena perangkat sedang berada dalam{" "}
            <span className="text-red-300">Mode Offline</span>.
          </p>
          <button
            type="button"
            onClick={onCheckConnectivity}
            className="pixel-btn px-4 py-2 bg-[#3a8626] hover:bg-[#469d2f] text-white text-xs inline-flex items-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Cek Koneksi Ulang</span>
          </button>
        </div>
      </div>
    );
  }

  const isInitialSkeleton = data === null;
  const resolved = data ?? FALLBACK_DISCORD;

  const { bgAvatars, humanCount, botCount, filteredMembers, activities } = useMemo(() => {
    const humans = resolved.members.filter((m) => !m.is_bot);
    const bots = resolved.members.filter((m) => m.is_bot);
    const list =
      filter === "members" ? humans : filter === "bots" ? bots : resolved.members;
    const activeList = resolved.members.filter(
      (m) => Boolean(m.game_name) || Boolean(m.voice_channel_name)
    );
    const avatars = humans.length > 0 ? humans.slice(0, 8) : resolved.members.slice(0, 8);
    return {
      bgAvatars: avatars,
      humanCount: humans.length,
      botCount: bots.length,
      filteredMembers: list,
      activities: activeList,
    };
  }, [resolved.members, filter]);

  const inviteUrl = resolved.instant_invite || FALLBACK_DISCORD.instant_invite;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0b0a0e]">
      <div className="pixel-checker-strip w-full" aria-hidden="true" />

      {/* PumpkinCraft Website-Style Discord Community Section */}
      <section className="relative min-h-[calc(100%-8px)] overflow-hidden pixel-discord-sky py-10 px-6 flex items-center justify-center">
        {/* Corner Pixel Studs */}
        <span className="absolute top-3 left-3 w-2.5 h-2.5 bg-orange-500 border border-black" />
        <span className="absolute top-3 right-3 w-2.5 h-2.5 bg-orange-500 border border-black" />
        <span className="absolute bottom-3 left-3 w-2.5 h-2.5 bg-orange-500 border border-black" />
        <span className="absolute bottom-3 right-3 w-2.5 h-2.5 bg-orange-500 border border-black" />

        {/* Floating Discord Member Avatar Ornaments (Smooth Fade-In / Skeleton Placeholders) */}
        <div
          className={`hidden xl:block pointer-events-none select-none transition-opacity duration-500 ${
            isInitialSkeleton ? "opacity-40" : "opacity-100"
          }`}
          aria-hidden="true"
        >
          {FLOAT_POSITIONS.map((posClass, idx) => {
            if (isInitialSkeleton) {
              return (
                <div key={`skel-orb-${idx}`} className={`absolute z-0 ${posClass}`}>
                  <div className="bg-stone-950/80 p-1 border-2 border-stone-700">
                    <div className="w-10 h-10 bg-stone-800 animate-pulse" />
                  </div>
                </div>
              );
            }
            if (bgAvatars.length === 0) return null;
            const member = bgAvatars[idx % bgAvatars.length];
            const statusDot = STATUS_COLORS[member.status] || "bg-stone-400";
            return (
              <div
                key={`${member.id}-${idx}`}
                className={`absolute z-0 opacity-85 ${posClass}`}
              >
                <div className="relative bg-stone-950/90 p-1 border-2 border-stone-600 shadow-lg">
                  <img
                    src={member.avatar_url || "/assets/default_avatar_discord.png"}
                    alt=""
                    className="w-10 h-10 object-cover pixelated"
                  />
                  <span
                    className={`absolute -bottom-1 -right-1 w-2.5 h-2.5 border border-black ${statusDot}`}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Center Community Header + Live Pixel Discord Widget */}
        <div className="relative z-10 w-full max-w-2xl mx-auto text-center">
          <div className="flex items-center justify-center gap-4 mb-3">
            <img
              src="/assets/discord_coin.png"
              alt=""
              className="w-7 h-7 object-contain pixelated animate-pixel-float-slow"
            />
            <img
              src="/assets/discord.png"
              alt="Discord"
              className="w-12 h-12 bg-orange-500 p-2 pixel-btn pixelated"
            />
            <img
              src="/assets/gifts.png"
              alt=""
              className="w-7 h-7 object-contain pixelated animate-pixel-float"
            />
          </div>

          <h2 className="font-minecrafter hero-title-shadow text-2xl sm:text-3xl text-white tracking-wider">
            Join our community on discord!
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-stone-300">
            Join us on discord! Connect with fellow Minecraft players and gamers
          </p>

          {/* PixelDiscordWidget with Smooth Skeleton Progress */}
          <div className="mt-6 bg-stone-950/95 border-2 border-stone-700 shadow-2xl text-left overflow-hidden">
            {/* Pixel Indigo Header */}
            <div className="relative bg-indigo-600 border-b-2 border-stone-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              {/* Thin Animated Skeleton Progress Line while fetching */}
              {refreshing && (
                <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-indigo-950 overflow-hidden">
                  <div className="h-full w-1/2 bg-gradient-to-r from-orange-400 via-amber-300 to-orange-500 animate-pulse" />
                </div>
              )}

              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/assets/discord.png"
                  alt="Discord"
                  className="w-7 h-7 object-contain bg-orange-500 p-1 border border-black/40 pixelated shrink-0"
                />
                {isInitialSkeleton ? (
                  <div className="h-4 w-48 bg-indigo-400/40 animate-pulse" />
                ) : (
                  <span className="text-white text-sm truncate">{resolved.name}</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isInitialSkeleton ? (
                  <div className="h-6 w-36 bg-black/35 border border-white/15 animate-pulse" />
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs bg-black/40 border border-white/20 px-2.5 py-1 text-white">
                    <span className="w-2 h-2 bg-emerald-400 animate-pulse" />
                    <span>{resolved.presence_count} Members Online</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => refresh(true)}
                  disabled={refreshing}
                  title="Refresh Discord status"
                  className="p-1.5 bg-black/40 hover:bg-black/60 border border-white/20 text-white transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {/* 2-Column Body: Stable Height Skeleton -> Smooth Fade-In Content */}
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y-2 md:divide-y-0 md:divide-x-2 divide-stone-800">
              {/* Left: Activity */}
              <div className="p-4 min-h-[268px]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-orange-400">
                    <Sparkles className="w-3 h-3" />
                    <span>Activity — {isInitialSkeleton ? "..." : activities.length}</span>
                  </span>
                  <span className="text-[10px] text-stone-500">Playing &amp; In Voice</span>
                </div>

                {isInitialSkeleton ? (
                  <div className="space-y-2.5">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="bg-black/55 border-2 border-stone-800 p-2.5 flex items-center justify-between gap-2.5 animate-pulse"
                      >
                        <div className="flex items-center gap-2.5 flex-1">
                          <div className="w-8 h-8 bg-stone-800 shrink-0" />
                          <div className="space-y-1.5 flex-1">
                            <div className="h-3 w-24 bg-stone-800" />
                            <div className="h-2.5 w-32 bg-stone-800/80" />
                          </div>
                        </div>
                        <div className="w-7 h-7 bg-stone-800/70 shrink-0" />
                      </div>
                    ))}
                  </div>
                ) : activities.length > 0 ? (
                  <ul className="space-y-2 max-h-56 overflow-y-auto pr-1 transition-opacity duration-300">
                    {activities.map((member) => {
                      const statusColor = STATUS_COLORS[member.status] || "bg-stone-400";
                      return (
                        <li
                          key={`activity-${member.id}`}
                          className="bg-black/60 border-2 border-stone-800 hover:border-orange-500/50 transition-colors p-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative shrink-0">
                              <img
                                src={member.avatar_url || "/assets/default_avatar_discord.png"}
                                alt={member.username}
                                className="w-8 h-8 object-cover border border-stone-700 pixelated"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 border border-black ${statusColor}`}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs text-white truncate">
                                  {member.username}
                                </span>
                                {member.is_bot && (
                                  <span className="text-[9px] uppercase px-1 bg-indigo-600/80 text-white shrink-0">
                                    BOT
                                  </span>
                                )}
                              </div>
                              {member.game_name && (
                                <p className="text-[11px] text-stone-200 truncate">
                                  {member.game_name}
                                </p>
                              )}
                              {member.voice_channel_name && (
                                <p className="text-[10.5px] text-emerald-400 inline-flex items-center gap-1 truncate">
                                  <Volume2 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    In voice: {member.voice_channel_name}
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>

                          <img
                            src={
                              member.voice_channel_name && !member.game_name
                                ? "/assets/campfire.png"
                                : "/assets/master_play_nintendo.png"
                            }
                            alt=""
                            className="w-7 h-7 object-contain shrink-0 pixelated opacity-90"
                          />
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="bg-black/50 border border-stone-800 p-4 text-xs text-stone-400">
                    No active game or voice activity right now.
                  </div>
                )}
              </div>

              {/* Right: Online Members */}
              <div className="p-4 min-h-[268px]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] uppercase tracking-wider text-orange-400">
                    Online Now
                  </span>

                  <div className="flex items-center gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setFilter("members")}
                      className={`px-2 py-0.5 border transition-colors ${
                        filter === "members"
                          ? "bg-orange-500 border-orange-400 text-white"
                          : "bg-black/60 border-stone-800 text-stone-400 hover:text-white"
                      }`}
                    >
                      Members ({isInitialSkeleton ? "-" : humanCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilter("bots")}
                      className={`px-2 py-0.5 border transition-colors ${
                        filter === "bots"
                          ? "bg-indigo-600 border-indigo-400 text-white"
                          : "bg-black/60 border-stone-800 text-stone-400 hover:text-white"
                      }`}
                    >
                      Bots ({isInitialSkeleton ? "-" : botCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilter("all")}
                      className={`px-2 py-0.5 border transition-colors ${
                        filter === "all"
                          ? "bg-stone-700 border-stone-500 text-white"
                          : "bg-black/60 border-stone-800 text-stone-400 hover:text-white"
                      }`}
                    >
                      All ({isInitialSkeleton ? "-" : resolved.members.length})
                    </button>
                  </div>
                </div>

                {isInitialSkeleton ? (
                  <div className="space-y-2">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 bg-black/50 border border-stone-800 px-2.5 py-2 animate-pulse"
                      >
                        <div className="flex items-center gap-2 flex-1">
                          <div className="w-6 h-6 bg-stone-800 shrink-0" />
                          <div className="h-3 w-28 bg-stone-800" />
                        </div>
                        <div className="h-3 w-14 bg-stone-800/70" />
                      </div>
                    ))}
                  </div>
                ) : filteredMembers.length > 0 ? (
                  <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1 transition-opacity duration-300">
                    {filteredMembers.map((member) => {
                      const statusColor = STATUS_COLORS[member.status] || "bg-stone-400";
                      return (
                        <li
                          key={member.id}
                          className="flex items-center justify-between gap-2 text-xs bg-black/50 border border-stone-800 px-2.5 py-1.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="relative shrink-0">
                              <img
                                src={member.avatar_url || "/assets/default_avatar_discord.png"}
                                alt={member.username}
                                className="w-6 h-6 object-cover border border-stone-700 pixelated"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 border border-black ${statusColor}`}
                              />
                            </div>
                            <span className="text-stone-200 truncate">{member.username}</span>
                            {member.is_bot && (
                              <span className="text-[9px] uppercase px-1 py-0.5 bg-indigo-600/80 border border-indigo-400/50 text-white shrink-0">
                                BOT
                              </span>
                            )}
                          </div>

                          {member.voice_channel_name ? (
                            <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 truncate max-w-[110px] shrink-0">
                              In Voice
                            </span>
                          ) : member.game_name ? (
                            <span className="text-[10px] text-orange-300 bg-orange-500/10 border border-orange-500/25 px-1.5 py-0.5 truncate max-w-[110px] shrink-0">
                              {member.game_name}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="bg-black/50 border border-stone-800 p-4 text-xs text-stone-500">
                    No {filter === "bots" ? "bots" : "members"} online right now.
                  </div>
                )}
              </div>
            </div>

            {/* Pixel Footer */}
            <div className="bg-black/90 border-t-2 border-stone-800 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-stone-400">
                Hangout with Minecraft players &amp; fellow gamers
              </span>
              <button
                type="button"
                onClick={() => onOpenExternal(inviteUrl)}
                className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-400 text-white text-xs px-4 py-2 pixel-btn"
              >
                <img
                  src="/assets/discord.png"
                  alt=""
                  className="w-4 h-4 object-contain pixelated"
                />
                <span>Join Discord</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
