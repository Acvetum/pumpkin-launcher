import { useEffect, useState } from "react";
import type {
  InstanceProfile,
  McPanoramaItem,
  MinecraftTextures,
  OfficialBackgroundItem,
  PatchNotesFeed,
  PumpkinServerHub,
} from "../types";
import { api, normalizeServerAddr } from "./api";

// Strictly in-memory session caches — automatically reset every time the launcher restarts.
// Note: Mojang skins/capes are ALSO persisted on disk in `cache/skins/` by Rust so they survive offline restarts.
const skinHeadCache = new Map<string, string | null>();
const skinHeadInFlight = new Map<string, Promise<string | null>>();
const skinHeadListeners = new Map<string, Set<(head: string | null) => void>>();

const serverIconCache = new Map<string, string | null>();
const serverIconInFlight = new Map<string, Promise<string | null>>();
const serverIconListeners = new Map<string, Set<(icon: string | null) => void>>();

function notifySkinHead(key: string, head: string | null) {
  const set = skinHeadListeners.get(key);
  if (!set) return;
  for (const fn of set) fn(head);
}

export async function refreshSkinHeadFromTextures(
  username: string,
  skinDataUrl: string | null
): Promise<string | null> {
  const key = username.trim().toLowerCase();
  if (!key) return null;
  if (!skinDataUrl) {
    skinHeadCache.delete(key);
    notifySkinHead(key, null);
    return null;
  }
  const head = await renderSkinHeadDataUrl(skinDataUrl);
  if (head) {
    skinHeadCache.set(key, head);
    notifySkinHead(key, head);
  }
  return head;
}

function renderSkinHeadDataUrl(skinDataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = false;
        // Base face (8x8 at 8,8 in standard 64x64 / 64x32 Minecraft skin)
        ctx.drawImage(img, 8, 8, 8, 8, 4, 4, 56, 56);
        // Hat / outer head overlay (8x8 at 40,8) rendered slightly larger like Minecraft head renders
        if (img.width >= 48 && img.height >= 16) {
          ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
        }
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = skinDataUrl;
  });
}

export async function fetchSkinHeadCached(username: string): Promise<string | null> {
  const trimmed = username.trim();
  if (!trimmed) return null;
  const key = trimmed.toLowerCase();
  if (skinHeadCache.has(key)) {
    return skinHeadCache.get(key) ?? null;
  }
  const existing = skinHeadInFlight.get(key);
  if (existing) return existing;

  const task = api
    .fetchMinecraftTextures(trimmed, false)
    .then(async (tex: MinecraftTextures) => {
      if (!tex.skin_data_url) {
        return null;
      }
      const head = await renderSkinHeadDataUrl(tex.skin_data_url);
      if (head) {
        skinHeadCache.set(key, head);
        notifySkinHead(key, head);
      }
      return head;
    })
    .catch(() => null)
    .finally(() => {
      skinHeadInFlight.delete(key);
    });

  skinHeadInFlight.set(key, task);
  return task;
}

export function useSkinHead(username: string): string | null {
  const key = username.trim().toLowerCase();
  const [head, setHead] = useState<string | null>(() =>
    key && skinHeadCache.has(key) ? (skinHeadCache.get(key) ?? null) : null
  );

  useEffect(() => {
    if (!key) {
      setHead(null);
      return;
    }
    let listeners = skinHeadListeners.get(key);
    if (!listeners) {
      listeners = new Set();
      skinHeadListeners.set(key, listeners);
    }
    listeners.add(setHead);

    if (skinHeadCache.has(key)) {
      setHead(skinHeadCache.get(key) ?? null);
    } else {
      setHead(null);
      fetchSkinHeadCached(username).catch(() => {});
    }
    return () => {
      const set = skinHeadListeners.get(key);
      if (set) {
        set.delete(setHead);
        if (set.size === 0) skinHeadListeners.delete(key);
      }
    };
  }, [key, username]);

  return head;
}

function serverIconKey(address: string): string | null {
  const norm = normalizeServerAddr(address);
  return norm ? norm.toLowerCase() : null;
}

function notifyServerIcon(key: string, icon: string | null) {
  const listeners = serverIconListeners.get(key);
  if (!listeners) return;
  for (const fn of listeners) {
    fn(icon);
  }
}

export function primeServerIconCache(address: string, favicon: string | null | undefined) {
  const key = serverIconKey(address);
  if (!key) return;
  const value = favicon && favicon.startsWith("data:image/") ? favicon : null;
  if (serverIconCache.get(key) === value && serverIconCache.has(key)) return;
  serverIconCache.set(key, value);
  notifyServerIcon(key, value);
}

export async function fetchServerIconCached(address: string): Promise<string | null> {
  const key = serverIconKey(address);
  if (!key) return null;
  if (serverIconCache.has(key)) {
    return serverIconCache.get(key) ?? null;
  }
  const existing = serverIconInFlight.get(key);
  if (existing) return existing;

  const task = api
    .fetchServerIcon(address)
    .then((favicon) => {
      const value = favicon && favicon.startsWith("data:image/") ? favicon : null;
      serverIconCache.set(key, value);
      notifyServerIcon(key, value);
      return value;
    })
    .catch(() => null)
    .finally(() => {
      serverIconInFlight.delete(key);
    });

  serverIconInFlight.set(key, task);
  return task;
}

export function useServerIcon(serverAddress: string): string | null {
  const key = serverIconKey(serverAddress);
  const [icon, setIcon] = useState<string | null>(() =>
    key && serverIconCache.has(key) ? (serverIconCache.get(key) ?? null) : null
  );

  useEffect(() => {
    if (!key) {
      setIcon(null);
      return;
    }

    let listeners = serverIconListeners.get(key);
    if (!listeners) {
      listeners = new Set();
      serverIconListeners.set(key, listeners);
    }
    listeners.add(setIcon);

    if (serverIconCache.has(key)) {
      setIcon(serverIconCache.get(key) ?? null);
      return () => {
        const set = serverIconListeners.get(key);
        if (set) {
          set.delete(setIcon);
          if (set.size === 0) serverIconListeners.delete(key);
        }
      };
    }

    setIcon(null);
    const timer = window.setTimeout(() => {
      fetchServerIconCached(serverAddress).catch(() => {});
    }, 300);

    return () => {
      window.clearTimeout(timer);
      const set = serverIconListeners.get(key);
      if (set) {
        set.delete(setIcon);
        if (set.size === 0) serverIconListeners.delete(key);
      }
    };
  }, [key, serverAddress]);

  return icon;
}

export function getDefaultInstanceIcon(_inst: InstanceProfile): string {
  return "/assets/brand.png";
}

export function sortInstances(instances: InstanceProfile[]): InstanceProfile[] {
  return [...instances].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    const aTime = a.last_played_ms ?? 0;
    const bTime = b.last_played_ms ?? 0;
    if (aTime !== bTime) {
      return bTime - aTime;
    }
    if (a.is_default !== b.is_default) {
      return a.is_default ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export function formatLastPlayed(tsMs: number | null | undefined): string {
  if (!tsMs || tsMs <= 0) return "Belum pernah dimainkan";
  const diffMs = Math.max(0, Date.now() - tsMs);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Baru saja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Kemarin";
  if (days < 7) return `${days} hari lalu`;
  return new Date(tsMs).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Shared reactive in-memory mirror for Official Backgrounds (backed by Rust disk cache `cache/official-backgrounds/`)
let officialBgCache: OfficialBackgroundItem[] | null = null;
let officialBgInFlight: Promise<OfficialBackgroundItem[]> | null = null;
const officialBgListeners = new Set<(items: OfficialBackgroundItem[]) => void>();

export async function refreshOfficialBackgrounds(force = false): Promise<OfficialBackgroundItem[]> {
  if (!force && officialBgCache !== null) {
    return officialBgCache;
  }
  if (!force && officialBgInFlight) {
    return officialBgInFlight;
  }
  const task = api
    .fetchOfficialBackgrounds()
    .then((items) => {
      officialBgCache = items;
      for (const fn of officialBgListeners) fn(items);
      return items;
    })
    .catch(() => officialBgCache ?? [])
    .finally(() => {
      officialBgInFlight = null;
    });
  officialBgInFlight = task;
  return task;
}

export function useOfficialBackgrounds(enabled: boolean, isOnline: boolean): {
  items: OfficialBackgroundItem[];
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [items, setItems] = useState<OfficialBackgroundItem[]>(() => officialBgCache ?? []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    officialBgListeners.add(setItems);
    return () => {
      officialBgListeners.delete(setItems);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(officialBgCache === null);
    refreshOfficialBackgrounds(false).then((next) => {
      if (!cancelled) {
        setItems(next);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, isOnline]);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await refreshOfficialBackgrounds(true);
      setItems(next);
    } finally {
      setLoading(false);
    }
  };

  return { items, loading, refresh };
}

// Per-Minecraft-version panorama cache (backed on disk by Rust in `cache/mc-panoramas/<mc_version>/`)
const mcPanoramaCache = new Map<string, McPanoramaItem[]>();
const mcPanoramaInFlight = new Map<string, Promise<McPanoramaItem[]>>();
const mcPanoramaListeners = new Map<string, Set<(items: McPanoramaItem[]) => void>>();

function notifyMcPanoramas(verKey: string, items: McPanoramaItem[]) {
  const set = mcPanoramaListeners.get(verKey);
  if (!set) return;
  for (const fn of set) fn(items);
}

export async function fetchMcVersionPanoramasCached(
  instanceId: string,
  mcVersion: string,
  force = false
): Promise<McPanoramaItem[]> {
  const verKey = mcVersion.trim();
  if (!verKey) return [];
  if (!force) {
    const cached = mcPanoramaCache.get(verKey);
    if (cached && cached.length > 0) return cached;
  }
  const existing = mcPanoramaInFlight.get(verKey);
  if (existing) return existing;

  const task = api
    .fetchMcVersionPanoramas(instanceId, verKey)
    .then((items) => {
      if (items.length > 0) {
        mcPanoramaCache.set(verKey, items);
        notifyMcPanoramas(verKey, items);
      }
      return items;
    })
    .catch(() => mcPanoramaCache.get(verKey) ?? [])
    .finally(() => {
      mcPanoramaInFlight.delete(verKey);
    });

  mcPanoramaInFlight.set(verKey, task);
  return task;
}

export function useMcVersionPanoramas(
  instanceId: string,
  mcVersion: string,
  enabled: boolean,
  isOnline: boolean
): { items: McPanoramaItem[]; loading: boolean } {
  const verKey = mcVersion.trim();
  const [items, setItems] = useState<McPanoramaItem[]>(() =>
    verKey ? (mcPanoramaCache.get(verKey) ?? []) : []
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!verKey) {
      setItems([]);
      return;
    }
    let set = mcPanoramaListeners.get(verKey);
    if (!set) {
      set = new Set();
      mcPanoramaListeners.set(verKey, set);
    }
    set.add(setItems);
    setItems(mcPanoramaCache.get(verKey) ?? []);
    return () => {
      const listeners = mcPanoramaListeners.get(verKey);
      if (listeners) {
        listeners.delete(setItems);
        if (listeners.size === 0) mcPanoramaListeners.delete(verKey);
      }
    };
  }, [verKey]);

  useEffect(() => {
    if (!enabled || !verKey) return;
    const cached = mcPanoramaCache.get(verKey);
    if (cached && cached.length > 0) {
      setItems(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchMcVersionPanoramasCached(instanceId, verKey, false).then((next) => {
      if (!cancelled) {
        setItems(next);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, instanceId, verKey, isOnline]);

  return { items, loading };
}

// Shared reactive cache for Patch Notes & Launcher Release info (backed on disk in `cache/patch-notes/`)
let patchNotesCache: PatchNotesFeed | null = null;
let patchNotesInFlight: Promise<PatchNotesFeed | null> | null = null;
const patchNotesListeners = new Set<(feed: PatchNotesFeed | null) => void>();

export async function refreshPatchNotes(force = false): Promise<PatchNotesFeed | null> {
  if (!force && patchNotesCache !== null) {
    return patchNotesCache;
  }
  if (!force && patchNotesInFlight) {
    return patchNotesInFlight;
  }
  const task = api
    .fetchPatchNotes()
    .then((feed) => {
      patchNotesCache = feed;
      for (const fn of patchNotesListeners) fn(feed);
      return feed;
    })
    .catch(() => patchNotesCache)
    .finally(() => {
      patchNotesInFlight = null;
    });
  patchNotesInFlight = task;
  return task;
}

export function usePatchNotes(isOnline: boolean): {
  feed: PatchNotesFeed | null;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [feed, setFeed] = useState<PatchNotesFeed | null>(() => patchNotesCache);
  const [loading, setLoading] = useState(() => patchNotesCache === null);

  useEffect(() => {
    patchNotesListeners.add(setFeed);
    return () => {
      patchNotesListeners.delete(setFeed);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const shouldForce = isOnline && (patchNotesCache === null || patchNotesCache.from_cache);
    if (patchNotesCache === null) setLoading(true);
    refreshPatchNotes(shouldForce).then((next) => {
      if (!cancelled) {
        setFeed(next);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await refreshPatchNotes(true);
      setFeed(next);
    } finally {
      setLoading(false);
    }
  };

  return { feed, loading, refresh };
}

// Shared reactive cache for PumpkinCraft Server Hub (Vote Sites, Store URL, official Server IP)
let serverHubCache: PumpkinServerHub | null = null;
let serverHubInFlight: Promise<PumpkinServerHub | null> | null = null;
const serverHubListeners = new Set<(hub: PumpkinServerHub | null) => void>();

export async function refreshPumpkinServerHub(force = false): Promise<PumpkinServerHub | null> {
  if (!force && serverHubCache !== null) {
    return serverHubCache;
  }
  if (!force && serverHubInFlight) {
    return serverHubInFlight;
  }
  const task = api
    .fetchServerHub()
    .then((hub) => {
      serverHubCache = hub;
      for (const fn of serverHubListeners) fn(hub);
      return hub;
    })
    .catch(() => serverHubCache)
    .finally(() => {
      serverHubInFlight = null;
    });
  serverHubInFlight = task;
  return task;
}

export function usePumpkinServerHub(isOnline: boolean): {
  hub: PumpkinServerHub | null;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [hub, setHub] = useState<PumpkinServerHub | null>(() => serverHubCache);
  const [loading, setLoading] = useState(() => serverHubCache === null);

  useEffect(() => {
    serverHubListeners.add(setHub);
    return () => {
      serverHubListeners.delete(setHub);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const shouldForce = isOnline && (serverHubCache === null || serverHubCache.from_cache);
    if (serverHubCache === null) setLoading(true);
    refreshPumpkinServerHub(shouldForce).then((next) => {
      if (!cancelled) {
        setHub(next);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await refreshPumpkinServerHub(true);
      setHub(next);
    } finally {
      setLoading(false);
    }
  };

  return { hub, loading, refresh };
}

