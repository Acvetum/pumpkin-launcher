import { Coffee, ExternalLink, WifiOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AccountOnboardingView } from "./components/AccountOnboardingView";
import { AccountsView } from "./components/AccountsView";
import { CommunityView, prefetchDiscordWidget } from "./components/CommunityView";
import { InstancesView } from "./components/InstancesView";
import { NewsConsoleView, type UpdatesSubTab } from "./components/NewsConsoleView";
import { PlayView } from "./components/PlayView";
import { RustInstancesView } from "./components/RustInstancesView";
import { ScreenshotsView } from "./components/ScreenshotsView";
import { SettingsView } from "./components/SettingsView";
import { UpdateModal } from "./components/UpdateModal";
import { WorldMapView } from "./components/WorldMapView";
import {
  api,
  DEFAULT_WEB_URL,
  formatServerShort,
  getActiveAccount,
  getActiveInstanceFor,
  getInstancesFor,
  isPumpkinCraftServerAddress,
} from "./lib/api";
import {
  primeServerIconCache,
  sortInstances,
  usePatchNotes,
  useSkinHead,
} from "./lib/sessionCache";
import {
  playClick,
  playError,
  playLaunch,
  playSlide,
  playStop,
  playSuccess,
  playTab,
  playToggle,
  setSfxEnabled,
} from "./lib/sfx";
import type { Edition, InstanceProfile, LauncherConfig, RuntimeSnapshot } from "./types";

type SidebarSection = "java" | "rust" | "accounts" | "community" | "patch_notes" | "settings";
type EditionTab = "play" | "instances" | "screenshots" | "map";

const INITIAL_SNAPSHOT: RuntimeSnapshot = {
  is_online: true,
  discord_rpc_status: "disabled",
  busy: false,
  phase: "Siap dijalankan",
  progress: null,
  downloaded_bytes: 0,
  total_bytes: 0,
  running_pid: null,
  running_instance_id: null,
  running_edition: null,
  device_code: null,
  ms_account: null,
  authenticated_account_ids: [],
  server_status: { kind: "unknown" },
  last_error: null,
  logs: [],
};

export default function App() {
  const [config, setConfig] = useState<LauncherConfig | null>(null);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(INITIAL_SNAPSHOT);
  const [sidebar, setSidebar] = useState<SidebarSection>("java");
  const [lastEdition, setLastEdition] = useState<Edition>("Java");
  const [editionTab, setEditionTab] = useState<EditionTab>("play");
  const [updatesTab, setUpdatesTab] = useState<UpdatesSubTab>("patch_notes");
  const [modsInstanceId, setModsInstanceId] = useState<string | null>(null);
  const [installedInstanceIds, setInstalledInstanceIds] = useState<string[]>([]);
  const [checkingNet, setCheckingNet] = useState(false);
  const [donationDismissed, setDonationDismissed] = useState(false);
  const [updateModalDismissed, setUpdateModalDismissed] = useState(false);
  const [updatingLauncher, setUpdatingLauncher] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastErrorRef = useRef<string | null>(null);

  useEffect(() => {
    setSfxEnabled(config?.sound_effects ?? true);
  }, [config?.sound_effects]);

  useEffect(() => {
    if (snapshot.last_error && snapshot.last_error !== lastErrorRef.current) {
      playError();
    }
    lastErrorRef.current = snapshot.last_error;
  }, [snapshot.last_error]);

  // Global lightweight delegated pixel SFX for interactive buttons & checkboxes
  useEffect(() => {
    const onDocumentClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const checkbox = target.closest('input[type="checkbox"]') as HTMLInputElement | null;
      if (checkbox && !checkbox.disabled) {
        if (checkbox.dataset.sfx !== "none") {
          playToggle(checkbox.checked);
        }
        return;
      }
      const btn = target.closest("button") as HTMLButtonElement | null;
      if (!btn || btn.disabled) return;
      const kind = btn.dataset.sfx;
      if (kind === "none") return;
      if (kind === "play") playLaunch();
      else if (kind === "stop") playStop();
      else if (kind === "tab") playTab();
      else if (kind === "slide") playSlide();
      else if (kind === "success") playSuccess();
      else playClick();
    };
    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, []);

  const refreshInstalledInstances = () => {
    api
      .getInstalledInstances()
      .then(setInstalledInstanceIds)
      .catch(() => {});
  };

  const handleCheckConnectivity = async () => {
    setCheckingNet(true);
    try {
      await api.checkConnectivity();
    } catch {
      // ignore
    } finally {
      setCheckingNet(false);
    }
  };

  useEffect(() => {
    api.getConfig().then(setConfig);
    api.getSnapshot().then(setSnapshot);
    refreshInstalledInstances();
    // Warm up Discord widget in background when online so opening Community feels instant
    if (navigator.onLine) {
      prefetchDiscordWidget().catch(() => {});
    }

    const onNetworkEvent = () => {
      api.checkConnectivity().catch(() => {});
    };
    window.addEventListener("online", onNetworkEvent);
    window.addEventListener("offline", onNetworkEvent);

    let unlistenSnap: (() => void) | undefined;
    let unlistenCfg: (() => void) | undefined;
    api.onSnapshot((next) => setSnapshot(next)).then((fn) => {
      unlistenSnap = fn;
    });
    api.onConfig((next) => setConfig(next)).then((fn) => {
      unlistenCfg = fn;
    });

    return () => {
      window.removeEventListener("online", onNetworkEvent);
      window.removeEventListener("offline", onNetworkEvent);
      if (unlistenSnap) unlistenSnap();
      if (unlistenCfg) unlistenCfg();
    };
  }, []);

  useEffect(() => {
    if (!snapshot.busy) {
      refreshInstalledInstances();
    }
  }, [snapshot.busy, config?.instances.length]);

  const scheduleSave = (next: LauncherConfig) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      api.saveConfig(next).catch(() => {});
    }, 200);
  };

  const updateConfig = (patch: Partial<LauncherConfig>) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      scheduleSave(next);
      return next;
    });
  };

  const selectInstance = (id: string) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const target = prev.instances.find((i) => i.id === id);
      if (!target) return prev;
      const next: LauncherConfig =
        target.edition === "Rust"
          ? { ...prev, selected_rust_instance_id: id }
          : { ...prev, selected_instance_id: id };
      scheduleSave(next);
      if (target.server_address.trim()) {
        api.pingServer(target.server_address).catch(() => {});
      }
      return next;
    });
  };

  const updateInstance = (id: string, patch: Partial<InstanceProfile>) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next: LauncherConfig = {
        ...prev,
        instances: prev.instances.map((inst) =>
          inst.id === id ? { ...inst, ...patch } : inst
        ),
      };
      scheduleSave(next);
      return next;
    });
  };

  const switchEdition = (nextEdition: "java" | "rust") => {
    if (nextEdition === "rust") return;
    const ed: Edition = "Java";
    setSidebar(nextEdition);
    setLastEdition(ed);
    setModsInstanceId(null);
    if (config) {
      const target = getActiveInstanceFor(config, ed);
      if (target.server_address.trim()) {
        api.pingServer(target.server_address).catch(() => {});
      }
    }
  };

  const handleLaunch = async (instanceId?: string) => {
    if (!config) return;
    const ed: Edition = sidebar === "rust" ? "Rust" : lastEdition;
    const defaultId =
      ed === "Rust" ? config.selected_rust_instance_id : config.selected_instance_id;
    const targetId = instanceId ?? defaultId;
    const target = config.instances.find((i) => i.id === targetId);
    let nextCfg = config;
    if (target) {
      nextCfg =
        target.edition === "Rust"
          ? { ...config, selected_rust_instance_id: target.id }
          : { ...config, selected_instance_id: target.id };
      setConfig(nextCfg);
    }
    await api.saveConfig(nextCfg);
    await api.launchGame(targetId);
  };

  const openInstancesList = () => {
    if (sidebar !== "java" && sidebar !== "rust") {
      setSidebar(lastEdition === "Rust" ? "rust" : "java");
    }
    setEditionTab("instances");
    setModsInstanceId(null);
  };

  const openModsInInstances = (instanceId: string) => {
    selectInstance(instanceId);
    setSidebar("java");
    setLastEdition("Java");
    setEditionTab("instances");
    setModsInstanceId(instanceId);
  };

  const activeServerAddr = config
    ? getActiveInstanceFor(config, lastEdition).server_address.trim()
    : "";
  const activeAccountUsername =
    config && config.accounts.length > 0 ? getActiveAccount(config).username : "";
  const activeSkinHead = useSkinHead(activeAccountUsername);
  const {
    feed: patchNotesFeed,
    loading: loadingPatchNotes,
    refresh: refreshPatchNotesFeed,
  } = usePatchNotes(snapshot.is_online);

  const latestPatchNoteId = patchNotesFeed?.notes[0]?.id ?? "";
  const hasLauncherUpdate = Boolean(patchNotesFeed?.release.update_available);
  const hasUnreadPatchNote = Boolean(
    latestPatchNoteId &&
      config &&
      config.last_seen_patch_note_id !== latestPatchNoteId
  );

  const handleInstallLauncherUpdate = async () => {
    const rel = patchNotesFeed?.release;
    if (!rel?.download_url?.trim() || updatingLauncher) return;
    setUpdatingLauncher(true);
    setUpdateError(null);
    try {
      await api.installLauncherUpdate(rel.download_url, rel.download_sha256);
    } catch (err) {
      setUpdateError(String(err));
      setUpdatingLauncher(false);
    }
  };

  // Automatically mark the latest patch note as seen once user views the Patch Notes tab
  useEffect(() => {
    if (
      sidebar === "patch_notes" &&
      updatesTab === "patch_notes" &&
      latestPatchNoteId &&
      config &&
      config.last_seen_patch_note_id !== latestPatchNoteId
    ) {
      updateConfig({ last_seen_patch_note_id: latestPatchNoteId });
    }
  }, [sidebar, updatesTab, latestPatchNoteId, config?.last_seen_patch_note_id]);

  useEffect(() => {
    if (!activeServerAddr) return;
    const t = window.setTimeout(() => {
      api.pingServer(activeServerAddr).catch(() => {});
    }, 450);
    return () => window.clearTimeout(t);
  }, [activeServerAddr]);

  useEffect(() => {
    if (!activeServerAddr) return;
    if (snapshot.server_status.kind === "online") {
      primeServerIconCache(activeServerAddr, snapshot.server_status.favicon ?? null);
    }
  }, [activeServerAddr, snapshot.server_status]);

  useEffect(() => {
    if (!config) return;
    const screen =
      config.accounts.length === 0
        ? "onboarding"
        : sidebar === "java" || sidebar === "rust"
        ? editionTab === "instances" && modsInstanceId
          ? "mods"
          : editionTab
        : sidebar;
    api.setDiscordScreen(screen).catch(() => {});
  }, [config?.accounts.length, sidebar, editionTab, modsInstanceId]);

  if (!config) {
    return (
      <div className="h-screen w-screen bg-[#141416] flex items-center justify-center text-sm text-stone-400">
        Memuat Pumpkin Launcher...
      </div>
    );
  }

  if (config.accounts.length === 0) {
    return (
      <AccountOnboardingView
        snapshot={snapshot}
        onConfigReplaced={setConfig}
        onLoginMicrosoft={() => api.loginMicrosoft(undefined)}
        onOpenExternal={(url) => api.openExternalUrl(url)}
      />
    );
  }

  const activeEdition: Edition =
    sidebar === "rust" ? "Rust" : sidebar === "java" ? "Java" : lastEdition;
  const isEditionView = sidebar === "java" || sidebar === "rust";
  const editionInstances = sortInstances(getInstancesFor(config, activeEdition));
  const activeInstance = getActiveInstanceFor(config, activeEdition);
  const showPumpkinMapTab =
    sidebar === "java" && isPumpkinCraftServerAddress(activeInstance.server_address);
  const effectiveEditionTab: EditionTab =
    editionTab === "map" && !showPumpkinMapTab ? "play" : editionTab;
  const activeAccount = getActiveAccount(config);
  const avatarSrc = activeSkinHead ?? "/assets/default_avatar.png";

  const activeAccountKind =
    activeAccount.kind === "Microsoft"
      ? snapshot.authenticated_account_ids.includes(activeAccount.id)
        ? "Premium • Signed In"
        : "Premium • Sign In"
      : "Cracked / Offline";

  return (
    <div className="h-screen w-screen flex bg-[#171719] text-stone-100 overflow-hidden">
      {/* Official Minecraft Launcher Left Sidebar */}
      <aside className="w-[244px] shrink-0 bg-[#141416] border-r border-[#0c0c0e] flex flex-col">
        {/* Account Switcher Card (Opens Dressing Room Accounts Page) */}
        <div className="p-2.5">
          <button
            type="button"
            onClick={() => {
              setSidebar("accounts");
              setModsInstanceId(null);
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 border transition-colors text-left ${
              sidebar === "accounts"
                ? "bg-[#262730] border-[#46a832]"
                : "bg-[#1d1d20] hover:bg-[#2a2a30] border-[#313137]"
            }`}
          >
            <img
              src={avatarSrc}
              alt={activeAccount.username}
              className="w-8 h-8 pixelated shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs text-white truncate">{activeAccount.username}</div>
              <div className="text-[10px] text-stone-400 truncate mt-0.5">
                {activeAccountKind}
              </div>
            </div>
            <span className="text-stone-400 text-xs">▾</span>
          </button>
        </div>

        {/* Navigation Links: Editions + Dedicated Accounts & Patch Notes Pages */}
        <nav className="mt-2 flex-1 space-y-1">
          <SidebarNavButton
            icon="/assets/brand.png"
            eyebrow="MINECRAFT:"
            title="Java Edition"
            active={sidebar === "java"}
            accent="green"
            onClick={() => switchEdition("java")}
          />
          <SidebarNavButton
            icon="/assets/pumpkin_coin.png"
            eyebrow="MAINTENANCE"
            title="Rust Edition"
            badge="SOON"
            disabled
            tooltip="Rust Edition sedang dalam tahap maintenance / segera hadir"
            active={false}
            accent="orange"
            onClick={() => {}}
          />
          <div className="my-2 mx-4 border-t border-[#24242b]" />
          <SidebarNavButton
            icon={avatarSrc}
            eyebrow={`DRESSING ROOM (${config.accounts.length})`}
            title="Accounts"
            active={sidebar === "accounts"}
            accent="sky"
            onClick={() => {
              setSidebar("accounts");
              setModsInstanceId(null);
            }}
          />
          <SidebarNavButton
            icon="/assets/three_brothers.png"
            eyebrow={snapshot.is_online ? "DISCORD & HUB" : "NO INTERNET"}
            title="Community"
            badge={snapshot.is_online ? undefined : "OFFLINE"}
            disabled={!snapshot.is_online}
            tooltip={
              snapshot.is_online
                ? undefined
                : "Butuh koneksi internet untuk membuka Community Discord"
            }
            active={sidebar === "community"}
            accent="indigo"
            onClick={() => {
              setSidebar("community");
              setModsInstanceId(null);
            }}
          />
          <SidebarNavButton
            icon="/assets/book.png"
            eyebrow="UPDATES & LOGS"
            title="Updates & Logs"
            badge={hasLauncherUpdate ? "UPDATE" : hasUnreadPatchNote ? "NEW" : undefined}
            badgeTone={hasLauncherUpdate ? "emerald" : "orange"}
            active={sidebar === "patch_notes"}
            accent="green"
            onClick={() => {
              setSidebar("patch_notes");
              setModsInstanceId(null);
            }}
          />
        </nav>

        {/* Dismissible Support / Coffee Donation Card (managed dynamically from /admin) */}
        {!donationDismissed && (patchNotesFeed?.release.donation_enabled ?? true) && (
          <div className="px-2.5 pb-2.5">
            <div className="relative bg-gradient-to-b from-[#241b14] via-[#1c1716] to-[#161519] border border-orange-500/45 p-3 shadow-[0_6px_18px_rgba(0,0,0,0.45)] space-y-2">
              <button
                type="button"
                onClick={() => setDonationDismissed(true)}
                title="Sembunyikan untuk sesi ini"
                aria-label="Tutup kartu donasi"
                className="absolute top-1.5 right-1.5 p-0.5 text-stone-500 hover:text-stone-200 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>

              <div className="flex items-start gap-2.5 pr-3">
                <div className="w-8 h-8 shrink-0 bg-[#141214] border border-orange-500/50 flex items-center justify-center">
                  <img
                    src="/assets/gifts.png"
                    alt=""
                    className="w-6 h-6 object-contain pixelated"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-orange-300 leading-tight">
                    {patchNotesFeed?.release.donation_title || "Like this Launcher?"}
                  </div>
                  <p className="text-[10px] text-stone-300/90 leading-snug mt-0.5">
                    {patchNotesFeed?.release.donation_subtitle ||
                      "Buy us a coffee to support Pumpkin Project!"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-sfx="success"
                onClick={() =>
                  api.openExternalUrl(
                    patchNotesFeed?.release.donation_url || `${DEFAULT_WEB_URL}/store`
                  )
                }
                className="w-full py-1.5 px-2.5 bg-gradient-to-b from-[#ea580c] to-[#c2410c] hover:from-[#f97316] hover:to-[#ea580c] border border-orange-400/70 text-[10.5px] text-white tracking-wide inline-flex items-center justify-center gap-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors"
              >
                <Coffee className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {patchNotesFeed?.release.donation_button_text || "Give us a Coffee"}
                </span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-80" />
              </button>
            </div>
          </div>
        )}

        {/* Bottom Settings Anchor */}
        <div className="border-t border-[#242429] pt-1 pb-2.5 space-y-2">
          <SidebarNavButton
            icon="/assets/gear.png"
            eyebrow="LAUNCHER"
            title="Settings"
            active={sidebar === "settings"}
            accent="green"
            onClick={() => {
              setSidebar("settings");
              setModsInstanceId(null);
            }}
          />
          <div className="px-4 text-[10px] text-stone-500 truncate">
            {activeInstance.name} &nbsp;•&nbsp; MC {activeInstance.minecraft_version}
          </div>
        </div>
      </aside>

      {/* Right Workspace Area */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Sub-Navigation Bar */}
        <header className="bg-[#1c1c1e] border-b border-[#323238] px-6 pt-3 pb-0 flex items-center justify-between gap-4 shrink-0">
          <div className="flex flex-col">
            <span className="text-[10.5px] text-stone-400 tracking-wider">
              {sidebar === "java"
                ? `MINECRAFT: JAVA EDITION — ${activeInstance.name.toUpperCase()}`
                : sidebar === "rust"
                ? `MINECRAFT: RUST EDITION — ${activeInstance.name.toUpperCase()}`
                : sidebar === "accounts"
                ? `ACCOUNTS & DRESSING ROOM — ${config.accounts.length} PROFILES`
                : sidebar === "community"
                ? "PUMPKIN PROJECT COMMUNITY — DISCORD"
                : sidebar === "patch_notes"
                ? "UPDATES & LOGS — PUMPKIN LAUNCHER"
                : "LAUNCHER SETTINGS"}
            </span>

            {isEditionView ? (
              <div className="flex items-center gap-6 mt-2">
                {(showPumpkinMapTab
                  ? ([
                      ["play", "Play"],
                      ["instances", `Instances (${editionInstances.length})`],
                      ["screenshots", "Screenshots"],
                      ["map", "Map"],
                    ] as const)
                  : ([
                      ["play", "Play"],
                      ["instances", `Instances (${editionInstances.length})`],
                      ["screenshots", "Screenshots"],
                    ] as const)
                ).map(([id, label]) => {
                  const active = effectiveEditionTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-sfx="tab"
                      onClick={() => {
                        setEditionTab(id);
                        if (id === "instances") {
                          setModsInstanceId(null);
                        }
                      }}
                      className={`pb-2.5 text-xs border-b-[3px] transition-colors ${
                        active
                          ? sidebar === "rust"
                            ? "border-orange-500 text-white"
                            : "border-[#46a832] text-white"
                          : "border-transparent text-stone-400 hover:text-stone-200"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : sidebar === "patch_notes" ? (
              <div className="flex items-center gap-6 mt-2">
                {(
                  [
                    [
                      "patch_notes",
                      `Patch Notes${
                        patchNotesFeed && patchNotesFeed.notes.length > 0
                          ? ` (${patchNotesFeed.notes.length})`
                          : ""
                      }`,
                    ],
                    ["logs", `Logs (${snapshot.logs.length})`],
                  ] as const
                ).map(([id, label]) => {
                  const active = updatesTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-sfx="tab"
                      onClick={() => setUpdatesTab(id)}
                      className={`pb-2.5 text-xs border-b-[3px] transition-colors inline-flex items-center gap-1.5 ${
                        active
                          ? "border-[#46a832] text-white"
                          : "border-transparent text-stone-400 hover:text-stone-200"
                      }`}
                    >
                      <span>{label}</span>
                      {id === "patch_notes" && hasLauncherUpdate && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="h-3" />
            )}
          </div>

          <div className="pb-2">
            {!snapshot.is_online ? (
              <button
                type="button"
                onClick={handleCheckConnectivity}
                disabled={checkingNet}
                title="Tidak ada koneksi internet — klik untuk cek ulang"
                className="px-3 py-1.5 bg-red-950/85 hover:bg-red-900/80 border border-red-600/80 text-[11.5px] text-red-200 inline-flex items-center gap-2 transition-colors disabled:opacity-60"
              >
                <WifiOff className="w-3.5 h-3.5 text-red-400" />
                <span>{checkingNet ? "Mengecek..." : "OFFLINE MODE • Cek Ulang"}</span>
              </button>
            ) : (
              <ServerStatusPill
                address={activeInstance.server_address}
                status={snapshot.server_status}
                onPing={() => {
                  if (activeInstance.server_address.trim()) {
                    api.pingServer(activeInstance.server_address);
                  }
                }}
              />
            )}
          </div>
        </header>

        {/* Active View Content */}
        {isEditionView && effectiveEditionTab === "play" && (
          <PlayView
            config={config}
            edition={activeEdition}
            editionInstances={editionInstances}
            instance={activeInstance}
            snapshot={snapshot}
            isOnline={snapshot.is_online}
            installedInstanceIds={installedInstanceIds}
            onSelectInstance={selectInstance}
            onLaunch={handleLaunch}
            onStop={(pid, instanceId) => api.stopGame(pid, instanceId)}
            onOpenInstances={openInstancesList}
            onOpenInstanceMods={openModsInInstances}
            onOpenAccounts={() => setSidebar("accounts")}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {sidebar === "java" && effectiveEditionTab === "instances" && (
          <InstancesView
            config={config}
            snapshot={snapshot}
            isOnline={snapshot.is_online}
            installedInstanceIds={installedInstanceIds}
            modsInstanceId={modsInstanceId}
            onOpenModsForInstance={setModsInstanceId}
            onSelectInstance={selectInstance}
            onUpdateInstance={updateInstance}
            onConfigReplaced={(next) => {
              setConfig(next);
              const active = getActiveInstanceFor(next, "Java");
              if (snapshot.is_online && active.server_address.trim()) {
                api.pingServer(active.server_address).catch(() => {});
              }
            }}
            onLaunchInstance={(id) => {
              selectInstance(id);
              setModsInstanceId(null);
              setEditionTab("play");
              handleLaunch(id);
            }}
          />
        )}

        {sidebar === "rust" && effectiveEditionTab === "instances" && (
          <RustInstancesView
            config={config}
            snapshot={snapshot}
            onSelectInstance={selectInstance}
            onUpdateInstance={updateInstance}
            onConfigReplaced={(next) => {
              setConfig(next);
              const active = getActiveInstanceFor(next, "Rust");
              if (active.server_address.trim()) {
                api.pingServer(active.server_address).catch(() => {});
              }
            }}
            onLaunchInstance={(id) => {
              selectInstance(id);
              setEditionTab("play");
              handleLaunch(id);
            }}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {isEditionView && effectiveEditionTab === "screenshots" && (
          <ScreenshotsView
            edition={activeEdition}
            activeInstanceId={activeInstance.id}
            editionInstances={editionInstances}
          />
        )}

        {showPumpkinMapTab && effectiveEditionTab === "map" && (
          <WorldMapView
            isOnline={snapshot.is_online}
            onCheckConnectivity={handleCheckConnectivity}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {sidebar === "accounts" && (
          <AccountsView
            config={config}
            snapshot={snapshot}
            onConfigReplaced={setConfig}
            onLoginMicrosoft={(accountId) => api.loginMicrosoft(accountId)}
            onLogoutMicrosoft={async (accountId) => {
              const updated = await api.logoutMicrosoft(accountId);
              setConfig(updated);
            }}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {sidebar === "community" && (
          <CommunityView
            isOnline={snapshot.is_online}
            onCheckConnectivity={handleCheckConnectivity}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {sidebar === "patch_notes" && (
          <NewsConsoleView
            activeTab={updatesTab}
            instance={activeInstance}
            snapshot={snapshot}
            isOnline={snapshot.is_online}
            feed={patchNotesFeed}
            loadingFeed={loadingPatchNotes}
            updatingLauncher={updatingLauncher}
            updateError={updateError}
            onRefreshFeed={refreshPatchNotesFeed}
            onAutoUpdateLauncher={handleInstallLauncherUpdate}
            onClearLogs={() => api.clearLogs()}
            onOpenExternal={(url) => api.openExternalUrl(url)}
          />
        )}

        {sidebar === "settings" && (
          <SettingsView
            config={config}
            activeInstance={activeInstance}
            discordRpcStatus={snapshot.discord_rpc_status}
            onUpdateConfig={updateConfig}
            onResetConfig={async () => {
              const fresh = await api.resetConfig();
              setConfig(fresh);
            }}
          />
        )}
      </main>

      {/* Startup Update Modal (once per session; non-dismissible when admin sets Mandatory) */}
      {hasLauncherUpdate &&
        patchNotesFeed?.release &&
        (!updateModalDismissed || patchNotesFeed.release.mandatory || updatingLauncher) && (
          <UpdateModal
            release={patchNotesFeed.release}
            snapshot={snapshot}
            updating={updatingLauncher}
            error={updateError}
            onAutoUpdate={handleInstallLauncherUpdate}
            onManualDownload={(url) => api.openExternalUrl(url)}
            onDismiss={() => setUpdateModalDismissed(true)}
          />
        )}
    </div>
  );
}

function SidebarNavButton({
  icon,
  eyebrow,
  title,
  badge,
  badgeTone = "amber",
  disabled,
  tooltip,
  active,
  accent,
  onClick,
}: {
  icon: string;
  eyebrow: string;
  title: string;
  badge?: string;
  badgeTone?: "amber" | "emerald" | "orange";
  disabled?: boolean;
  tooltip?: string;
  active: boolean;
  accent: "green" | "orange" | "sky" | "indigo";
  onClick: () => void;
}) {
  const barColor =
    accent === "orange"
      ? "bg-orange-500"
      : accent === "sky"
      ? "bg-sky-400"
      : accent === "indigo"
      ? "bg-indigo-500"
      : "bg-[#46a832]";
  const badgeColor =
    badgeTone === "emerald"
      ? "bg-emerald-950/90 border-emerald-500/80 text-emerald-300"
      : badgeTone === "orange"
      ? "bg-orange-950/90 border-orange-500/80 text-orange-300"
      : "bg-amber-950/80 border-amber-500/60 text-amber-300";
  return (
    <button
      type="button"
      data-sfx="tab"
      disabled={disabled}
      title={tooltip}
      onClick={disabled ? undefined : onClick}
      className={`relative w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
        disabled
          ? "text-stone-500 opacity-60 cursor-not-allowed"
          : active
          ? "bg-[#26272b] text-white"
          : "text-stone-300 hover:bg-[#222227] hover:text-white"
      }`}
    >
      {active && !disabled && (
        <span className={`absolute left-0 top-0 bottom-0 w-1 ${barColor}`} />
      )}
      <img
        src={icon}
        alt={title}
        className={`w-7 h-7 object-contain pixelated shrink-0 ${disabled ? "grayscale" : ""}`}
      />
      <div className="min-w-0 flex-1">
        <div className="text-[9.5px] text-stone-400 leading-tight truncate">{eyebrow}</div>
        <div className="text-xs leading-tight mt-0.5 truncate">{title}</div>
      </div>
      {badge && (
        <span className={`px-1.5 py-0.5 text-[9px] tracking-wider border shrink-0 ${badgeColor}`}>
          {badge}
        </span>
      )}
    </button>
  );
}

function ServerStatusPill({
  address,
  status,
  onPing,
}: {
  address: string;
  status: RuntimeSnapshot["server_status"];
  onPing: () => void;
}) {
  const hasAddress = address.trim().length > 0;
  if (!hasAddress) {
    return (
      <div className="px-3 py-1.5 bg-[#121214] border border-[#34343a] text-[11.5px] inline-flex items-center gap-2 text-stone-400">
        <span className="w-2 h-2 rounded-full bg-stone-500" />
        <span>Singleplayer / No Server</span>
      </div>
    );
  }

  const host = formatServerShort(address);
  let dotClass = "bg-stone-400";
  let textClass = "text-stone-300";
  let label = `${host} • Check`;

  if (status.kind === "checking") {
    dotClass = "bg-amber-400 animate-pulse";
    textClass = "text-amber-300";
    label = `${host} • Pinging...`;
  } else if (status.kind === "online") {
    dotClass = "bg-emerald-400";
    textClass = "text-emerald-400";
    const players =
      typeof status.players_online === "number" && typeof status.players_max === "number"
        ? ` • ${status.players_online}/${status.players_max}`
        : "";
    label = `${host} • Online${players} • ${status.latency_ms}ms`;
  } else if (status.kind === "offline") {
    dotClass = "bg-red-400";
    textClass = "text-red-400";
    label = `${host} • Offline`;
  }

  return (
    <button
      type="button"
      onClick={onPing}
      title="Klik untuk ping server"
      className="px-3 py-1.5 bg-[#121214] hover:bg-[#1a1a1d] border border-[#34343a] text-[11.5px] inline-flex items-center gap-2 transition-colors"
    >
      <span className={`w-2 h-2 rounded-full ${dotClass}`} />
      <span className={textClass}>{label}</span>
    </button>
  );
}
