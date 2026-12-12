/**
 * Procedural 8-bit / Minecraft-inspired Pixel SFX synthesizer using Web Audio API.
 * Zero audio asset files, zero disk overhead, lazy AudioContext on first user gesture.
 */

let audioCtx: AudioContext | null = null;
let sfxEnabled = true;

export function setSfxEnabled(enabled: boolean) {
  sfxEnabled = enabled;
}

export function isSfxEnabled(): boolean {
  return sfxEnabled;
}

function getAudioContext(): AudioContext | null {
  if (!sfxEnabled) return null;
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

interface ToneOpts {
  type: OscillatorType;
  freqStart: number;
  freqEnd?: number;
  duration: number;
  delay?: number;
  gain?: number;
  filterHz?: number;
}

function scheduleTone(ctx: AudioContext, opts: ToneOpts) {
  const now = ctx.currentTime + (opts.delay ?? 0);
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, now);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + opts.duration);
  }

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(opts.filterHz ?? 2600, now);

  const peak = opts.gain ?? 0.08;
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(peak, now + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

  osc.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.duration + 0.01);
}

/** Classic Minecraft stone-button crisp pixel tap */
export function playClick() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "square",
    freqStart: 620,
    freqEnd: 380,
    duration: 0.036,
    gain: 0.055,
    filterHz: 2200,
  });
}

/** Soft wooden/inventory pop for sidebar & top tabs */
export function playTab() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "triangle",
    freqStart: 420,
    freqEnd: 680,
    duration: 0.052,
    gain: 0.085,
    filterHz: 2800,
  });
}

/** Ascending / descending 2-tone pixel toggle for checkboxes & pins */
export function playToggle(on: boolean) {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (on) {
    scheduleTone(ctx, { type: "square", freqStart: 500, duration: 0.04, gain: 0.05, filterHz: 2400 });
    scheduleTone(ctx, {
      type: "square",
      freqStart: 750,
      duration: 0.055,
      delay: 0.038,
      gain: 0.055,
      filterHz: 2600,
    });
  } else {
    scheduleTone(ctx, { type: "square", freqStart: 560, duration: 0.04, gain: 0.05, filterHz: 2200 });
    scheduleTone(ctx, {
      type: "square",
      freqStart: 360,
      duration: 0.055,
      delay: 0.038,
      gain: 0.05,
      filterHz: 2000,
    });
  }
}

/** Crisp pixel card slip for Dressing Room carousel */
export function playSlide() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "triangle",
    freqStart: 320,
    freqEnd: 560,
    duration: 0.048,
    gain: 0.08,
    filterHz: 2400,
  });
  scheduleTone(ctx, {
    type: "square",
    freqStart: 740,
    freqEnd: 640,
    duration: 0.025,
    delay: 0.02,
    gain: 0.03,
    filterHz: 2200,
  });
}

/** Triumphant 8-bit Minecraft XP / adventure arpeggio on PLAY */
export function playLaunch() {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  notes.forEach((freq, i) => {
    scheduleTone(ctx, {
      type: "square",
      freqStart: freq,
      duration: i === notes.length - 1 ? 0.14 : 0.065,
      delay: i * 0.052,
      gain: 0.06,
      filterHz: 3000,
    });
    scheduleTone(ctx, {
      type: "triangle",
      freqStart: freq,
      duration: i === notes.length - 1 ? 0.16 : 0.07,
      delay: i * 0.052,
      gain: 0.07,
      filterHz: 3400,
    });
  });
}

/** Retro 2-step power-down on STOP */
export function playStop() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "square",
    freqStart: 340,
    freqEnd: 260,
    duration: 0.07,
    gain: 0.06,
    filterHz: 1800,
  });
  scheduleTone(ctx, {
    type: "square",
    freqStart: 240,
    freqEnd: 150,
    duration: 0.095,
    delay: 0.065,
    gain: 0.06,
    filterHz: 1500,
  });
}

/** Pleasant 2-note emerald chime for success actions */
export function playSuccess() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "triangle",
    freqStart: 587.33,
    duration: 0.065,
    gain: 0.085,
    filterHz: 3200,
  });
  scheduleTone(ctx, {
    type: "square",
    freqStart: 880,
    duration: 0.11,
    delay: 0.055,
    gain: 0.055,
    filterHz: 3200,
  });
}

/** Subtle 8-bit low bonk on errors */
export function playError() {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, {
    type: "sawtooth",
    freqStart: 195,
    freqEnd: 135,
    duration: 0.11,
    gain: 0.055,
    filterHz: 1100,
  });
}
