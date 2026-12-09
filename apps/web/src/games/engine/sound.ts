import type { SoundApi, SoundEffect } from "../types";

/**
 * PlayNexus audio engine – 100% synthesised with WebAudio (no audio files, no licences).
 *
 *   voices ─┬─ sfx bus ──┐
 *           └─ music bus ┴─ master ─ compressor ─ speakers
 *
 * One AudioContext per tab (browsers limit them). Settings persist in localStorage and
 * are shared by every game and the launcher UI.
 */

/* ------------------------------------------------------------------ settings */

/**
 * Mix levels are 0..1. `volume` is the master level (kept under its original key `pn:volume`).
 * `music` is kept for backward compatibility and always equals `musicVolume > 0`.
 * Migration: a stored `pn:music = "0"` from the old on/off switch becomes musicVolume 0.
 */
export interface AudioSettings { muted: boolean; volume: number; musicVolume: number; sfxVolume: number; music: boolean }
const KEY = { muted: "pn:muted", volume: "pn:volume", music: "pn:music", musicVolume: "pn:music-volume", sfxVolume: "pn:sfx-volume" };
export const DEFAULT_AUDIO: AudioSettings = { muted: false, volume: 0.8, musicVolume: 1, sfxVolume: 1, music: true };
const listeners = new Set<() => void>();
let settings: AudioSettings | null = null;

const unit = (raw: string | null, fallback: number) => {
  if (raw === null) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
};

function load(): AudioSettings {
  if (settings) return settings;
  if (typeof window === "undefined") return DEFAULT_AUDIO;
  try {
    const legacyMusicOff = localStorage.getItem(KEY.music) === "0";
    const musicVolume = unit(localStorage.getItem(KEY.musicVolume), legacyMusicOff ? 0 : DEFAULT_AUDIO.musicVolume);
    settings = {
      muted: localStorage.getItem(KEY.muted) === "1",
      volume: unit(localStorage.getItem(KEY.volume), DEFAULT_AUDIO.volume),
      musicVolume,
      sfxVolume: unit(localStorage.getItem(KEY.sfxVolume), DEFAULT_AUDIO.sfxVolume),
      music: musicVolume > 0,
    };
  } catch {
    settings = DEFAULT_AUDIO;
  }
  return settings;
}

/** Gain values for each bus. Defaults (100% music / effects) reproduce the original mix. */
export function mixGains(s: AudioSettings) {
  return { master: s.muted ? 0 : s.volume, sfx: 0.9 * s.sfxVolume, music: 0.32 * s.musicVolume };
}

export const audioSettings = {
  get: load,
  getServer: () => DEFAULT_AUDIO,
  set(patch: Partial<AudioSettings>) {
    const next = { ...load(), ...patch };
    // Old callers toggling `music` on/off still work.
    if (patch.music !== undefined && patch.musicVolume === undefined) next.musicVolume = patch.music ? (load().musicVolume || DEFAULT_AUDIO.musicVolume) : 0;
    next.music = next.musicVolume > 0;
    settings = next;
    try {
      localStorage.setItem(KEY.muted, next.muted ? "1" : "0");
      localStorage.setItem(KEY.volume, String(next.volume));
      localStorage.setItem(KEY.musicVolume, String(next.musicVolume));
      localStorage.setItem(KEY.sfxVolume, String(next.sfxVolume));
      localStorage.setItem(KEY.music, next.music ? "1" : "0");
    } catch { /* storage unavailable: keep in memory */ }
    emitAudio();
  },
  reset() { audioSettings.set({ ...DEFAULT_AUDIO }); },
  subscribe(fn: () => void) { wireAudio(); listeners.add(fn); return () => { listeners.delete(fn); }; },
};

function emitAudio() {
  applyLevels();
  listeners.forEach((l) => l());
}

let audioWired = false;
/** Keep tabs in sync (e.g. levels changed on /preferences in another tab while a game runs). */
function wireAudio() {
  if (audioWired || typeof window === "undefined") return;
  audioWired = true;
  window.addEventListener("storage", (e) => {
    if (e.key === null || Object.values(KEY).includes(e.key)) { settings = null; emitAudio(); }
  });
}

/* ------------------------------------------------------------------ graph */

interface Graph { ac: AudioContext; master: GainNode; sfx: GainNode; music: GainNode; noise: AudioBuffer }
let graph: Graph | null = null;

function ctx(): Graph | null {
  if (typeof window === "undefined") return null;
  if (!graph) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ac = new Ctor();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    const master = ac.createGain(); master.connect(comp).connect(ac.destination);
    const sfx = ac.createGain(); sfx.connect(master);
    const music = ac.createGain(); music.connect(master);
    const len = ac.sampleRate; // 1 s of white noise, reused by every noise voice
    const noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    graph = { ac, master, sfx, music, noise };
    applyLevels();
  }
  if (graph.ac.state === "suspended") void graph.ac.resume();
  return graph;
}

function applyLevels() {
  if (!graph) return;
  const g = mixGains(load());
  const t = graph.ac.currentTime;
  // setTargetAtTime glides to the new level (no zipper noise / clicks while dragging a slider).
  graph.master.gain.setTargetAtTime(g.master, t, 0.03);
  graph.sfx.gain.setTargetAtTime(g.sfx, t, 0.03);
  graph.music.gain.setTargetAtTime(g.music, t, 0.15);
}

/** Read-only view of the live bus gains, for diagnostics/tests. Null until audio has been started. */
export function readBusGains() {
  if (!graph) return null;
  return { master: graph.master.gain.value, sfx: graph.sfx.gain.value, music: graph.music.gain.value, state: graph.ac.state };
}

/* ------------------------------------------------------------------ voices */

interface ToneOpts { type?: OscillatorType; volume?: number; slideTo?: number; attack?: number; detune?: number; delay?: number; bus?: "sfx" | "music"; filter?: number }

function tone(freq: number, durationMs: number, o: ToneOpts = {}) {
  const g = ctx();
  if (!g || load().muted) return;
  const { ac } = g;
  const t = ac.currentTime + (o.delay ?? 0) / 1000;
  const dur = Math.max(0.02, durationMs / 1000);
  const env = ac.createGain();
  const peak = (o.volume ?? 0.6) * 0.22;
  const atk = Math.min(o.attack ?? 0.006, dur / 2);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + atk);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out: AudioNode = env;
  if (o.filter) { const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.filter; env.connect(f); out = f; }
  out.connect(o.bus === "music" ? g.music : g.sfx);
  const voices = o.detune ? [-o.detune, o.detune] : [0];
  for (const dt of voices) {
    const osc = ac.createOscillator();
    osc.type = o.type ?? "square";
    osc.detune.value = dt;
    osc.frequency.setValueAtTime(freq, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t + dur);
    osc.connect(env);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

interface NoiseOpts { volume?: number; filter?: BiquadFilterType; freq?: number; sweepTo?: number; q?: number; delay?: number; attack?: number; bus?: "sfx" | "music" }

function noise(durationMs: number, o: NoiseOpts = {}) {
  const g = ctx();
  if (!g || load().muted) return;
  const { ac } = g;
  const t = ac.currentTime + (o.delay ?? 0) / 1000;
  const dur = durationMs / 1000;
  const src = ac.createBufferSource();
  src.buffer = g.noise;
  src.loop = true;
  const f = ac.createBiquadFilter();
  f.type = o.filter ?? "lowpass";
  f.frequency.setValueAtTime(o.freq ?? 2000, t);
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t + dur);
  f.Q.value = o.q ?? 0.8;
  const env = ac.createGain();
  const peak = (o.volume ?? 0.5) * 0.3;
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(peak, t + (o.attack ?? 0.004));
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(env).connect(o.bus === "music" ? g.music : g.sfx);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}

/** Plays notes in sequence: `step` ms apart, each lasting `dur` ms. */
const arp = (notes: number[], step: number, dur: number, o: ToneOpts = {}) => notes.forEach((f, i) => tone(f, dur, { ...o, delay: (o.delay ?? 0) + i * step }));

/* ------------------------------------------------------------------ presets */

const PRESETS: Record<SoundEffect, () => void> = {
  click: () => tone(1100, 35, { type: "triangle", volume: 0.35 }),
  select: () => { tone(740, 45, { type: "triangle", volume: 0.35 }); tone(1110, 60, { type: "triangle", volume: 0.3, delay: 40 }); },
  move: () => tone(520, 28, { type: "triangle", volume: 0.2 }),
  tick: () => tone(1800, 18, { type: "square", volume: 0.12, filter: 4000 }),
  place: () => { tone(330, 70, { type: "triangle", volume: 0.5 }); noise(50, { filter: "bandpass", freq: 1800, volume: 0.25 }); },
  flip: () => { noise(70, { filter: "bandpass", freq: 2500, sweepTo: 5000, volume: 0.3 }); tone(600, 60, { type: "sine", volume: 0.25, slideTo: 900 }); },
  pop: () => tone(900, 60, { type: "sine", volume: 0.5, slideTo: 1600 }),
  bounce: () => tone(260, 90, { type: "sine", volume: 0.55, slideTo: 420 }),
  land: () => { tone(140, 90, { type: "sine", volume: 0.6, slideTo: 70 }); noise(60, { freq: 600, volume: 0.25 }); },
  thud: () => { tone(90, 160, { type: "sine", volume: 0.8, slideTo: 45 }); noise(80, { freq: 400, volume: 0.35 }); },
  swipe: () => noise(160, { filter: "bandpass", freq: 900, sweepTo: 4200, q: 1.4, volume: 0.45, attack: 0.03 }),
  whoosh: () => noise(320, { filter: "bandpass", freq: 400, sweepTo: 2400, q: 1, volume: 0.45, attack: 0.08 }),
  jump: () => tone(280, 150, { type: "square", volume: 0.35, slideTo: 760, filter: 2400 }),
  laser: () => tone(1500, 120, { type: "sawtooth", volume: 0.25, slideTo: 260, filter: 3500 }),
  coin: () => { tone(988, 70, { type: "square", volume: 0.3, filter: 5000 }); tone(1319, 180, { type: "square", volume: 0.3, delay: 70, filter: 5000 }); },
  score: () => { tone(880, 70, { type: "triangle", volume: 0.45 }); tone(1320, 110, { type: "triangle", volume: 0.4, delay: 60 }); },
  combo: () => arp([784, 988, 1175, 1568], 55, 90, { type: "square", volume: 0.25, filter: 4500  }),
  powerup: () => { tone(400, 380, { type: "triangle", volume: 0.45, slideTo: 1600 }); tone(600, 380, { type: "sine", volume: 0.25, slideTo: 2400, delay: 40 }); },
  hit: () => { tone(200, 110, { type: "square", volume: 0.45, slideTo: 90, filter: 1800 }); noise(70, { freq: 1500, volume: 0.3 }); },
  explode: () => { noise(650, { freq: 2400, sweepTo: 120, volume: 0.9 }); tone(110, 420, { type: "sine", volume: 0.7, slideTo: 35 }); },
  error: () => { tone(180, 110, { type: "square", volume: 0.35, filter: 1200 }); tone(150, 160, { type: "square", volume: 0.35, delay: 110, filter: 1200 }); },
  lose: () => arp([392, 349, 311, 233], 170, 260, { type: "triangle", volume: 0.45  }),
  win: () => { arp([523, 659, 784, 1047], 110, 160, { type: "triangle", volume: 0.5  }); tone(1568, 500, { type: "sine", volume: 0.3, delay: 460 }); },
  levelup: () => { arp([523, 784, 1047, 1319, 1568], 80, 120, { type: "square", volume: 0.25, filter: 5000  }); noise(500, { filter: "highpass", freq: 6000, volume: 0.15, delay: 380 }); },
  countdown: () => tone(660, 120, { type: "square", volume: 0.3, filter: 3000 }),
  go: () => { tone(1320, 320, { type: "square", volume: 0.32, filter: 4000 }); tone(660, 320, { type: "triangle", volume: 0.3 }); },
  achievement: () => { arp([1047, 1319, 1568, 2093], 70, 300, { type: "sine", volume: 0.4  }); noise(700, { filter: "highpass", freq: 7000, volume: 0.12, delay: 200 }); },
};

/** Fire a UI/game effect outside a game instance (launcher buttons, toasts…). */
export function playSfx(effect: SoundEffect) { PRESETS[effect]?.(); }

/** A short phrase on the music bus, for "test music" buttons (follows the music level). */
export function previewMusic() {
  arp([262, 330, 392, 523], 150, 260, { type: "triangle", volume: 0.6, bus: "music" });
  tone(131, 700, { type: "sine", volume: 0.7, bus: "music", attack: 0.02 });
}

/* ------------------------------------------------------------------ music */

/** Procedural background loops. Each theme is a 4-bar progression with bass, arpeggio and hats. */
export type MusicTheme = "arcade" | "drive" | "space" | "chill" | "puzzle" | "sport" | "tense";
interface ThemeDef { bpm: number; root: number; prog: number[][]; lead: OscillatorType; hats: boolean; swing?: number; arpOct: number; density: number }
const m = (semi: number) => semi; // readability: chords are semitone offsets from root
const THEMES: Record<MusicTheme, ThemeDef> = {
  arcade: { bpm: 128, root: 110, prog: [[0, 4, 7], [m(-3), 0, 4], [m(-7), -3, 0], [m(-5), -1, 2]], lead: "square", hats: true, arpOct: 2, density: 1 },
  drive: { bpm: 140, root: 98, prog: [[0, 3, 7], [m(-4), 0, 3], [m(-2), 2, 5], [m(-5), -2, 2]], lead: "sawtooth", hats: true, arpOct: 2, density: 1 },
  space: { bpm: 112, root: 87.3, prog: [[0, 3, 7], [m(5), 8, 12], [m(3), 7, 10], [m(-2), 2, 5]], lead: "sawtooth", hats: true, arpOct: 3, density: 0.75 },
  chill: { bpm: 84, root: 130.8, prog: [[0, 4, 7, 11], [m(-3), 0, 4, 7], [m(5), 9, 12, 16], [m(7), 11, 14, 17]], lead: "sine", hats: false, arpOct: 2, density: 0.5 },
  puzzle: { bpm: 96, root: 146.8, prog: [[0, 4, 7], [m(5), 9, 12], [m(-3), 0, 4], [m(7), 11, 14]], lead: "triangle", hats: false, arpOct: 2, density: 0.5 },
  sport: { bpm: 122, root: 116.5, prog: [[0, 4, 7], [m(5), 9, 12], [m(7), 11, 14], [m(5), 9, 12]], lead: "square", hats: true, swing: 0.1, arpOct: 2, density: 0.75 },
  tense: { bpm: 132, root: 92.5, prog: [[0, 3, 7], [m(1), 4, 8], [0, 3, 7], [m(-1), 3, 6]], lead: "sawtooth", hats: true, arpOct: 2, density: 1 },
};

const hz = (root: number, semi: number) => root * 2 ** (semi / 12);

class MusicPlayer {
  private timer: number | null = null;
  private step = 0;
  private next = 0;
  private theme: ThemeDef | null = null;

  start(name: MusicTheme) {
    const g = ctx();
    if (!g) return;
    this.stop();
    this.theme = THEMES[name];
    this.step = 0;
    this.next = g.ac.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.theme = null;
  }

  get playing() { return this.timer !== null; }

  private schedule() {
    const g = graph;
    const th = this.theme;
    if (!g || !th) return;
    const sixteenth = 60 / th.bpm / 4;
    while (this.next < g.ac.currentTime + 0.12) {
      const s = this.step % 64;
      const bar = Math.floor(s / 16);
      const pos = s % 16;
      const chord = th.prog[bar];
      const at = this.next + (pos % 2 === 1 && th.swing ? sixteenth * th.swing : 0);
      const delay = Math.max(0, (at - g.ac.currentTime) * 1000);
      if (!load().muted && load().musicVolume > 0) {
        // Bass on beats 1 & 3 plus a pickup.
        if (pos === 0 || pos === 8 || (pos === 14 && th.density >= 0.75)) {
          tone(hz(th.root / 2, chord[0]), sixteenth * 1000 * (pos === 14 ? 2 : 6), { type: "triangle", volume: 0.55, bus: "music", delay, attack: 0.01 });
        }
        // Arpeggio.
        const every = th.density >= 1 ? 1 : th.density >= 0.75 ? 2 : 4;
        if (pos % every === 0) {
          const n = chord[(pos / every) % chord.length];
          tone(hz(th.root * th.arpOct, n), sixteenth * 1000 * every * 0.9, { type: th.lead, volume: th.lead === "sine" ? 0.32 : 0.14, bus: "music", delay, filter: 2600, detune: th.lead === "sawtooth" ? 7 : 0 });
        }
        // Pad on chord change for calm themes.
        if (pos === 0 && th.density <= 0.5) chord.forEach((c) => tone(hz(th.root, c), sixteenth * 1000 * 15, { type: "sine", volume: 0.12, bus: "music", delay, attack: 0.4 }));
        // Hats / kick.
        if (th.hats) {
          if (pos % 4 === 2) noise(40, { filter: "highpass", freq: 8000, volume: 0.18, bus: "music", delay });
          if (pos % 8 === 0) tone(120, 140, { type: "sine", volume: 0.5, slideTo: 45, bus: "music", delay });
        }
      }
      this.next += sixteenth;
      this.step++;
    }
  }
}

export const music = new MusicPlayer();

/** Music theme per game module (falls back to "arcade"). */
export const GAME_THEMES: Record<string, MusicTheme> = {
  snake: "arcade", "brick-breaker": "arcade", "space-shooter": "space", "sky-glide": "chill", "highway-racer": "drive",
  "endless-runner": "drive", "fruit-slash": "sport", "merge-2048": "puzzle", minesweeper: "tense", "memory-match": "puzzle",
  sudoku: "chill", "penalty-shootout": "sport", "table-tennis": "sport", basketball: "sport", "tic-tac-toe": "puzzle", "cricket-batting": "sport","cricket-bowling": "sport", "mini-golf": "chill", chess: "chill", "pattern-mind": "puzzle", "world-quiz": "chill", "word-forge": "puzzle",nonogram: "chill","code-breaker": "puzzle", "power-link": "chill", "math-sprint": "puzzle", "trivia-quiz": "puzzle", "chroma-clash": "chill",
};

/* ------------------------------------------------------------------ game API */

/** The SoundApi handed to games. `isMuted` lets the launcher silence a specific instance. */
export function createSound(isMuted: () => boolean = () => false): SoundApi {
  return {
    get muted() { return isMuted() || load().muted; },
    play: (e) => { if (!isMuted()) PRESETS[e]?.(); },
    tone: (f, d, o) => { if (!isMuted()) tone(f, d, o); },
  };
}

// Development-only hook so browser tests can read the live mix (never shipped in production builds).
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  (window as unknown as { __pnAudio?: unknown }).__pnAudio = { readBusGains, mixGains, get: () => load() };
}
