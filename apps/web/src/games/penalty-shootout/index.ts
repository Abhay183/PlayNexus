import { canvasGame, clamp, PALETTE, rand, type CanvasApi } from "../engine/canvas-game";

/** Penalty Kings – take penalties against an AI keeper, then save the CPU's shots. */
const W = 800;
const H = 500;
const GL = 230, GR = 570, GT = 110, GB = 270;
const GW = GR - GL, GH = GB - GT;
const SPOT = { x: 400, y: 448 };
const REST = { u: 0.5, v: 0.33 };
const DIVE_TIME = 0.32;
const V_SCALE = GH / GW;
const RUNUP = 1.2;
const RESULT_TIME = 1.5;
const ROUNDS = 5;

const CFG = {
  EASY: { aimSpeed: 1.5, powerSpeed: 2.8, predict: 0.22, aiReach: 0.13, aiReact: 0.2, myReach: 0.22, shotTime: 0.8, aiMiss: 0.16, hint: 1, adapt: 0 },
  NORMAL: { aimSpeed: 2.1, powerSpeed: 3.6, predict: 0.38, aiReach: 0.15, aiReact: 0.12, myReach: 0.19, shotTime: 0.66, aiMiss: 0.1, hint: 0.7, adapt: 0.35 },
  HARD: { aimSpeed: 2.8, powerSpeed: 4.5, predict: 0.52, aiReach: 0.17, aiReact: 0.07, myReach: 0.17, shotTime: 0.54, aiMiss: 0.06, hint: 0, adapt: 0.6 },
} as const;

type Phase = "aim" | "power" | "runup" | "flight" | "result";
type Outcome = "goal" | "save" | "miss" | "post";
interface Keeper { from: { u: number; v: number }; to: { u: number; v: number }; start: number }
interface S {
  cfg: (typeof CFG)[keyof typeof CFG];
  kick: number;
  phase: Phase;
  pt: number;
  aim: { u: number; v: number };
  power: number;
  target: { u: number; v: number };
  flightTime: number;
  keeper: Keeper;
  dived: boolean;
  hint: { u: number; v: number } | null;
  ball: { x: number; y: number; r: number; vx: number; vy: number };
  outcome: Outcome | null;
  myGoals: number;
  cpuGoals: number;
  saves: number;
  myLog: boolean[];
  cpuLog: boolean[];
  score: number;
  netShake: number;
  over: boolean;
  sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[];
}

const gx = (u: number) => GL + u * GW;
const gy = (v: number) => GB - v * GH;
const playerShooting = (s: S) => s.kick % 2 === 0;

function keeperPos(k: Keeper, t: number) {
  const p = clamp((t - k.start) / DIVE_TIME, 0, 1);
  const e = 1 - (1 - p) * (1 - p);
  return { u: k.from.u + (k.to.u - k.from.u) * e, v: k.from.v + (k.to.v - k.from.v) * e };
}

/** Boot meeting ball: a low thump plus the ball whooshing away. */
function kickSound(api: CanvasApi) {
  api.ctx.sound.tone(150, 90, { type: "sine", volume: 0.65, slideTo: 60 });
  api.ctx.sound.play("swipe");
}

function resetKick(s: S) {
  s.phase = playerShooting(s) ? "aim" : "runup";
  s.pt = 0;
  s.power = 0;
  s.dived = false;
  s.hint = null;
  s.outcome = null;
  s.keeper = { from: { ...REST }, to: { ...REST }, start: 1e9 };
  s.ball = { x: SPOT.x, y: SPOT.y, r: 14, vx: 0, vy: 0 };
  if (!playerShooting(s)) {
    // CPU picks its shot now; the run-up may reveal a hint on easier levels.
    const miss = Math.random() < s.cfg.aiMiss;
    const side = Math.random() < 0.5 ? -1 : 1;
    const centre = Math.random() < 0.15;
    const u = miss ? 0.5 + side * rand(0.52, 0.62) : centre ? rand(0.4, 0.6) : 0.5 + side * rand(0.18, 0.44);
    const v = miss && Math.random() < 0.5 ? rand(1.05, 1.2) : rand(0.06, 0.88);
    s.target = { u: miss && v > 1 ? clamp(u, 0.1, 0.9) : u, v };
    s.flightTime = s.cfg.shotTime * rand(0.92, 1.1);
    if (s.cfg.hint > 0) {
      const honest = Math.random() < s.cfg.hint;
      const hu = honest ? s.target.u : 1 - s.target.u;
      s.hint = { u: clamp(hu + rand(-0.08, 0.08), 0.05, 0.95), v: clamp(s.target.v + rand(-0.15, 0.15), 0.05, 0.95) };
    }
  }
}

function shoot(s: S, api: CanvasApi) {
  const p = s.power;
  let v = s.aim.v + rand(-0.03, 0.03);
  if (p > 0.85) v += (p - 0.85) * 3.2;
  s.target = { u: s.aim.u + rand(-0.03, 0.03), v: Math.max(0.02, v) };
  s.flightTime = 0.85 - p * 0.45;
  s.phase = "flight";
  s.pt = 0;
  kickSound(api);
  // AI keeper: either reads the shot or guesses.
  let to: { u: number; v: number };
  if (Math.random() < s.cfg.predict) to = { u: s.target.u + rand(-0.06, 0.06), v: s.target.v + rand(-0.1, 0.1) };
  else if (Math.random() < 0.15) to = { u: 0.5, v: rand(0.15, 0.6) };
  else to = { u: Math.random() < 0.5 ? rand(0.12, 0.35) : rand(0.65, 0.88), v: rand(0.05, 0.75) };
  to = { u: clamp(to.u, 0.1, 0.9), v: clamp(to.v, 0.05, 0.75) };
  s.keeper = { from: { ...REST }, to, start: s.cfg.aiReact };
}

function playerDive(s: S, u: number, v: number, api: CanvasApi) {
  if (s.dived || playerShooting(s) || (s.phase !== "runup" && s.phase !== "flight")) return;
  s.dived = true;
  const to = { u: clamp(u, 0.05, 0.95), v: clamp(v, 0.05, 0.85) };
  // Committing too early lets smarter shooters switch sides.
  if (s.phase === "runup" && s.pt < RUNUP - 0.25 && Math.random() < s.cfg.adapt && s.target.v <= 1 && s.target.u >= 0 && s.target.u <= 1) {
    const away = to.u < 0.5 ? rand(0.68, 0.9) : to.u > 0.5 ? rand(0.1, 0.32) : (Math.random() < 0.5 ? rand(0.1, 0.25) : rand(0.75, 0.9));
    s.target = { u: away, v: s.target.v };
  }
  s.keeper = { from: { ...REST }, to, start: s.phase === "runup" ? s.pt - RUNUP : s.pt };
  api.ctx.sound.play("whoosh");
}

function resolve(s: S, api: CanvasApi) {
  const { u, v } = s.target;
  const k = keeperPos(s.keeper, s.flightTime);
  const reach = playerShooting(s) ? s.cfg.aiReach * (u < 0.12 || u > 0.88 ? 0.7 : 1) : s.cfg.myReach;
  const inside = u >= 0 && u <= 1 && v <= 1;
  const nearFrame = !inside && (u > -0.035 && u < 1.035 && v < 1.04);
  let outcome: Outcome;
  if (!inside) outcome = nearFrame ? "post" : "miss";
  else if (Math.hypot(k.u - u, (k.v - v) * V_SCALE) < reach) outcome = "save";
  else outcome = "goal";
  s.outcome = outcome;
  s.phase = "result";
  s.pt = 0;
  const mine = playerShooting(s);
  const goal = outcome === "goal";
  if (mine) { s.myLog.push(goal); if (goal) s.myGoals++; } else { s.cpuLog.push(goal); if (goal) s.cpuGoals++; }
  if (!mine && outcome === "save") s.saves++;
  if (goal) {
    s.netShake = 1;
    s.ball.vx = (u - 0.5) * 40; s.ball.vy = -30;
    burst(s, s.ball.x, s.ball.y, mine ? PALETTE.green : PALETTE.red);
    if (mine) api.ctx.sound.play("score");
    else api.ctx.sound.tone(330, 320, { type: "triangle", volume: 0.4, slideTo: 196 });
  } else if (outcome === "save") {
    s.ball.vx = (u < k.u ? -1 : 1) * rand(150, 260); s.ball.vy = rand(-120, 60);
    burst(s, s.ball.x, s.ball.y, PALETTE.cyan);
    api.ctx.sound.play("thud"); // ball into the gloves
    api.ctx.sound.play(mine ? "hit" : "powerup");
  } else if (outcome === "post") {
    s.ball.vx = (u < 0.5 ? -1 : 1) * 180; s.ball.vy = v > 1 ? -160 : 80;
    // Woodwork: ringing metallic clang.
    api.ctx.sound.tone(880, 320, { type: "square", volume: 0.25, slideTo: 840 });
    api.ctx.sound.play("thud");
  } else {
    s.ball.vx = (s.ball.x - SPOT.x) * 1.2; s.ball.vy = (s.ball.y - SPOT.y) * 1.2;
    api.ctx.sound.play(mine ? "error" : "coin");
  }
  s.score = (s.myGoals + s.saves) * 100;
  api.setScore(s.score);
}

function burst(s: S, x: number, y: number, color: string) {
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, sp = rand(60, 240);
    s.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.4, 0.9), color });
  }
}

function decided(s: S): boolean {
  const a = s.myLog.length, b = s.cpuLog.length;
  if (a <= ROUNDS && b <= ROUNDS) {
    if (s.myGoals > s.cpuGoals + (ROUNDS - b)) return true;
    if (s.cpuGoals > s.myGoals + (ROUNDS - a)) return true;
    if (a === ROUNDS && b === ROUNDS) return s.myGoals !== s.cpuGoals;
    return false;
  }
  return a === b && s.myGoals !== s.cpuGoals;
}

function drawKeeper(g: CanvasRenderingContext2D, u: number, v: number, lean: number, color: string, scale: number) {
  const x = gx(u), y = gy(v);
  g.save();
  g.translate(x, y);
  g.rotate(lean);
  g.scale(scale, scale);
  g.shadowColor = color; g.shadowBlur = 14;
  g.fillStyle = color;
  g.beginPath(); g.roundRect(-16, -26, 32, 46, 10); g.fill(); // torso
  g.shadowBlur = 0;
  g.fillStyle = "#1a1f35";
  g.fillRect(-14, 18, 11, 34); g.fillRect(3, 18, 11, 34); // legs
  g.fillStyle = "#F2C9A0";
  g.beginPath(); g.arc(0, -38, 11, 0, Math.PI * 2); g.fill();
  g.strokeStyle = color; g.lineWidth = 9; g.lineCap = "round";
  g.beginPath(); g.moveTo(-14, -20); g.lineTo(-34, -48); g.moveTo(14, -20); g.lineTo(34, -48); g.stroke();
  g.fillStyle = PALETTE.text;
  g.beginPath(); g.arc(-35, -50, 7, 0, Math.PI * 2); g.arc(35, -50, 7, 0, Math.PI * 2); g.fill();
  g.restore();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: "#07140F",
  init(api) {
    const s: S = {
      cfg: CFG[api.ctx.difficulty], kick: 0, phase: "aim", pt: 0, aim: { u: 0.5, v: 0.5 }, power: 0,
      target: { u: 0.5, v: 0.5 }, flightTime: 0.6, keeper: { from: { ...REST }, to: { ...REST }, start: 1e9 },
      dived: false, hint: null, ball: { x: SPOT.x, y: SPOT.y, r: 14, vx: 0, vy: 0 }, outcome: null,
      myGoals: 0, cpuGoals: 0, saves: 0, myLog: [], cpuLog: [], score: 0, netShake: 0, over: false, sparks: [],
    };
    resetKick(s);
    return s;
  },
  onKeyDown(s, key, api) {
    if (s.phase === "aim" && (key === " " || key === "Enter")) { s.phase = "power"; s.pt = 0; api.ctx.sound.play("select"); return; }
    if (s.phase === "power" && (key === " " || key === "Enter")) { shoot(s, api); return; }
    if (playerShooting(s)) return;
    const hi = api.held("ArrowUp", "w", "W"), lo = api.held("ArrowDown", "s", "S");
    const v = hi ? 0.75 : lo ? 0.1 : 0.4;
    if (key === "ArrowLeft" || key === "a" || key === "A") playerDive(s, 0.15, v, api);
    else if (key === "ArrowRight" || key === "d" || key === "D") playerDive(s, 0.85, v, api);
    else if (key === "ArrowUp" || key === "w" || key === "W") playerDive(s, 0.5, 0.8, api);
    else if (key === " " || key === "ArrowDown" || key === "s" || key === "S") playerDive(s, 0.5, 0.12, api);
  },
  onPointerDown(s, p, api) {
    if (s.phase === "aim") { s.phase = "power"; s.pt = 0; api.ctx.sound.play("select"); }
    else if (s.phase === "power") shoot(s, api);
    else playerDive(s, (p.x - GL) / GW, (GB - p.y) / GH, api);
  },
  update(s, dt, api) {
    s.pt += dt;
    s.netShake = Math.max(0, s.netShake - dt * 1.5);
    for (const sp of s.sparks) { sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 300 * dt; sp.life -= dt; }
    s.sparks = s.sparks.filter((sp) => sp.life > 0);
    const now = api.time;
    if (s.phase === "aim") {
      const w = s.cfg.aimSpeed;
      s.aim = { u: 0.5 + 0.56 * Math.sin(now * w), v: 0.5 + 0.56 * Math.sin(now * w * 1.37 + 1.1) };
    } else if (s.phase === "power") {
      s.power = (1 - Math.cos(s.pt * s.cfg.powerSpeed)) / 2;
    } else if (s.phase === "runup") {
      if (s.pt >= RUNUP) {
        s.phase = "flight";
        s.pt -= RUNUP;
        kickSound(api);
      }
    } else if (s.phase === "flight") {
      const f = clamp(s.pt / s.flightTime, 0, 1);
      const e = f * 0.4 + (1 - (1 - f) * (1 - f)) * 0.6;
      const tx = gx(s.target.u), ty = gy(s.target.v);
      s.ball.x = SPOT.x + (tx - SPOT.x) * e;
      s.ball.y = SPOT.y + (ty - SPOT.y) * e - Math.sin(Math.PI * f) * 26;
      s.ball.r = 14 - 7 * e;
      if (f >= 1) resolve(s, api);
    } else if (s.phase === "result") {
      s.ball.x += s.ball.vx * dt; s.ball.y += s.ball.vy * dt;
      s.ball.vy += (s.outcome === "goal" ? 60 : 500) * dt;
      if (s.outcome === "goal") { s.ball.vx *= 0.9; s.ball.y = Math.min(s.ball.y, GB - s.ball.r); }
      if (s.pt >= RESULT_TIME && !s.over) {
        if (decided(s)) {
          s.over = true;
          const won = s.myGoals > s.cpuGoals;
          s.score = (s.myGoals + s.saves) * 100 + (won ? 500 : 0);
          api.setScore(s.score);
          api.ctx.sound.play(won ? "win" : "lose");
          api.end({ score: s.score, won });
          return;
        }
        s.kick++;
        resetKick(s);
      }
    }
  },
  render(s, g, api) {
    // stadium
    const sky = g.createLinearGradient(0, 0, 0, GT + 20);
    sky.addColorStop(0, "#0B0E22"); sky.addColorStop(1, "#1B1748");
    g.fillStyle = sky; g.fillRect(0, 0, W, GT + 30);
    for (let i = 0; i < 160; i++) {
      const x = (i * 97) % W, y = 18 + ((i * 53) % 70);
      g.fillStyle = ["rgba(128,92,255,0.5)", "rgba(0,212,255,0.4)", "rgba(255,77,109,0.4)", "rgba(247,248,252,0.25)"][i % 4];
      g.beginPath(); g.arc(x, y + Math.sin(api.time * 3 + i) * (s.netShake > 0 ? 3 : 0.6), 3, 0, Math.PI * 2); g.fill();
    }
    for (const lx of [80, 720]) {
      const lg = g.createRadialGradient(lx, 10, 0, lx, 10, 120);
      lg.addColorStop(0, "rgba(247,248,252,0.35)"); lg.addColorStop(1, "rgba(247,248,252,0)");
      g.fillStyle = lg; g.fillRect(lx - 120, 0, 240, 130);
    }
    // pitch with perspective stripes
    const top = GT + 30;
    for (let i = 0; i < 8; i++) {
      const y0 = top + (H - top) * Math.pow(i / 8, 1.4), y1 = top + (H - top) * Math.pow((i + 1) / 8, 1.4);
      g.fillStyle = i % 2 ? "#0F5A36" : "#13693F";
      g.fillRect(0, y0, W, y1 - y0 + 1);
    }
    g.strokeStyle = "rgba(247,248,252,0.55)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, GB); g.lineTo(W, GB); g.stroke();
    g.beginPath(); g.moveTo(GL - 60, GB); g.lineTo(GL - 110, GB + 60); g.lineTo(GR + 110, GB + 60); g.lineTo(GR + 60, GB); g.stroke();
    g.beginPath(); g.moveTo(GL - 170, GB); g.lineTo(60, H - 20); g.moveTo(GR + 170, GB); g.lineTo(W - 60, H - 20); g.stroke();
    g.fillStyle = "rgba(247,248,252,0.7)"; g.beginPath(); g.ellipse(SPOT.x, SPOT.y + 10, 6, 3, 0, 0, Math.PI * 2); g.fill();

    // net
    const shake = Math.sin(api.time * 40) * 4 * s.netShake;
    const bl = GL + 30, br = GR - 30, bt = GT - 14 + shake, bb = GB - 36;
    g.fillStyle = "rgba(9,11,20,0.35)"; g.fillRect(bl, bt, br - bl, bb - bt);
    g.strokeStyle = "rgba(247,248,252,0.18)"; g.lineWidth = 1;
    for (let x = bl; x <= br; x += 14) { g.beginPath(); g.moveTo(x, bt); g.lineTo(x, bb); g.stroke(); }
    for (let y = bt; y <= bb; y += 14) { g.beginPath(); g.moveTo(bl, y); g.lineTo(br, y); g.stroke(); }
    g.beginPath(); g.moveTo(GL, GT); g.lineTo(bl, bt); g.moveTo(GR, GT); g.lineTo(br, bt); g.moveTo(GL, GB); g.lineTo(bl, bb); g.moveTo(GR, GB); g.lineTo(br, bb); g.stroke();

    // keeper
    const mine = playerShooting(s);
    const t = s.phase === "flight" || s.phase === "result" ? (s.phase === "flight" ? s.pt : s.flightTime) : s.phase === "runup" ? s.pt - RUNUP : -1;
    const k = keeperPos(s.keeper, t);
    const lean = (k.u - 0.5) * 2.2;
    drawKeeper(g, k.u, k.v, lean, mine ? PALETTE.red : PALETTE.cyan, 1);

    // posts
    g.strokeStyle = PALETTE.text; g.lineWidth = 7; g.lineCap = "round";
    g.shadowColor = PALETTE.text; g.shadowBlur = 12;
    g.beginPath(); g.moveTo(GL, GB); g.lineTo(GL, GT); g.lineTo(GR, GT); g.lineTo(GR, GB); g.stroke();
    g.shadowBlur = 0;

    // hint & aim
    if (s.hint && s.phase === "runup" && s.pt > RUNUP - 0.7) {
      g.fillStyle = `rgba(255,181,71,${0.25 + 0.15 * Math.sin(api.time * 20)})`;
      g.beginPath(); g.arc(gx(s.hint.u), gy(s.hint.v), 26, 0, Math.PI * 2); g.fill();
    }
    if (mine && (s.phase === "aim" || s.phase === "power")) {
      const x = gx(s.aim.u), y = gy(s.aim.v);
      g.strokeStyle = s.phase === "aim" ? PALETTE.amber : PALETTE.green; g.lineWidth = 3;
      g.shadowColor = g.strokeStyle; g.shadowBlur = 12;
      g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.moveTo(x - 24, y); g.lineTo(x - 8, y); g.moveTo(x + 8, y); g.lineTo(x + 24, y);
      g.moveTo(x, y - 24); g.lineTo(x, y - 8); g.moveTo(x, y + 8); g.lineTo(x, y + 24); g.stroke();
      g.shadowBlur = 0;
    }

    // kicker
    const runP = s.phase === "runup" ? clamp(s.pt / RUNUP, 0, 1) : s.phase === "aim" || s.phase === "power" ? 0 : 1;
    const kx = SPOT.x - 70 + runP * 50, ky = H - 10 - runP * 30;
    g.fillStyle = mine ? PALETTE.violet : PALETTE.red;
    g.shadowColor = g.fillStyle; g.shadowBlur = 10;
    g.beginPath(); g.roundRect(kx - 15, ky - 70, 30, 44, 9); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = "#1a1f35"; g.fillRect(kx - 13, ky - 28, 10, 28); g.fillRect(kx + 3, ky - 28, 10, 28);
    g.fillStyle = "#3a2a20"; g.beginPath(); g.arc(kx, ky - 82, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = PALETTE.text; g.font = "800 16px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(mine ? "10" : "7", kx, ky - 50);

    // ball
    const b = s.ball;
    const depth = clamp((14 - b.r) / 7, 0, 1);
    const groundY = SPOT.y + 10 + (GB - SPOT.y - 10) * depth;
    if (groundY >= b.y) { g.fillStyle = "rgba(0,0,0,0.3)"; g.beginPath(); g.ellipse(b.x, groundY, b.r, b.r * 0.35, 0, 0, Math.PI * 2); g.fill(); }
    const bg = g.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.35, 1, b.x, b.y, b.r);
    bg.addColorStop(0, "#FFFFFF"); bg.addColorStop(1, "#B9C0D6");
    g.fillStyle = bg; g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1a1f35"; poly5(g, b.x, b.y, b.r * 0.38, api.time * (s.phase === "flight" ? 12 : 0));

    for (const sp of s.sparks) {
      g.globalAlpha = Math.max(0, sp.life); g.fillStyle = sp.color;
      g.beginPath(); g.arc(sp.x, sp.y, 3, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // HUD: shot logs
    const log = (y: number, label: string, entries: boolean[], color: string) => {
      g.textAlign = "left"; g.font = "700 13px system-ui, sans-serif"; g.fillStyle = color;
      g.fillText(label, 16, y);
      const n = Math.max(ROUNDS, entries.length);
      for (let i = 0; i < n; i++) {
        const x = 62 + i * 20;
        g.fillStyle = i < entries.length ? (entries[i] ? PALETTE.green : PALETTE.red) : "rgba(247,248,252,0.15)";
        g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
      }
    };
    g.fillStyle = "rgba(9,11,20,0.6)"; g.beginPath(); g.roundRect(6, 6, 76 + Math.max(ROUNDS, s.myLog.length, s.cpuLog.length) * 20, 56, 10); g.fill();
    log(22, "YOU", s.myLog, PALETTE.cyan);
    log(46, "CPU", s.cpuLog, PALETTE.red);

    const round = Math.floor(s.kick / 2) + 1;
    g.textAlign = "center"; g.font = "700 15px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
    g.fillText(`${round > ROUNDS ? "SUDDEN DEATH" : `ROUND ${round} / ${ROUNDS}`} · ${s.myGoals} - ${s.cpuGoals}`, W / 2, 22);
    let prompt = "";
    if (s.phase === "aim") prompt = "Tap / Space to lock your aim";
    else if (s.phase === "power") prompt = "Tap / Space to set power";
    else if (!mine && (s.phase === "runup" || s.phase === "flight") && !s.dived) prompt = "SAVE IT! Tap where to dive (or arrows)";
    if (prompt) { g.font = "600 14px system-ui, sans-serif"; g.fillStyle = PALETTE.amber; g.fillText(prompt, W / 2, 44); }

    if (s.phase === "power") {
      const mx = W - 54, my = 300, mh = 170;
      g.fillStyle = "rgba(9,11,20,0.7)"; g.beginPath(); g.roundRect(mx - 6, my - 6, 32, mh + 12, 10); g.fill();
      const pg = g.createLinearGradient(0, my + mh, 0, my);
      pg.addColorStop(0, PALETTE.green); pg.addColorStop(0.7, PALETTE.amber); pg.addColorStop(0.86, PALETTE.red); pg.addColorStop(1, PALETTE.red);
      g.fillStyle = pg; g.fillRect(mx, my + mh * (1 - s.power), 20, mh * s.power);
      g.strokeStyle = PALETTE.text; g.lineWidth = 1; g.strokeRect(mx, my, 20, mh);
      g.beginPath(); g.moveTo(mx - 4, my + mh * 0.15); g.lineTo(mx + 24, my + mh * 0.15); g.stroke();
    }
    if (s.phase === "result" && s.outcome) {
      const goal = s.outcome === "goal";
      const text = goal ? "GOAL!" : s.outcome === "save" ? "SAVED!" : s.outcome === "post" ? "OFF THE FRAME!" : "MISSED!";
      const good = mine === goal;
      const a = Math.min(1, s.pt * 4);
      g.globalAlpha = a;
      g.font = `900 ${Math.round(56 + 8 * Math.sin(Math.min(1, s.pt * 3) * Math.PI))}px system-ui, sans-serif`;
      g.fillStyle = good ? PALETTE.green : PALETTE.red; g.shadowColor = g.fillStyle; g.shadowBlur = 24;
      g.fillText(text, W / 2, GB + 90);
      g.shadowBlur = 0; g.globalAlpha = 1;
    }
  },
});

function poly5(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = rot + (i / 5) * Math.PI * 2 - Math.PI / 2;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
}
