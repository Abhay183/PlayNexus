import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";

/**
 * Penalty Duel vs CPU – the online shootout's rules against the computer.
 * Roles alternate: you shoot first, then keep goal. Shooter aims left / centre / right, keeper dives
 * (zones as seen from the penalty spot); same zone = saved. Five kicks each, settled early when one side
 * can't catch up, then sudden death in pairs; level after 15 each is a draw.
 * Score: 100 per goal you score, 150 per save you make, +400 for winning (+100 for a draw).
 */
const W = 800, H = 500;
const GX0 = 210, GX1 = 590, GY0 = 112, GY1 = 322; // goal mouth
const ZONES = ["Left", "Centre", "Right"] as const;
const REGULATION = 5, MAX_KICKS = 30;
const ZW = (GX1 - GX0) / 3;

interface Kick { shooter: 0 | 1; aim: number; dive: number; goal: boolean }
type Phase = "pick" | "fly" | "result";
interface S {
  kicks: Kick[];
  goals: [number, number];
  phase: Phase;
  t: number;
  hover: number | null;
  cur: Kick | null;
  score: number;
  saves: number;
  myAims: number[];
  myDives: number[];
  done: boolean;
  jitter: number;
}

const shooterOf = (n: number) => (n % 2) as 0 | 1; // 0 = you
const zoneX = (z: number) => GX0 + ZW * z + ZW / 2;

function decided(kicks: Kick[], goals: [number, number]) {
  const n = kicks.length;
  if (n <= REGULATION * 2) {
    const taken = [Math.ceil(n / 2), Math.floor(n / 2)];
    const left = [REGULATION - taken[0], REGULATION - taken[1]];
    return goals[0] > goals[1] + left[1] || goals[1] > goals[0] + left[0];
  }
  return n % 2 === 0 && (goals[0] !== goals[1] || n >= MAX_KICKS);
}

/** Most frequent zone in the player's recent history (ties → random among them). */
function habit(history: number[]) {
  const recent = history.slice(-6), counts = [0, 0, 0];
  for (const z of recent) counts[z]++;
  const max = Math.max(...counts);
  const top = [0, 1, 2].filter((z) => counts[z] === max);
  return top[Math.floor(Math.random() * top.length)];
}
const readChance = (d: string) => (d === "EASY" ? 0 : d === "HARD" ? 0.45 : 0.2);
const rnd3 = () => Math.floor(Math.random() * 3);

/** CPU keeper: sometimes reads your favourite corner. CPU shooter: sometimes avoids the side you dive to. */
function cpuPick(s: S, asKeeper: boolean, d: string) {
  const hist = asKeeper ? s.myAims : s.myDives;
  if (hist.length >= 2 && Math.random() < readChance(d)) {
    const h = habit(hist);
    if (asKeeper) return h;
    const others = [0, 1, 2].filter((z) => z !== h);
    return others[Math.floor(Math.random() * 2)];
  }
  return rnd3();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: "#07111f",
  init: () => ({ kicks: [], goals: [0, 0], phase: "pick", t: 0, hover: null, cur: null, score: 0, saves: 0, myAims: [], myDives: [], done: false, jitter: 0 }),
  onKeyDown(s, key, api) {
    if (s.phase !== "pick") return;
    const map: Record<string, number> = { ArrowLeft: 0, a: 0, "1": 0, ArrowDown: 1, ArrowUp: 1, s: 1, w: 1, "2": 1, ArrowRight: 2, d: 2, "3": 2 };
    if (key in map) choose(s, map[key], api);
  },
  onPointerMove(s, p) { s.hover = s.phase === "pick" ? zoneAt(p.x, p.y) : null; },
  onPointerDown(s, p, api) {
    if (s.phase !== "pick") return;
    const z = zoneAt(p.x, p.y);
    if (z !== null) choose(s, z, api);
  },
  update(s, dt, api) {
    if (s.phase === "pick") return;
    s.t += dt;
    if (s.phase === "fly" && s.t >= 0.9) {
      s.phase = "result"; s.t = 0;
      const k = s.cur!;
      if (k.goal) api.ctx.sound.play(k.shooter === 0 ? "score" : "lose");
      else api.ctx.sound.play(k.shooter === 1 ? "score" : "thud");
    } else if (s.phase === "result" && s.t >= 1.15) {
      if (s.done) return finish(s, api);
      s.phase = "pick"; s.t = 0; s.cur = null;
    }
  },
  render(s, g) {
    // Night sky + stands
    const sky = g.createLinearGradient(0, 0, 0, GY1);
    sky.addColorStop(0, "#0b1a33"); sky.addColorStop(1, "#13284a");
    g.fillStyle = sky; g.fillRect(0, 0, W, GY1);
    g.fillStyle = "rgba(255,255,255,0.04)";
    for (let i = 0; i < 60; i++) { const x = (i * 137) % W, y = 80 + ((i * 53) % 120); g.fillRect(x, y, 3, 3); }
    // Pitch
    const grass = g.createLinearGradient(0, GY1, 0, H);
    grass.addColorStop(0, "#14804f"); grass.addColorStop(1, "#0b5434");
    g.fillStyle = grass; g.fillRect(0, GY1, W, H - GY1);
    g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(90, H); g.lineTo(150, GY1 + 2); g.lineTo(W - 150, GY1 + 2); g.lineTo(W - 90, H); g.stroke();
    g.fillStyle = "rgba(255,255,255,0.8)"; g.beginPath(); g.ellipse(W / 2, 452, 10, 4, 0, 0, Math.PI * 2); g.fill();

    // Net
    g.fillStyle = "rgba(10,20,36,0.55)"; g.fillRect(GX0, GY0, GX1 - GX0, GY1 - GY0);
    g.strokeStyle = "rgba(255,255,255,0.13)"; g.lineWidth = 1;
    for (let x = GX0; x <= GX1; x += 16) { g.beginPath(); g.moveTo(x, GY0); g.lineTo(x, GY1); g.stroke(); }
    for (let y = GY0; y <= GY1; y += 16) { g.beginPath(); g.moveTo(GX0, y); g.lineTo(GX1, y); g.stroke(); }

    // Zone choice overlay
    const myShot = shooterOf(s.kicks.length) === 0;
    if (s.phase === "pick") {
      for (let z = 0; z < 3; z++) {
        const hot = s.hover === z;
        g.fillStyle = hot ? "rgba(255,181,71,0.22)" : "rgba(255,255,255,0.04)";
        g.fillRect(GX0 + ZW * z + 3, GY0 + 3, ZW - 6, GY1 - GY0 - 6);
        g.textAlign = "center"; g.font = "700 18px system-ui, sans-serif";
        g.fillStyle = hot ? PALETTE.amber : "rgba(247,248,252,0.55)";
        g.fillText(ZONES[z], zoneX(z), GY0 + (GY1 - GY0) / 2 - 6);
        g.font = "500 12px system-ui, sans-serif"; g.fillStyle = "rgba(247,248,252,0.4)";
        g.fillText(`key ${z + 1}`, zoneX(z), GY0 + (GY1 - GY0) / 2 + 14);
      }
    }
    // Posts
    g.strokeStyle = "#f4f6fb"; g.lineWidth = 9; g.lineJoin = "round";
    g.beginPath(); g.moveTo(GX0, GY1); g.lineTo(GX0, GY0); g.lineTo(GX1, GY0); g.lineTo(GX1, GY1); g.stroke();

    // Keeper + ball
    const k = s.cur;
    const p = s.phase === "fly" ? ease(Math.min(1, s.t / 0.9)) : s.phase === "result" ? 1 : 0;
    const diveZone = k ? k.dive : 1;
    keeper(g, (k ? shooterOf(s.kicks.length - 1) : shooterOf(s.kicks.length)) === 0 ? PALETTE.red : PALETTE.cyan, diveZone, p);
    let bx = W / 2, by = 452, br = 11;
    if (k) {
      const tx = zoneX(k.aim) + s.jitter * 30, ty = k.aim === 1 ? GY0 + 70 : GY0 + 60 + Math.abs(s.jitter) * 60;
      const end = k.goal ? { x: tx, y: ty } : { x: zoneX(k.dive) + (k.dive - 1) * 10, y: GY0 + 95 };
      const q = s.phase === "result" && !k.goal ? 1 + Math.min(1, s.t * 2) * 0.25 : p; // saved: rebound a little
      const fx = q <= 1 ? q : 1, back = q > 1 ? q - 1 : 0;
      bx = W / 2 + (end.x - W / 2) * fx;
      by = 452 + (end.y - 452) * fx - Math.sin(Math.min(1, fx) * Math.PI) * 40 + back * 120;
      br = 11 - 4 * Math.min(1, fx) + back * 3;
    }
    g.fillStyle = "rgba(0,0,0,0.3)"; g.beginPath(); g.ellipse(bx, Math.max(by + br, GY1) + 4, br, br * 0.35, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1b1f2b"; g.beginPath(); g.arc(bx, by, br * 0.35, 0, Math.PI * 2); g.fill();

    // Scoreboard
    g.fillStyle = "rgba(9,11,20,0.82)"; g.beginPath(); g.roundRect(W / 2 - 230, 14, 460, 70, 14); g.fill();
    g.textAlign = "center"; g.fillStyle = PALETTE.text; g.font = "800 34px system-ui, sans-serif";
    g.fillText(`${s.goals[0]} – ${s.goals[1]}`, W / 2, 62);
    g.font = "700 12px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
    g.fillText("YOU", W / 2 - 160, 36); g.fillText("CPU", W / 2 + 160, 36);
    const sd = s.kicks.length >= REGULATION * 2;
    if (sd) { g.fillStyle = PALETTE.amber; g.fillText("SUDDEN DEATH", W / 2, 30); }
    dots(g, s.kicks, 0, W / 2 - 160, 58);
    dots(g, s.kicks, 1, W / 2 + 160, 58);

    // Prompt / result
    g.textAlign = "center";
    if (s.phase === "pick") {
      g.font = "700 22px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
      g.fillText(myShot ? "Your kick – pick where to aim" : "You're in goal – pick where to dive", W / 2, 392);
      g.font = "500 14px system-ui, sans-serif"; g.fillStyle = "rgba(247,248,252,0.7)";
      g.fillText(myShot ? "The keeper guesses too. Same zone = saved." : "Guess the striker's zone to save it.", W / 2, 416);
    } else if (s.phase === "result" && k) {
      const good = k.goal === (k.shooter === 0);
      const label = k.goal ? "GOAL!" : "SAVED!";
      g.font = "900 54px system-ui, sans-serif";
      g.fillStyle = good ? PALETTE.green : PALETTE.red;
      g.globalAlpha = Math.min(1, s.t * 5);
      g.fillText(label, W / 2, 400);
      g.globalAlpha = 1;
      g.font = "500 14px system-ui, sans-serif"; g.fillStyle = "rgba(247,248,252,0.75)";
      g.fillText(`${k.shooter === 0 ? "You" : "CPU"} aimed ${ZONES[k.aim].toLowerCase()} · ${k.shooter === 0 ? "CPU" : "you"} dived ${ZONES[k.dive].toLowerCase()}`, W / 2, 428);
    }
    g.textAlign = "start";
  },
});

const ease = (x: number) => 1 - (1 - x) * (1 - x);

function zoneAt(x: number, y: number) {
  if (x < GX0 || x > GX1 || y < GY0 - 10 || y > GY1 + 30) return null;
  return Math.min(2, Math.floor((x - GX0) / ZW));
}

function dots(g: CanvasRenderingContext2D, kicks: Kick[], who: 0 | 1, cx: number, y: number) {
  const mine = kicks.filter((k) => k.shooter === who);
  const slots = Math.max(REGULATION, mine.length > REGULATION ? Math.min(mine.length, 8) : REGULATION);
  const shown = mine.slice(-slots);
  for (let i = 0; i < slots; i++) {
    const x = cx + (i - (slots - 1) / 2) * 18, k = shown[i];
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2);
    if (!k) { g.strokeStyle = "rgba(150,158,179,0.6)"; g.lineWidth = 1.5; g.stroke(); continue; }
    g.fillStyle = k.goal ? PALETTE.green : PALETTE.red; g.fill();
  }
}

/** Stylised keeper: dives toward `zone` as `p` goes 0 → 1. */
function keeper(g: CanvasRenderingContext2D, kit: string, zone: number, p: number) {
  const dir = zone - 1;
  const x = W / 2 + dir * 120 * p, y = GY1 - 58 - (dir === 0 ? 34 * Math.sin(p * Math.PI) : 18 * p);
  g.save();
  g.translate(x, y);
  g.rotate(dir * 1.15 * p);
  g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(0, 62, 30, 6, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#20263a"; g.lineWidth = 9; g.lineCap = "round";
  g.beginPath(); g.moveTo(-8, 22); g.lineTo(-12, 56); g.moveTo(8, 22); g.lineTo(12, 56); g.stroke(); // legs
  g.strokeStyle = kit; g.lineWidth = 8;
  const reach = 22 + 16 * p;
  g.beginPath(); g.moveTo(-12, -10); g.lineTo(-reach, -34 - 10 * p); g.moveTo(12, -10); g.lineTo(reach, -34 - 10 * p); g.stroke(); // arms
  g.fillStyle = kit; g.beginPath(); g.roundRect(-16, -18, 32, 44, 10); g.fill(); // body
  g.fillStyle = "#f2c9a0"; g.beginPath(); g.arc(0, -30, 11, 0, Math.PI * 2); g.fill(); // head
  g.fillStyle = PALETTE.amber;
  g.beginPath(); g.arc(-reach, -36 - 10 * p, 7, 0, Math.PI * 2); g.arc(reach, -36 - 10 * p, 7, 0, Math.PI * 2); g.fill(); // gloves
  g.restore();
}

function choose(s: S, zone: number, api: CanvasApi) {
  const shooter = shooterOf(s.kicks.length);
  const d = api.ctx.difficulty;
  const aim = shooter === 0 ? zone : cpuPick(s, false, d);
  const dive = shooter === 0 ? cpuPick(s, true, d) : zone;
  if (shooter === 0) s.myAims.push(zone); else s.myDives.push(zone);
  const kick: Kick = { shooter, aim, dive, goal: aim !== dive };
  s.kicks.push(kick);
  if (kick.goal) s.goals[shooter]++;
  if (kick.goal && shooter === 0) s.score += 100;
  if (!kick.goal && shooter === 1) { s.score += 150; s.saves++; }
  api.setScore(s.score);
  s.cur = kick; s.phase = "fly"; s.t = 0; s.hover = null; s.jitter = Math.random() * 2 - 1;
  s.done = decided(s.kicks, s.goals);
  api.ctx.sound.play("swipe");
}

function finish(s: S, api: CanvasApi) {
  const won = s.goals[0] > s.goals[1], draw = s.goals[0] === s.goals[1];
  s.score += won ? 400 : draw ? 100 : 0;
  api.setScore(s.score);
  api.ctx.sound.play(won ? "win" : "lose");
  api.end({
    score: s.score, won,
    breakdown: [
      { label: "Final score", value: `${s.goals[0]} – ${s.goals[1]}` },
      { label: "Your goals", value: String(s.goals[0]) },
      { label: "Your saves", value: String(s.saves) },
    ],
  });
}
