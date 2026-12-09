import { canvasGame, clamp, PALETTE, pick, rand, randInt, rectsOverlap } from "../engine/canvas-game";

/** Highway Rush – weave through multi-lane traffic; speed climbs, near misses pay. */
const W = 400;
const H = 640;
const ROAD_L = 40;
const LANES = 4;
const LANE_W = (W - ROAD_L * 2) / LANES;
const CAR_W = 38;
const CAR_H = 68;
const PY = 500;
const MAX_SPEED = 900;
/** Traffic speed per lane as a fraction of player speed: same-lane cars never overlap. */
const LANE_SPEED = [0.38, 0.5, 0.6, 0.7];
const TRAFFIC_COLORS = [PALETTE.red, PALETTE.amber, PALETTE.green, "#FF7AD9", "#5B8CFF", "#E8ECF5"];

interface Car { x: number; y: number; lane: number; color: string; passed: boolean }
interface Popup { x: number; y: number; text: string; life: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number }
interface S {
  x: number; target: number | null; speed: number; accel: number;
  cars: Car[]; popups: Popup[]; sparks: Spark[];
  spawnT: number; spawnEvery: number; dist: number; bonus: number; score: number;
  roadY: number; tilt: number; streak: number; streakT: number; crashed: number;
}

const laneX = (lane: number) => ROAD_L + lane * LANE_W + LANE_W / 2;
const laneOf = (x: number) => clamp(Math.floor((x - ROAD_L) / LANE_W), 0, LANES - 1);

/** Per-effect cooldowns so quick weaving / dense traffic never stacks the same sound. */
const lastSfx = new Map<string, number>();
function ready(key: string, ms: number) {
  const now = performance.now();
  if (now - (lastSfx.get(key) ?? -Infinity) < ms) return false;
  lastSfx.set(key, now);
  return true;
}

function drawCar(g: CanvasRenderingContext2D, x: number, y: number, color: string, player: boolean, tilt = 0) {
  g.save();
  g.translate(x, y + CAR_H / 2);
  g.rotate(tilt);
  g.translate(0, -CAR_H / 2);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.roundRect(-CAR_W / 2 + 3, 5, CAR_W, CAR_H, 10); g.fill();
  const body = g.createLinearGradient(-CAR_W / 2, 0, CAR_W / 2, 0);
  body.addColorStop(0, color); body.addColorStop(0.5, player ? "#F7F8FC" : color); body.addColorStop(1, color);
  g.shadowColor = color; g.shadowBlur = player ? 18 : 8;
  g.fillStyle = body;
  g.beginPath(); g.roundRect(-CAR_W / 2, 0, CAR_W, CAR_H, 10); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "rgba(9,11,20,0.85)";
  g.beginPath(); g.roundRect(-CAR_W / 2 + 5, player ? 14 : 40, CAR_W - 10, 14, 4); g.fill();
  g.beginPath(); g.roundRect(-CAR_W / 2 + 6, player ? 46 : 14, CAR_W - 12, 10, 3); g.fill();
  g.fillStyle = "rgba(255,255,255,0.18)";
  g.fillRect(-2, 4, 4, CAR_H - 8);
  if (player) {
    g.fillStyle = PALETTE.red; g.shadowColor = PALETTE.red; g.shadowBlur = 10;
    g.fillRect(-CAR_W / 2 + 4, CAR_H - 4, 9, 3); g.fillRect(CAR_W / 2 - 13, CAR_H - 4, 9, 3);
  } else {
    g.fillStyle = "#FFF4C2"; g.shadowColor = "#FFF4C2"; g.shadowBlur = 10;
    g.fillRect(-CAR_W / 2 + 4, CAR_H - 3, 8, 3); g.fillRect(CAR_W / 2 - 12, CAR_H - 3, 8, 3);
    g.fillStyle = PALETTE.red; g.shadowColor = PALETTE.red;
    g.fillRect(-CAR_W / 2 + 4, 1, 8, 3); g.fillRect(CAR_W / 2 - 12, 1, 8, 3);
  }
  g.restore();
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init(api) {
    const d = api.ctx.difficulty;
    return {
      x: laneX(1), target: null,
      speed: d === "EASY" ? 320 : d === "HARD" ? 420 : 360,
      accel: d === "EASY" ? 6 : d === "HARD" ? 12 : 9,
      cars: [], popups: [], sparks: [],
      spawnT: 0.6, spawnEvery: d === "EASY" ? 0.95 : d === "HARD" ? 0.6 : 0.75,
      dist: 0, bonus: 0, score: 0, roadY: 0, tilt: 0, streak: 0, streakT: 0, crashed: 0,
    };
  },
  onKeyDown(s, key) { if (key === "ArrowLeft" || key === "ArrowRight") s.target = null; },
  onPointerDown(s, p) { s.target = p.x; },
  onPointerMove(s, p, api) { if (api.pointer.down) s.target = p.x; },
  onPointerUp(s) { s.target = null; },
  update(s, dt, api) {
    const snd = api.ctx.sound;
    const prevSpeed = s.speed;
    s.speed = Math.min(MAX_SPEED, s.speed + s.accel * dt);
    // Speed-up milestone every 100 units (and when top speed is reached).
    if (Math.floor(s.speed / 100) > Math.floor(prevSpeed / 100) || (s.speed === MAX_SPEED && prevSpeed < MAX_SPEED)) snd.play("levelup");
    const dir = (api.held("ArrowRight", "d", "D") ? 1 : 0) - (api.held("ArrowLeft", "a", "A") ? 1 : 0);
    const prevX = s.x;
    const steer = 260 + s.speed * 0.25;
    if (dir) s.x += dir * steer * dt;
    else if (s.target !== null) s.x += clamp(s.target - s.x, -steer * dt, steer * dt);
    s.x = clamp(s.x, ROAD_L + CAR_W / 2 + 4, W - ROAD_L - CAR_W / 2 - 4);
    if (laneOf(s.x) !== laneOf(prevX) && ready("lane", 220)) snd.play("swipe");
    s.tilt += (clamp((s.x - prevX) / Math.max(dt, 0.001) / 1500, -0.18, 0.18) - s.tilt) * Math.min(1, dt * 12);
    s.roadY = (s.roadY + s.speed * dt) % 80;
    s.streakT = Math.max(0, s.streakT - dt);
    if (s.streakT === 0) s.streak = 0;

    // spawn traffic, never filling 3+ lanes in the same band so a gap always exists
    s.spawnT -= dt;
    if (s.spawnT <= 0) {
      s.spawnT = s.spawnEvery * rand(0.7, 1.3) * (360 / s.speed) ** 0.5;
      const lane = randInt(0, LANES - 1);
      const laneBusy = s.cars.some((c) => c.lane === lane && c.y < CAR_H * 1.8);
      const band = s.cars.filter((c) => c.lane !== lane && c.y < 40 && c.y > -CAR_H * 3.5).length;
      if (!laneBusy && band < 2) s.cars.push({ x: laneX(lane), y: -CAR_H - 10, lane, color: pick(TRAFFIC_COLORS), passed: false });
    }

    const me = { x: s.x - CAR_W / 2 + 4, y: PY + 4, w: CAR_W - 8, h: CAR_H - 8 };
    for (const c of s.cars) {
      c.y += s.speed * (1 - LANE_SPEED[c.lane]) * dt;
      const box = { x: c.x - CAR_W / 2 + 4, y: c.y + 4, w: CAR_W - 8, h: CAR_H - 8 };
      if (rectsOverlap(me, box)) {
        for (let i = 0; i < 40; i++) { const a = rand(0, Math.PI * 2), v = rand(60, 320); s.sparks.push({ x: s.x, y: PY + 20, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.9) }); }
        snd.play("explode");
        snd.play("lose");
        s.crashed = 1;
        api.end({ score: s.score });
        return;
      }
      if (!c.passed && c.y > PY + CAR_H) {
        c.passed = true;
        const gap = Math.abs(c.x - s.x) - CAR_W;
        if (gap < 16) {
          s.streak = Math.min(s.streak + 1, 5);
          s.streakT = 2.5;
          const pts = 25 * s.streak;
          s.bonus += pts;
          s.popups.push({ x: c.x, y: PY - 10, text: s.streak > 1 ? `NEAR MISS x${s.streak} +${pts}` : `NEAR MISS +${pts}`, life: 1 });
          // Pitch climbs with the near-miss streak; a full x5 streak gets a fanfare.
          snd.tone(660 * 2 ** ((s.streak - 1) * 3 / 12), 120, { type: "square", volume: 0.3, slideTo: 990 * 2 ** ((s.streak - 1) * 3 / 12) });
          if (s.streak === 5) snd.play("combo");
        } else if (ready("pass", 180)) {
          // Ordinary overtake: soft doppler drop.
          snd.tone(200, 160, { type: "sawtooth", volume: 0.08, slideTo: 120 });
        }
      }
    }
    s.cars = s.cars.filter((c) => c.y < H + 20);
    for (const p of s.popups) { p.y -= 50 * dt; p.life -= dt; }
    s.popups = s.popups.filter((p) => p.life > 0);
    for (const p of s.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    s.sparks = s.sparks.filter((p) => p.life > 0);

    s.dist += s.speed * dt;
    const score = Math.floor(s.dist / 20) + s.bonus;
    if (score !== s.score) { s.score = score; api.setScore(score); }
  },
  render(s, g) {
    // verge
    const verge = g.createLinearGradient(0, 0, W, 0);
    verge.addColorStop(0, "#0e1a1f"); verge.addColorStop(0.5, "#0b0f1d"); verge.addColorStop(1, "#0e1a1f");
    g.fillStyle = verge; g.fillRect(0, 0, W, H);
    // road
    const road = g.createLinearGradient(ROAD_L, 0, W - ROAD_L, 0);
    road.addColorStop(0, "#1a1f33"); road.addColorStop(0.5, "#22283f"); road.addColorStop(1, "#1a1f33");
    g.fillStyle = road; g.fillRect(ROAD_L, 0, W - ROAD_L * 2, H);
    // neon barriers
    g.shadowBlur = 12;
    for (const [x, c] of [[ROAD_L, PALETTE.violet], [W - ROAD_L, PALETTE.cyan]] as const) {
      g.shadowColor = c; g.fillStyle = c; g.fillRect(x - 2, 0, 4, H);
    }
    g.shadowBlur = 0;
    // side lamps
    for (let y = -80 + (s.roadY * 2) % 160; y < H; y += 160) {
      g.fillStyle = "rgba(255,181,71,0.15)";
      g.beginPath(); g.arc(18, y, 14, 0, Math.PI * 2); g.arc(W - 18, y + 80, 14, 0, Math.PI * 2); g.fill();
      g.fillStyle = PALETTE.amber;
      g.beginPath(); g.arc(18, y, 3, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(W - 18, y + 80, 3, 0, Math.PI * 2); g.fill();
    }
    // lane dashes
    g.fillStyle = "rgba(247,248,252,0.45)";
    for (let l = 1; l < LANES; l++) {
      const x = ROAD_L + l * LANE_W;
      for (let y = -80 + s.roadY; y < H; y += 80) g.fillRect(x - 2, y, 4, 40);
    }
    // speed streaks
    const k = (s.speed - 300) / (MAX_SPEED - 300);
    if (k > 0.2) {
      g.strokeStyle = `rgba(0,212,255,${0.12 * k})`; g.lineWidth = 2;
      for (let i = 0; i < 8; i++) { const x = ROAD_L + ((i * 53 + s.roadY * 3) % (W - ROAD_L * 2)); const y = (i * 137 + s.roadY * 8) % H; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 60 * k); g.stroke(); }
    }
    for (const c of s.cars) drawCar(g, c.x, c.y, c.color, false);
    if (!s.crashed) {
      // headlight beams
      const beam = g.createLinearGradient(0, PY - 140, 0, PY);
      beam.addColorStop(0, "rgba(0,212,255,0)"); beam.addColorStop(1, "rgba(0,212,255,0.18)");
      g.fillStyle = beam;
      g.beginPath(); g.moveTo(s.x - 14, PY); g.lineTo(s.x - 40, PY - 140); g.lineTo(s.x + 40, PY - 140); g.lineTo(s.x + 14, PY); g.fill();
    }
    drawCar(g, s.x, PY, s.crashed ? PALETTE.red : PALETTE.cyan, true, s.tilt);
    for (const p of s.sparks) { g.globalAlpha = clamp(p.life * 1.5, 0, 1); g.fillStyle = p.life > 0.5 ? PALETTE.amber : PALETTE.red; g.fillRect(p.x - 2, p.y - 2, 4, 4); }
    g.globalAlpha = 1;
    g.font = "800 15px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (const p of s.popups) {
      g.globalAlpha = clamp(p.life * 1.5, 0, 1); g.fillStyle = PALETTE.amber; g.shadowColor = PALETTE.amber; g.shadowBlur = 10;
      g.fillText(p.text, clamp(p.x, 90, W - 90), p.y);
    }
    g.globalAlpha = 1; g.shadowBlur = 0;
    // HUD: speedometer
    g.fillStyle = "rgba(9,11,20,0.7)";
    g.beginPath(); g.roundRect(W - 112, 10, 100, 30, 8); g.fill();
    g.fillStyle = PALETTE.text; g.font = "700 14px system-ui, sans-serif"; g.textAlign = "right";
    g.fillText(`${Math.round(s.speed / 4)} km/h`, W - 20, 25);
    if (s.streak > 1) { g.textAlign = "left"; g.fillStyle = PALETTE.amber; g.fillText(`STREAK x${s.streak}`, 14, 25); }
  },
});
