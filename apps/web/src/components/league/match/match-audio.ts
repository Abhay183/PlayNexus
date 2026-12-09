/**
 * Match audio with independent channels – Crowd, Effects and (spoken) Commentary.
 *
 *   effects voices ─ fx bus ────┐
 *   crowd bed + swells ─ crowd bus ┴─ master (site volume × mute) ─ compressor ─ speakers
 *   commentary ─ browser SpeechSynthesis (free, built in; OFF by default), volume = master × commentary
 *
 * Everything is synthesised with WebAudio (no recorded audio). The site-wide mute / master volume / effects level
 * from games/engine/sound.ts still apply on top of the per-channel match levels (lib/preferences.ts match* keys).
 * The scene's onCue hooks are routed here; the 2D fallback uses cuesForBall() to get the same sounds.
 */
import { audioSettings } from "@/games/engine/sound";
import type { BallEvent } from "@/league/engine";
import type { SceneCue } from "./scene3d";

export interface MatchAudioLevels { crowd: number; effects: number; commentary: number; speech: boolean }

interface Graph { ac: AudioContext; master: GainNode; fx: GainNode; crowd: GainNode; bed: GainNode; noise: AudioBuffer }

export class MatchAudio {
  private g: Graph | null = null;
  private levels: MatchAudioLevels = { crowd: 0.7, effects: 0.9, commentary: 0.8, speech: false };
  private offSettings: (() => void) | null = null;
  private dead = false;
  private excitement = 0;
  private decay: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.offSettings = audioSettings.subscribe(() => this.apply());
  }

  setLevels(l: MatchAudioLevels) {
    this.levels = l;
    if (!l.speech) this.stopSpeech();
    this.apply();
  }

  /** Lazily builds the graph (call from a user gesture or a cue that follows one). */
  private graph(): Graph | null {
    if (this.dead || typeof window === "undefined") return null;
    if (!this.g) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        const ac = new Ctor();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 4;
        const master = ac.createGain(); master.connect(comp).connect(ac.destination);
        const fx = ac.createGain(); fx.connect(master);
        const crowd = ac.createGain(); crowd.connect(master);
        const len = ac.sampleRate * 2;
        const noise = ac.createBuffer(1, len, ac.sampleRate);
        const d = noise.getChannelData(0);
        // Pink-ish noise (cheap 1-pole filter) – a softer base for crowd sounds.
        let b = 0;
        for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = b * 3.2 + w * 0.15; }
        // Crowd bed: a looping murmur whose level follows the excitement.
        const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
        const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 620; bp.Q.value = 0.6;
        const bed = ac.createGain(); bed.gain.value = 0.0;
        src.connect(bp).connect(bed).connect(crowd);
        src.start();
        this.g = { ac, master, fx, crowd, bed, noise };
        this.apply();
        this.decay = setInterval(() => this.tickBed(), 120);
      } catch {
        return null;
      }
    }
    if (this.g.ac.state === "suspended") void this.g.ac.resume().catch(() => {});
    return this.g;
  }

  private masterLevel() {
    const s = audioSettings.get();
    return s.muted ? 0 : s.volume;
  }

  private apply() {
    const g = this.g;
    if (!g) return;
    const t = g.ac.currentTime;
    const s = audioSettings.get();
    g.master.gain.setTargetAtTime(this.masterLevel(), t, 0.05);
    g.fx.gain.setTargetAtTime(this.levels.effects * s.sfxVolume, t, 0.05);
    g.crowd.gain.setTargetAtTime(this.levels.crowd, t, 0.05);
  }

  private tickBed() {
    const g = this.g;
    if (!g) return;
    this.excitement *= 0.93;
    const target = 0.05 + this.excitement * 0.5;
    g.bed.gain.setTargetAtTime(target, g.ac.currentTime, 0.25);
  }

  /** Keeps the crowd murmur running quietly (call when the match screen is active and the user interacted). */
  wake() { this.graph(); }

  /* ------------------------------------------------------------ voices */

  private tone(freq: number, ms: number, o: { type?: OscillatorType; vol?: number; slide?: number; delay?: number } = {}) {
    const g = this.graph();
    if (!g) return;
    const t = g.ac.currentTime + (o.delay ?? 0) / 1000;
    const osc = g.ac.createOscillator();
    osc.type = o.type ?? "triangle";
    osc.frequency.setValueAtTime(freq, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + ms / 1000);
    const v = g.ac.createGain();
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(Math.max(0.0002, (o.vol ?? 0.5) * 0.35), t + 0.004);
    v.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(v).connect(g.fx);
    osc.start(t); osc.stop(t + ms / 1000 + 0.02);
  }

  private burst(ms: number, o: { bus?: "fx" | "crowd"; vol?: number; freq?: number; to?: number; q?: number; type?: BiquadFilterType; attack?: number; delay?: number } = {}) {
    const g = this.graph();
    if (!g) return;
    const t = g.ac.currentTime + (o.delay ?? 0) / 1000;
    const src = g.ac.createBufferSource(); src.buffer = g.noise;
    const f = g.ac.createBiquadFilter(); f.type = o.type ?? "bandpass"; f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.freq ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + ms / 1000);
    const v = g.ac.createGain();
    const a = (o.attack ?? 0.005);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(Math.max(0.0002, (o.vol ?? 0.5) * 0.6), t + a);
    v.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    src.connect(f).connect(v).connect(o.bus === "crowd" ? g.crowd : g.fx);
    src.start(t, Math.random()); src.stop(t + ms / 1000 + 0.05);
  }

  private swell(level: number, ms: number) {
    this.excitement = Math.min(1, Math.max(this.excitement, level));
    this.burst(ms, { bus: "crowd", vol: 0.35 + level * 0.5, freq: 700, to: 1100, q: 0.5, attack: 0.25 });
    this.burst(ms * 0.8, { bus: "crowd", vol: 0.15 + level * 0.25, freq: 2400, q: 0.7, attack: 0.3, type: "bandpass" });
  }

  /** Scene audio cue → sound (no whistles: cricket has none). */
  cue(c: SceneCue, v = 1) {
    if (this.dead) return;
    switch (c) {
      case "runup": this.excitement = Math.max(this.excitement, 0.15 * v); break;
      case "release": this.burst(260, { freq: 500, to: 2200, vol: 0.25 * v, attack: 0.06 }); break;
      case "bounce": this.tone(150, 70, { type: "sine", vol: 0.35, slide: 90 }); break;
      case "bat": this.tone(240, 80, { vol: 0.55 + v * 0.35, slide: 130 }); this.burst(45, { freq: 2600, vol: 0.45 * v, q: 1.2 }); this.tone(95, 120, { type: "sine", vol: 0.4 * v, slide: 60 }); break;
      case "edge": this.tone(950, 45, { type: "square", vol: 0.22, slide: 620 }); break;
      case "pad": this.tone(130, 90, { type: "sine", vol: 0.45, slide: 70 }); this.burst(60, { freq: 500, vol: 0.2 }); break;
      case "keeper": this.tone(170, 70, { type: "sine", vol: 0.4 * v, slide: 90 }); this.burst(40, { freq: 900, vol: 0.2 }); break;
      case "stumps": for (let i = 0; i < 4; i++) this.tone(520 + i * 140, 90, { type: "triangle", vol: 0.45, delay: i * 35, slide: 300 + i * 60 }); this.burst(140, { freq: 1800, vol: 0.4 }); break;
      case "catch": this.tone(160, 110, { type: "sine", vol: 0.5, slide: 80 }); this.burst(60, { freq: 700, vol: 0.3 }); break;
      case "throw": this.burst(200, { freq: 600, to: 1600, vol: 0.18 * v, attack: 0.04 }); break;
      case "pickup": this.burst(50, { freq: 1200, vol: 0.12 }); break;
      case "dive": this.burst(260, { freq: 400, to: 250, vol: 0.25 * v, attack: 0.02, type: "lowpass" }); break;
      case "whoosh": this.burst(200, { freq: 700, to: 2600, vol: 0.2 * v, attack: 0.05 }); break;
      case "boundary": this.swell(0.6 * v, 1400); break;
      case "four": this.swell(0.75 * v, 1800); this.tone(880, 90, { vol: 0.25, delay: 60 }); this.tone(1320, 140, { vol: 0.22, delay: 140 }); break;
      case "six": this.swell(1, 2600); this.tone(784, 110, { vol: 0.25, delay: 80 }); this.tone(1175, 120, { vol: 0.25, delay: 180 }); this.tone(1568, 220, { vol: 0.22, delay: 290 }); break;
      case "crowd": this.swell(0.5 * v, 1500); break;
      case "crowdBig": this.swell(Math.min(1, v), 2800); break;
      case "groan": this.excitement = Math.max(this.excitement, 0.3); this.burst(900, { bus: "crowd", freq: 900, to: 380, vol: 0.4, attack: 0.08, q: 0.6 }); break;
      case "appeal": this.swell(0.7, 900); break;
      case "umpire": break;
      default: break;
    }
  }

  /** 2D fallback (no scene cues): the same sounds derived from the decided event. */
  ball(e: BallEvent) {
    for (const [c, v] of cuesForBall(e)) this.cue(c, v);
  }

  win() { this.swell(1, 3500); [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 220, { vol: 0.35, delay: i * 120 })); }

  /* ------------------------------------------------------------ commentary (speech) */

  say(text: string, opts: { interrupt?: boolean } = {}) {
    if (!this.levels.speech || this.dead || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const vol = this.masterLevel() * this.levels.commentary;
    if (vol <= 0.01 || !text.trim()) return;
    try {
      const s = window.speechSynthesis;
      if (opts.interrupt !== false) s.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 220));
      u.volume = Math.min(1, vol);
      u.rate = 1.05;
      u.lang = "en-GB";
      s.speak(u);
    } catch { /* speech unavailable */ }
  }

  stopSpeech() {
    try { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }

  /** Pause: silence speech, freeze the crowd bed. */
  setPaused(p: boolean) {
    const g = this.g;
    if (p) this.stopSpeech();
    if (!g) return;
    if (p) void g.ac.suspend().catch(() => {}); else void g.ac.resume().catch(() => {});
  }

  dispose() {
    this.dead = true;
    this.offSettings?.();
    this.stopSpeech();
    if (this.decay) clearInterval(this.decay);
    if (this.g) void this.g.ac.close().catch(() => {});
    this.g = null;
  }
}

/** Sounds for a decided ball when no 3D scene emits cues (2D fallback). Pure. */
export function cuesForBall(e: BallEvent): [SceneCue, number][] {
  const out: [SceneCue, number][] = [["release", 0.6]];
  const wk = e.wicket && !e.freeHitSaved ? e.wicket.kind : null;
  if (wk === "bowled") out.push(["stumps", 1], ["crowdBig", 0.9]);
  else if (wk === "caught") out.push(["bat", 0.6], ["catch", 1], ["crowdBig", 0.9]);
  else if (wk === "lbw") out.push(["pad", 1], ["appeal", 1], ["crowd", 0.8]);
  else if (wk === "stumped" || wk === "run_out" || wk === "hit_wicket") out.push(["stumps", 0.9], ["crowd", 0.9]);
  else if (e.boundary === 6) out.push(["bat", 1], ["six", 1]);
  else if (e.boundary === 4) out.push(["bat", 0.9], ["four", 1]);
  else if (e.runs > 0) out.push(["bat", Math.min(1, 0.5 + e.runs * 0.15)]);
  else if ((e.contact ?? 0) > 0.2) out.push(["bat", 0.4]);
  else out.push(["keeper", 0.5]);
  return out;
}
