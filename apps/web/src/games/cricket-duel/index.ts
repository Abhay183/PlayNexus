import { canvasGame, PALETTE, type CanvasApi } from "../engine/canvas-game";

/**
 * Cricket Duel vs CPU – the online mind game against the computer.
 * Each ball the batter picks a shot (1, 2, 3, 4 or 6) and the bowler picks the shot they expect.
 * A correct read is a wicket; otherwise the runs count. 12 balls or 3 wickets per innings; the chase
 * ends as soon as the target is passed. A coin toss decides who bats first.
 * Score: your runs + 15 per wicket you take + 150 for winning (50 for a tie).
 */
const W = 800, H = 500;
const SHOTS = [1, 2, 3, 4, 6] as const;
const BALLS = 12, WICKETS = 3;

interface Ball { shot: number; read: number; wicket: boolean; runs: number }
type Phase = "toss" | "pick" | "reveal" | "break";
interface S {
  phase: Phase;
  t: number;
  innings: 0 | 1;
  youBatFirst: boolean;
  runs: [number, number]; // [you, cpu]
  wickets: [number, number];
  balls: [number, number];
  log: [Ball[], Ball[]]; // by innings
  last: (Ball & { youBatting: boolean }) | null;
  hover: number | null;
  myShots: number[]; myReads: number[];
  score: number;
  wicketsTaken: number;
  done: boolean;
}

const youBatting = (s: S) => (s.innings === 0) === s.youBatFirst;
const bat = (s: S) => (youBatting(s) ? 0 : 1);
const readChance = (d: string) => (d === "EASY" ? 0 : d === "HARD" ? 0.45 : 0.25);
const BTN_W = 96, BTN_GAP = 16, BTN_Y = 392, BTN_H = 64;
const btnX = (i: number) => W / 2 - (SHOTS.length * BTN_W + (SHOTS.length - 1) * BTN_GAP) / 2 + i * (BTN_W + BTN_GAP);

function habit(hist: number[]) {
  const recent = hist.slice(-6), counts = new Map<number, number>();
  for (const h of recent) counts.set(h, (counts.get(h) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const top = [...counts].filter(([, n]) => n === max).map(([v]) => v);
  return top[Math.floor(Math.random() * top.length)];
}
function weighted(weights: number[]) {
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return SHOTS[i]; }
  return SHOTS[SHOTS.length - 1];
}

/** CPU batting: balanced, and swings harder when the chase needs it. */
function cpuShot(s: S) {
  if (s.innings === 1 && !youBatting(s)) {
    const need = s.runs[0] + 1 - s.runs[1], left = BALLS - s.balls[1];
    if (need / Math.max(1, left) > 3) return weighted([0.08, 0.1, 0.12, 0.34, 0.36]);
    if (need <= 2) return weighted([0.4, 0.35, 0.1, 0.1, 0.05]);
  }
  return weighted([0.22, 0.22, 0.14, 0.24, 0.18]);
}
/** CPU bowling: guesses, and on Medium/Hard often reads your favourite shot. */
function cpuRead(s: S, d: string) {
  if (s.myShots.length >= 2 && Math.random() < readChance(d)) return habit(s.myShots);
  return SHOTS[Math.floor(Math.random() * SHOTS.length)];
}

export default canvasGame<S>({
  width: W,
  height: H,
  background: PALETTE.bg,
  init() {
    return {
      phase: "toss", t: 0, innings: 0, youBatFirst: Math.random() < 0.5, runs: [0, 0], wickets: [0, 0], balls: [0, 0],
      log: [[], []], last: null, hover: null, myShots: [], myReads: [], score: 0, wicketsTaken: 0, done: false,
    };
  },
  onKeyDown(s, key, api) {
    if (s.phase !== "pick") return;
    const i = SHOTS.indexOf(Number(key) as (typeof SHOTS)[number]);
    if (i >= 0) play(s, SHOTS[i], api);
  },
  onPointerMove(s, p) { s.hover = s.phase === "pick" ? btnAt(p.x, p.y) : null; },
  onPointerDown(s, p, api) {
    const i = s.phase === "pick" ? btnAt(p.x, p.y) : null;
    if (i !== null) play(s, SHOTS[i], api);
  },
  update(s, dt, api) {
    s.t += dt;
    if (s.phase === "toss" && s.t > 2.2) { s.phase = "pick"; s.t = 0; }
    else if (s.phase === "reveal" && s.t > 1.5) afterBall(s, api);
    else if (s.phase === "break" && s.t > 2.4) { s.phase = "pick"; s.t = 0; s.last = null; }
  },
  render(s, g) {
    // Field backdrop
    const grd = g.createRadialGradient(W / 2, 250, 40, W / 2, 250, 520);
    grd.addColorStop(0, "#15603f"); grd.addColorStop(1, "#08261b");
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 2;
    g.beginPath(); g.ellipse(W / 2, 250, 360, 210, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "rgba(214,190,140,0.18)"; g.fillRect(W / 2 - 34, 150, 68, 200); // pitch strip

    // Scoreboard
    g.fillStyle = "rgba(9,11,20,0.85)"; g.beginPath(); g.roundRect(40, 16, W - 80, 92, 16); g.fill();
    g.textAlign = "left"; g.font = "700 12px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
    if (s.phase !== "toss") {
      // Innings label sits over whichever side is batting.
      const label = s.innings === 0 ? "1ST INNINGS" : "2ND INNINGS";
      if (bat(s) === 0) g.fillText(label, 64, 40);
      else { g.textAlign = "right"; g.fillText(label, W - 64, 40); g.textAlign = "left"; }
    }
    team(g, "YOU", s.runs[0], s.wickets[0], s.balls[0], 64, 76, bat(s) === 0 && s.phase !== "toss");
    g.textAlign = "right";
    team(g, "CPU", s.runs[1], s.wickets[1], s.balls[1], W - 64, 76, bat(s) === 1 && s.phase !== "toss", true);
    g.textAlign = "center"; g.font = "600 14px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
    if (s.innings === 1) {
      const chaser = bat(s), target = s.runs[1 - chaser] + 1;
      const need = target - s.runs[chaser], left = BALLS - s.balls[chaser];
      g.fillText(`Target ${target} · ${chaser === 0 ? "you need" : "CPU needs"} ${Math.max(0, need)} from ${left}`, W / 2, 46);
    } else g.fillText(`${BALLS} balls · ${WICKETS} wickets an innings`, W / 2, 46);
    // Over log
    const cur = s.log[s.innings];
    for (let i = 0; i < BALLS; i++) {
      const x = W / 2 - (BALLS - 1) * 11 + i * 22, b = cur[i];
      g.beginPath(); g.arc(x, 82, 9, 0, Math.PI * 2);
      if (!b) { g.strokeStyle = "rgba(150,158,179,0.4)"; g.lineWidth = 1.5; g.stroke(); continue; }
      g.fillStyle = b.wicket ? PALETTE.red : b.runs >= 4 ? PALETTE.amber : "#2a3350"; g.fill();
      g.fillStyle = b.wicket || b.runs >= 4 ? "#0b0d14" : PALETTE.text; g.font = "700 10px system-ui, sans-serif";
      g.fillText(b.wicket ? "W" : String(b.runs), x, 86);
    }

    // Centre stage
    g.textAlign = "center";
    if (s.phase === "toss") {
      g.font = "800 40px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
      g.fillText("Coin toss", W / 2, 220);
      g.font = "600 20px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
      if (s.t > 0.8) g.fillText(s.youBatFirst ? "You bat first" : "CPU bats first – you're bowling", W / 2, 262);
      coin(g, W / 2, 310, s.t);
    } else if (s.phase === "break") {
      g.font = "800 36px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
      g.fillText("Innings break", W / 2, 220);
      g.font = "600 20px system-ui, sans-serif"; g.fillStyle = PALETTE.amber;
      const first = s.youBatFirst ? 0 : 1;
      g.fillText(`${s.youBatFirst ? "CPU" : "You"} need ${s.runs[first] + 1} from ${BALLS} balls`, W / 2, 262);
    } else {
      const yb = s.phase === "reveal" && s.last ? s.last.youBatting : youBatting(s);
      const flip = s.phase === "reveal" ? Math.min(1, s.t * 3) : 0;
      card(g, W / 2 - 150, 196, yb ? "YOUR SHOT" : "YOUR READ", s.last && s.phase === "reveal" ? (yb ? s.last.shot : s.last.read) : null, PALETTE.cyan, 1);
      card(g, W / 2 + 150, 196, yb ? "CPU READ" : "CPU SHOT", s.last && s.phase === "reveal" ? (yb ? s.last.read : s.last.shot) : null, PALETTE.red, flip);
      if (s.phase === "reveal" && s.last && s.t > 0.35) {
        const b = s.last;
        const good = b.wicket !== b.youBatting;
        g.font = "900 44px system-ui, sans-serif";
        g.fillStyle = b.wicket ? (good ? PALETTE.green : PALETTE.red) : b.runs >= 4 ? PALETTE.amber : PALETTE.text;
        g.fillText(b.wicket ? "OUT!" : b.runs === 6 ? "SIX!" : b.runs === 4 ? "FOUR!" : `${b.runs} run${b.runs > 1 ? "s" : ""}`, W / 2, 262);
        g.font = "500 14px system-ui, sans-serif"; g.fillStyle = "rgba(247,248,252,0.7)";
        g.fillText(b.wicket ? (b.youBatting ? "The CPU read your shot" : "You read the CPU's shot") : "Wrong read – the runs count", W / 2, 290);
      } else if (s.phase === "pick") {
        g.font = "800 22px system-ui, sans-serif"; g.fillStyle = PALETTE.text;
        g.fillText(yb ? "Pick your shot" : "Read the CPU's shot", W / 2, 250);
        g.font = "500 14px system-ui, sans-serif"; g.fillStyle = "rgba(247,248,252,0.7)";
        g.fillText(yb ? "If the CPU guesses it, you're out." : "Guess right to take a wicket.", W / 2, 276);
      }
    }

    // Shot buttons
    const active = s.phase === "pick";
    SHOTS.forEach((v, i) => {
      const x = btnX(i), hot = active && s.hover === i;
      g.globalAlpha = active ? 1 : 0.35;
      g.fillStyle = hot ? PALETTE.amber : "#1b2236";
      g.beginPath(); g.roundRect(x, BTN_Y, BTN_W, BTN_H, 14); g.fill();
      g.strokeStyle = hot ? PALETTE.amber : "rgba(150,158,179,0.35)"; g.lineWidth = 2; g.stroke();
      g.fillStyle = hot ? "#0b0d14" : PALETTE.text; g.font = "800 28px system-ui, sans-serif";
      g.fillText(String(v), x + BTN_W / 2, BTN_Y + 34);
      g.font = "600 11px system-ui, sans-serif"; g.fillStyle = hot ? "#0b0d14" : PALETTE.muted;
      g.fillText(v === 6 ? "SIX" : v === 4 ? "FOUR" : `${v} RUN${v > 1 ? "S" : ""}`, x + BTN_W / 2, BTN_Y + 52);
      g.globalAlpha = 1;
    });
    g.textAlign = "start";
  },
});

function btnAt(x: number, y: number) {
  if (y < BTN_Y || y > BTN_Y + BTN_H) return null;
  for (let i = 0; i < SHOTS.length; i++) if (x >= btnX(i) && x <= btnX(i) + BTN_W) return i;
  return null;
}

function team(g: CanvasRenderingContext2D, name: string, r: number, w: number, b: number, x: number, y: number, batting: boolean, right = false) {
  g.font = "800 30px system-ui, sans-serif"; g.fillStyle = batting ? PALETTE.text : "rgba(247,248,252,0.6)";
  g.fillText(`${r}/${w}`, x, y);
  g.font = "700 12px system-ui, sans-serif"; g.fillStyle = batting ? PALETTE.amber : PALETTE.muted;
  const over = `${Math.floor(b / 6)}.${b % 6} ov`;
  g.fillText(right ? `${over} · ${name}${batting ? " (bat)" : ""}` : `${name}${batting ? " (bat)" : ""} · ${over}`, x, y + 22);
}

function card(g: CanvasRenderingContext2D, cx: number, cy: number, label: string, value: number | null, color: string, flip: number) {
  const w = 120 * Math.max(0.05, Math.abs(Math.cos(flip * Math.PI))), h = 132, shown = flip > 0.5 || value === null ? value : null;
  g.fillStyle = "rgba(9,11,20,0.75)"; g.beginPath(); g.roundRect(cx - w / 2, cy - h / 2, w, h, 14); g.fill();
  g.strokeStyle = color; g.lineWidth = 2; g.stroke();
  g.textAlign = "center"; g.font = "700 11px system-ui, sans-serif"; g.fillStyle = PALETTE.muted;
  if (w > 60) g.fillText(label, cx, cy - h / 2 + 22);
  g.font = "900 54px system-ui, sans-serif"; g.fillStyle = color;
  if (w > 60) g.fillText(shown === null ? "?" : String(shown), cx, cy + 26);
}

function coin(g: CanvasRenderingContext2D, x: number, y: number, t: number) {
  const spin = t < 0.8 ? Math.abs(Math.cos(t * 18)) : 1;
  g.fillStyle = PALETTE.amber; g.beginPath(); g.ellipse(x, y, 26, 26 * Math.max(0.12, spin), 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#b8730f"; g.beginPath(); g.ellipse(x, y, 16, 16 * Math.max(0.12, spin), 0, 0, Math.PI * 2); g.fill();
}

function play(s: S, pick: number, api: CanvasApi) {
  const yb = youBatting(s), b = bat(s);
  const shot = yb ? pick : cpuShot(s);
  const read = yb ? cpuRead(s, api.ctx.difficulty) : pick;
  if (yb) s.myShots.push(pick); else s.myReads.push(pick);
  const wicket = shot === read;
  const ball: Ball = { shot, read, wicket, runs: wicket ? 0 : shot };
  s.runs[b] += ball.runs;
  s.balls[b]++;
  if (wicket) { s.wickets[b]++; if (!yb) { s.wicketsTaken++; s.score += 15; } }
  if (yb) s.score += ball.runs;
  api.setScore(s.score);
  s.log[s.innings].push(ball);
  s.last = { ...ball, youBatting: yb };
  s.phase = "reveal"; s.t = 0; s.hover = null;
  api.ctx.sound.play("hit");
  setTimeout(() => api.ctx.sound.play(wicket ? (yb ? "lose" : "score") : ball.runs >= 4 ? (yb ? "score" : "thud") : "tick"), 350);
}

function afterBall(s: S, api: CanvasApi) {
  const b = bat(s);
  const chaseWon = s.innings === 1 && s.runs[b] > s.runs[1 - b];
  const over = s.wickets[b] >= WICKETS || s.balls[b] >= BALLS || chaseWon;
  if (!over) { s.phase = "pick"; s.t = 0; return; }
  if (s.innings === 0) { s.innings = 1; s.phase = "break"; s.t = 0; api.ctx.sound.play("select"); return; }
  const won = s.runs[0] > s.runs[1], tie = s.runs[0] === s.runs[1];
  s.score += won ? 150 : tie ? 50 : 0;
  api.setScore(s.score);
  api.ctx.sound.play(won ? "win" : "lose");
  api.end({
    score: s.score, won,
    breakdown: [
      { label: "Result", value: won ? "You won" : tie ? "Tie" : "CPU won" },
      { label: "Your total", value: `${s.runs[0]}/${s.wickets[0]}` },
      { label: "CPU total", value: `${s.runs[1]}/${s.wickets[1]}` },
      { label: "Wickets taken", value: String(s.wicketsTaken) },
    ],
  });
}
