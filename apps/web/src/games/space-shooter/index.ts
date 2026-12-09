import { canvasGame, clamp, difficultyFactor, PALETTE, pick, rand } from "../engine/canvas-game";

/** Nova Strike – vertical shooter with wave patterns, enemy fire, shields and spread shot. */
const W = 480;
const H = 640;

type Kind = "drone" | "diver" | "turret";
interface Enemy { kind: Kind; x: number; y: number; vx: number; vy: number; hp: number; t: number; phase: number; fire: number; baseX: number }
interface Bullet { x: number; y: number; vx: number; vy: number }
interface Pickup { x: number; y: number; kind: "shield" | "spread" }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Star { x: number; y: number; z: number }
interface S {
  x: number; y: number;
  dragFrom: { px: number; py: number; sx: number; sy: number } | null;
  fireT: number; spreadT: number; shield: boolean; inv: number;
  lives: number; score: number; wave: number; waveT: number; diff: number;
  enemies: Enemy[]; shots: Bullet[]; foes: Bullet[]; pickups: Pickup[]; parts: Particle[]; stars: Star[];
}

const POINTS: Record<Kind, number> = { drone: 10, diver: 20, turret: 40 };
const HP: Record<Kind, number> = { drone: 1, diver: 2, turret: 5 };
const COLOR: Record<Kind, string> = { drone: PALETTE.red, diver: PALETTE.amber, turret: "#FF7AD9" };

function spawnWave(s: S) {
  s.wave++;
  const n = Math.min(4 + Math.floor(s.wave / 2), 10);
  const pattern = pick(["line", "vee", "divers", "turrets"] as const);
  const mk = (kind: Kind, x: number, y: number, phase = 0): Enemy => ({
    kind, x, y, vx: 0, vy: 0, hp: HP[kind] + Math.floor(s.wave / 8), t: 0, phase, baseX: x,
    fire: rand(1, 2.5) / s.diff,
  });
  if (pattern === "line") for (let i = 0; i < n; i++) s.enemies.push(mk("drone", 50 + (i * (W - 100)) / Math.max(1, n - 1), -30 - (i % 2) * 30, i * 0.6));
  if (pattern === "vee") for (let i = 0; i < n; i++) s.enemies.push(mk(i % 3 === 0 ? "diver" : "drone", W / 2 + (i - (n - 1) / 2) * 42, -30 - Math.abs(i - (n - 1) / 2) * 30, i));
  if (pattern === "divers") for (let i = 0; i < Math.ceil(n * 0.7); i++) s.enemies.push(mk("diver", rand(40, W - 40), -30 - i * 55));
  if (pattern === "turrets") {
    const k = 1 + Math.min(3, Math.floor(s.wave / 4));
    for (let i = 0; i < k; i++) s.enemies.push(mk("turret", ((i + 1) * W) / (k + 1), -40 - i * 30, i));
    for (let i = 0; i < 3; i++) s.enemies.push(mk("drone", rand(40, W - 40), -120 - i * 40, i));
  }
}

/** Per-effect cooldowns so bursts of simultaneous hits don't stack the same sound. */
const lastSfx = new Map<string, number>();
function ready(key: string, ms: number) {
  const now = performance.now();
  if (now - (lastSfx.get(key) ?? -Infinity) < ms) return false;
  lastSfx.set(key, now);
  return true;
}

function explode(s: S, x: number, y: number, color: string, n: number) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), v = rand(40, 260);
    s.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.8), color });
  }
}

function drawShip(g: CanvasRenderingContext2D, x: number, y: number) {
  g.save();
  g.translate(x, y);
  g.fillStyle = PALETTE.cyan; g.shadowColor = PALETTE.cyan; g.shadowBlur = 18;
  g.beginPath(); g.ellipse(0, 22, 5, 9 + Math.random() * 5, 0, 0, Math.PI * 2); g.fill();
  const body = g.createLinearGradient(0, -22, 0, 18);
  body.addColorStop(0, PALETTE.text); body.addColorStop(1, PALETTE.violet);
  g.fillStyle = body; g.shadowColor = PALETTE.violet; g.shadowBlur = 14;
  g.beginPath(); g.moveTo(0, -22); g.lineTo(8, -4); g.lineTo(20, 12); g.lineTo(8, 10); g.lineTo(5, 18); g.lineTo(-5, 18); g.lineTo(-8, 10); g.lineTo(-20, 12); g.lineTo(-8, -4); g.closePath(); g.fill();
  g.shadowBlur = 0; g.fillStyle = PALETTE.cyan;
  g.beginPath(); g.ellipse(0, -4, 3.5, 7, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawEnemy(g: CanvasRenderingContext2D, e: Enemy) {
  const c = COLOR[e.kind];
  g.save();
  g.translate(e.x, e.y);
  g.fillStyle = c; g.shadowColor = c; g.shadowBlur = 14;
  g.beginPath();
  if (e.kind === "drone") { g.moveTo(0, 14); g.lineTo(16, -6); g.lineTo(6, -12); g.lineTo(-6, -12); g.lineTo(-16, -6); }
  else if (e.kind === "diver") { g.moveTo(0, 18); g.lineTo(10, -2); g.lineTo(18, -14); g.lineTo(0, -6); g.lineTo(-18, -14); g.lineTo(-10, -2); }
  else { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + e.t; const r = i % 2 ? 16 : 24; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } }
  g.closePath(); g.fill();
  g.shadowBlur = 0; g.fillStyle = PALETTE.bg;
  g.beginPath(); g.arc(0, e.kind === "turret" ? 0 : -2, e.kind === "turret" ? 8 : 4, 0, Math.PI * 2); g.fill();
  g.fillStyle = PALETTE.text;
  g.beginPath(); g.arc(0, e.kind === "turret" ? 0 : -2, 2.5, 0, Math.PI * 2); g.fill();
  g.restore();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const stars: Star[] = [];
    for (let i = 0; i < 90; i++) stars.push({ x: rand(0, W), y: rand(0, H), z: rand(0.2, 1) });
    return {
      x: W / 2, y: H - 80, dragFrom: null, fireT: 0, spreadT: 0, shield: false, inv: 1.5,
      lives: 3, score: 0, wave: 0, waveT: 1, diff: difficultyFactor(api.ctx.difficulty),
      enemies: [], shots: [], foes: [], pickups: [], parts: [], stars,
    };
  },
  onPointerDown(s, p) { s.dragFrom = { px: p.x, py: p.y, sx: s.x, sy: s.y }; },
  onPointerMove(s, p) {
    if (!s.dragFrom) return;
    s.x = clamp(s.dragFrom.sx + (p.x - s.dragFrom.px) * 1.2, 20, W - 20);
    s.y = clamp(s.dragFrom.sy + (p.y - s.dragFrom.py) * 1.2, 60, H - 30);
  },
  onPointerUp(s) { s.dragFrom = null; },
  update(s, dt, api) {
    const snd = api.ctx.sound;
    const lvl = 1 + s.wave * 0.06;
    for (const st of s.stars) { st.y += (40 + 160 * st.z) * dt; if (st.y > H) { st.y = 0; st.x = rand(0, W); } }

    // movement
    const mx = (api.held("ArrowRight", "d", "D") ? 1 : 0) - (api.held("ArrowLeft", "a", "A") ? 1 : 0);
    const my = (api.held("ArrowDown", "s", "S") ? 1 : 0) - (api.held("ArrowUp", "w", "W") ? 1 : 0);
    s.x = clamp(s.x + mx * 330 * dt, 20, W - 20);
    s.y = clamp(s.y + my * 330 * dt, 60, H - 30);
    s.inv = Math.max(0, s.inv - dt);
    if (s.spreadT > 0 && s.spreadT - dt <= 0) snd.tone(700, 200, { type: "triangle", volume: 0.25, slideTo: 300 });
    s.spreadT = Math.max(0, s.spreadT - dt);

    // auto fire (holding space fires faster)
    s.fireT -= dt;
    if (s.fireT <= 0) {
      s.fireT = api.held(" ") ? 0.11 : 0.17;
      s.shots.push({ x: s.x, y: s.y - 22, vx: 0, vy: -620 });
      if (s.spreadT > 0) { s.shots.push({ x: s.x - 10, y: s.y - 14, vx: -130, vy: -600 }, { x: s.x + 10, y: s.y - 14, vx: 130, vy: -600 }); }
      // Fires several times a second, so keep it short and quiet.
      if (s.spreadT > 0) snd.tone(1250, 40, { type: "sawtooth", volume: 0.09, slideTo: 700 });
      else snd.tone(1100, 35, { type: "square", volume: 0.08, slideTo: 650 });
    }

    // waves
    s.waveT -= dt;
    if (s.waveT <= 0 || s.enemies.length === 0) {
      spawnWave(s);
      s.waveT = Math.max(2.4, 6 - s.wave * 0.15) / s.diff;
      if (s.wave % 5 === 0) snd.play("levelup");
      else snd.tone(220, 180, { type: "sawtooth", volume: 0.14, slideTo: 440 });
    }

    // enemies
    for (const e of s.enemies) {
      e.t += dt;
      const sp = 70 * s.diff * lvl;
      if (e.kind === "drone") { e.y += sp * dt; e.x = e.baseX + Math.sin(e.t * 2 + e.phase) * 40; }
      else if (e.kind === "diver") {
        e.y += sp * 1.7 * dt;
        if (e.y > 40 && e.y < s.y - 40) e.x += clamp(s.x - e.x, -1, 1) * 120 * s.diff * dt;
      } else {
        if (e.t > 14) e.y += 70 * dt; // retreat off-screen so turrets never pile up
        else if (e.y < 90 + e.phase * 50) e.y += 80 * dt;
        else e.x = e.baseX + Math.sin(e.t * 0.9 + e.phase) * (W / 2 - 60) * 0.6;
      }
      e.fire -= dt;
      if (e.fire <= 0 && e.y > 0 && e.y < H * 0.7) {
        e.fire = (e.kind === "turret" ? rand(0.9, 1.6) : rand(1.8, 3.5)) / (s.diff * lvl);
        const a = Math.atan2(s.y - e.y, s.x - e.x);
        const v = 190 * s.diff;
        if (e.kind === "turret") {
          for (const o of [-0.25, 0, 0.25]) s.foes.push({ x: e.x, y: e.y, vx: Math.cos(a + o) * v, vy: Math.sin(a + o) * v });
          if (ready("turret", 120)) snd.tone(260, 90, { type: "sawtooth", volume: 0.12, slideTo: 140 });
        }
        else s.foes.push({ x: e.x, y: e.y + 10, vx: Math.cos(a) * v, vy: Math.sin(a) * v });
      }
    }

    // player shots vs enemies
    for (const b of s.shots) { b.x += b.vx * dt; b.y += b.vy * dt; }
    for (const b of s.shots) {
      for (const e of s.enemies) {
        const r = e.kind === "turret" ? 24 : 16;
        if (e.hp > 0 && Math.abs(b.x - e.x) < r && Math.abs(b.y - e.y) < r) {
          b.y = -100; e.hp--;
          if (e.hp <= 0) {
            s.score += POINTS[e.kind];
            api.setScore(s.score);
            explode(s, e.x, e.y, COLOR[e.kind], e.kind === "turret" ? 30 : 16);
            if (e.kind === "turret") snd.play("explode");
            else if (ready("kill", 60)) snd.play("hit");
            if (Math.random() < (e.kind === "turret" ? 0.6 : 0.06)) {
              s.pickups.push({ x: e.x, y: e.y, kind: Math.random() < 0.5 ? "shield" : "spread" });
              if (ready("drop", 150)) snd.play("pop");
            }
          } else if (ready("dmg", 60)) snd.tone(340, 35, { type: "triangle", volume: 0.2, slideTo: 260 });
          break;
        }
      }
    }
    s.shots = s.shots.filter((b) => b.y > -20 && b.x > -20 && b.x < W + 20);
    s.enemies = s.enemies.filter((e) => e.hp > 0 && e.y < H + 40);

    // hazards vs player
    const hitPlayer = () => {
      if (s.inv > 0) return;
      if (s.shield) { s.shield = false; s.inv = 1; snd.tone(1400, 260, { type: "sine", volume: 0.45, slideTo: 300 }); return; }
      s.lives--;
      s.inv = 2;
      explode(s, s.x, s.y, PALETTE.cyan, 30);
      snd.play("explode");
      if (s.lives <= 0) { snd.play("lose"); api.end({ score: s.score }); }
      else snd.play("thud");
    };
    for (const b of s.foes) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (Math.abs(b.x - s.x) < 9 && Math.abs(b.y - s.y) < 14) { b.y = H + 100; hitPlayer(); }
    }
    s.foes = s.foes.filter((b) => b.y < H + 10 && b.y > -10 && b.x > -10 && b.x < W + 10);
    for (const e of s.enemies) {
      if (Math.abs(e.x - s.x) < 22 && Math.abs(e.y - s.y) < 22) { e.hp = 0; explode(s, e.x, e.y, COLOR[e.kind], 16); hitPlayer(); }
    }
    for (const p of s.pickups) {
      p.y += 110 * dt;
      if (Math.abs(p.x - s.x) < 24 && Math.abs(p.y - s.y) < 24) {
        p.y = H + 100;
        snd.play("powerup");
        if (p.kind === "shield") s.shield = true; else s.spreadT = 10;
      }
    }
    s.pickups = s.pickups.filter((p) => p.y < H + 20);
    for (const p of s.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97; p.life -= dt; }
    s.parts = s.parts.filter((p) => p.life > 0);
    if (s.parts.length > 400) s.parts.splice(0, s.parts.length - 400);
  },
  render(s, g) {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#120d30"); bg.addColorStop(1, PALETTE.bg);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const neb = g.createRadialGradient(W * 0.75, H * 0.3, 10, W * 0.75, H * 0.3, 260);
    neb.addColorStop(0, "rgba(128,92,255,0.18)"); neb.addColorStop(1, "rgba(128,92,255,0)");
    g.fillStyle = neb; g.fillRect(0, 0, W, H);
    for (const st of s.stars) { g.fillStyle = `rgba(247,248,252,${0.25 + st.z * 0.6})`; g.fillRect(st.x, st.y, st.z * 2.2, st.z * 2.2 + 1); }

    for (const p of s.pickups) {
      const c = p.kind === "shield" ? PALETTE.cyan : PALETTE.green;
      g.strokeStyle = c; g.fillStyle = c; g.shadowColor = c; g.shadowBlur = 14; g.lineWidth = 2;
      g.beginPath(); g.arc(p.x, p.y, 12, 0, Math.PI * 2); g.stroke();
      g.font = "800 13px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(p.kind === "shield" ? "S" : "W", p.x, p.y + 1);
    }
    for (const e of s.enemies) drawEnemy(g, e);
    g.shadowColor = PALETTE.cyan; g.shadowBlur = 10; g.fillStyle = PALETTE.cyan;
    for (const b of s.shots) { g.beginPath(); g.roundRect(b.x - 2, b.y - 8, 4, 14, 2); g.fill(); }
    g.shadowColor = PALETTE.red; g.fillStyle = "#FF8FA3";
    for (const b of s.foes) { g.beginPath(); g.arc(b.x, b.y, 4.5, 0, Math.PI * 2); g.fill(); }
    g.shadowBlur = 0;
    if (s.inv <= 0 || Math.floor(s.inv * 12) % 2 === 0) drawShip(g, s.x, s.y);
    if (s.shield) {
      g.strokeStyle = `rgba(0,212,255,${0.5 + Math.sin(performance.now() / 120) * 0.25})`; g.lineWidth = 2.5;
      g.shadowColor = PALETTE.cyan; g.shadowBlur = 16;
      g.beginPath(); g.arc(s.x, s.y, 30, 0, Math.PI * 2); g.stroke(); g.shadowBlur = 0;
    }
    for (const p of s.parts) { g.globalAlpha = clamp(p.life * 1.6, 0, 1); g.fillStyle = p.color; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
    g.globalAlpha = 1;

    // HUD
    for (let i = 0; i < s.lives; i++) {
      g.save(); g.translate(20 + i * 24, 22); g.scale(0.5, 0.5);
      g.fillStyle = PALETTE.violet; g.beginPath(); g.moveTo(0, -20); g.lineTo(18, 14); g.lineTo(-18, 14); g.closePath(); g.fill();
      g.restore();
    }
    g.fillStyle = PALETTE.muted; g.font = "600 14px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
    g.fillText(`WAVE ${s.wave}`, W - 14, 22);
    if (s.spreadT > 0) { g.fillStyle = PALETTE.green; g.textAlign = "center"; g.fillText(`SPREAD ${Math.ceil(s.spreadT)}s`, W / 2, 22); }
  },
});
