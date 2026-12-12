import { useEffect, useRef } from "react";
import { IdleAnimation, SkinViewer, WalkingAnimation } from "skinview3d";
import { api } from "../lib/api";
import { refreshSkinHeadFromTextures } from "../lib/sessionCache";
import type { AccountProfile, MinecraftTextures } from "../types";

interface MinecraftSkin3DProps {
  account: AccountProfile;
  facingBack: boolean;
  walking?: boolean;
  paused?: boolean;
  refreshNonce?: number;
  width?: number;
  height?: number;
}

// Bounded in-memory cache (max 12 profiles) so RAM stays flat across many accounts
const MAX_TEXTURE_CACHE = 12;
const texturesCache = new Map<string, MinecraftTextures>();

async function getMojangTexturesCached(
  username: string,
  forceRefresh = false
): Promise<MinecraftTextures> {
  const key = username.trim().toLowerCase();
  if (!forceRefresh) {
    const cached = texturesCache.get(key);
    if (cached) return cached;
  }
  const fresh = await api.fetchMinecraftTextures(username, forceRefresh);
  if (texturesCache.size >= MAX_TEXTURE_CACHE && !texturesCache.has(key)) {
    const oldestKey = texturesCache.keys().next().value;
    if (oldestKey !== undefined) texturesCache.delete(oldestKey);
  }
  if (fresh.skin_data_url) {
    texturesCache.set(key, fresh);
    refreshSkinHeadFromTextures(username, fresh.skin_data_url).catch(() => {});
  }
  return fresh;
}

/**
 * Generates an accurate 64x64 Minecraft UV skin texture on an offscreen canvas
 * as an offline fallback when a username has no Mojang skin or internet is offline.
 */
function buildFallbackSkinCanvas(accentHex: string, isPremium: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;

  const fill = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  const skin = "#e0b088";
  const skinShade = "#c9966d";
  const hair = isPremium ? "#2d2420" : "#3a2519";
  const shirt = accentHex || (isPremium ? "#0284c7" : "#ea580c");
  const shirtDark = "#1f2430";
  const pants = "#2d3b59";
  const pantsDark = "#212b42";
  const shoes = "#1c1c22";

  // HEAD (8x8x8)
  fill(8, 0, 8, 8, hair);
  fill(16, 0, 8, 8, skinShade);
  fill(0, 8, 8, 8, skinShade);
  fill(8, 8, 8, 8, skin);
  fill(16, 8, 8, 8, skinShade);
  fill(24, 8, 8, 8, hair);
  fill(8, 8, 8, 2, hair);
  fill(8, 10, 1, 1, hair);
  fill(15, 10, 1, 1, hair);
  fill(0, 8, 8, 3, hair);
  fill(16, 8, 8, 3, hair);
  fill(9, 12, 2, 1, "#ffffff");
  fill(10, 12, 1, 1, "#2a3b7c");
  fill(13, 12, 2, 1, "#ffffff");
  fill(13, 12, 1, 1, "#2a3b7c");
  fill(11, 13, 2, 1, "#b8825a");
  fill(10, 14, 4, 1, "#7c4b34");

  // TORSO (8x12x4)
  fill(20, 16, 8, 4, shirt);
  fill(28, 16, 8, 4, shirtDark);
  fill(16, 20, 4, 12, shirtDark);
  fill(20, 20, 8, 12, shirt);
  fill(28, 20, 4, 12, shirtDark);
  fill(32, 20, 8, 12, shirt);
  fill(22, 20, 4, 2, skinShade);
  fill(20, 30, 8, 2, shirtDark);
  fill(23, 30, 2, 2, "#f59e0b");

  // ARMS
  for (const [ax, ay] of [
    [40, 16],
    [32, 48],
  ]) {
    fill(ax + 4, ay, 4, 4, shirt);
    fill(ax + 8, ay, 4, 4, skinShade);
    fill(ax, ay + 4, 16, 5, shirt);
    fill(ax, ay + 9, 16, 7, skin);
    fill(ax, ay + 14, 16, 2, skinShade);
  }

  // LEGS
  for (const [lx, ly] of [
    [0, 16],
    [16, 48],
  ]) {
    fill(lx + 4, ly, 4, 4, pantsDark);
    fill(lx + 8, ly, 4, 4, shoes);
    fill(lx, ly + 4, 16, 9, pants);
    fill(lx, ly + 13, 16, 3, shoes);
  }

  return c;
}

export function MinecraftSkin3D({
  account,
  facingBack,
  walking = false,
  paused = false,
  refreshNonce = 0,
  width = 258,
  height = 324,
}: MinecraftSkin3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  // Initialize single lightweight WebGL SkinViewer (pixelRatio=1 saves ~75% VRAM on HiDPI screens)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const viewer = new SkinViewer({
      canvas,
      width,
      height,
      fov: 38,
      zoom: 0.72,
      pixelRatio: 1,
    });

    viewer.controls.enableZoom = false;
    viewer.controls.enablePan = false;
    viewer.controls.enableRotate = true;
    viewer.controls.rotateSpeed = 0.75;
    viewer.camera.position.set(20, 10, 52);
    viewer.controls.target.set(0, 0, 0);
    viewer.controls.update();

    viewerRef.current = viewer;

    return () => {
      try {
        viewer.renderer.forceContextLoss();
      } catch {
        // ignore
      }
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [width, height]);

  // Pause 60fps WebGL loop automatically when window is minimized/hidden or Minecraft is running
  useEffect(() => {
    const updatePause = () => {
      const viewer = viewerRef.current;
      if (!viewer) return;
      viewer.renderPaused = Boolean(paused || document.hidden);
    };
    updatePause();
    document.addEventListener("visibilitychange", updatePause);
    window.addEventListener("blur", updatePause);
    window.addEventListener("focus", updatePause);
    return () => {
      document.removeEventListener("visibilitychange", updatePause);
      window.removeEventListener("blur", updatePause);
      window.removeEventListener("focus", updatePause);
    };
  }, [paused]);

  // Update animation mode (Idle vs Walking)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (walking) {
      const walk = new WalkingAnimation();
      walk.speed = 0.75;
      viewer.animation = walk;
    } else {
      const idle = new IdleAnimation();
      idle.speed = 0.85;
      viewer.animation = idle;
    }
  }, [walking]);

  // Rotate front / back cleanly at the same uncropped distance
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (facingBack) {
      viewer.camera.position.set(-20, 10, -52);
    } else {
      viewer.camera.position.set(20, 10, 52);
    }
    viewer.controls.target.set(0, 0, 0);
    viewer.controls.update();
  }, [facingBack]);

  // Load 100% authentic Mojang skin + cape + slim/classic detection via Rust backend
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    let cancelled = false;
    const preferredModel = account.skin_variant === "slim" ? "slim" : "default";
    const fallbackCanvas = buildFallbackSkinCanvas(
      account.accent_color,
      account.kind === "Microsoft"
    );

    const load = async () => {
      const uname = account.username.trim();
      const cached = uname ? texturesCache.get(uname.toLowerCase()) : undefined;

      // If not cached yet, show accurate fallback immediately while fetching Mojang
      if (!cached) {
        try {
          await viewer.loadSkin(fallbackCanvas, { model: preferredModel });
          viewer.resetCape();
        } catch {
          // ignore
        }
      }

      if (!uname) return;

      try {
        const tex = await getMojangTexturesCached(uname, refreshNonce > 0);
        if (cancelled) return;

        const resolvedModel = tex.skin_data_url
          ? tex.is_slim
            ? "slim"
            : "default"
          : preferredModel;

        if (tex.skin_data_url) {
          await viewer.loadSkin(tex.skin_data_url, { model: resolvedModel });
        } else {
          await viewer.loadSkin(fallbackCanvas, { model: preferredModel });
        }

        if (cancelled) return;

        // Capes strictly follow the player's official Mojang profile (non-editable)
        if (tex.cape_data_url) {
          await viewer.loadCape(tex.cape_data_url);
        } else {
          viewer.resetCape();
        }
      } catch {
        if (cancelled) return;
        viewer.resetCape();
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [account.username, account.skin_variant, account.accent_color, account.kind, refreshNonce]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      title="Geser dengan mouse untuk memutar model 3D 360°"
      className="cursor-grab active:cursor-grabbing select-none"
      style={{ width, height }}
    />
  );
}
