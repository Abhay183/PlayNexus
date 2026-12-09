/**
 * Putt Paradise – hand-designed course data (logical 960x600 canvas, playfield y≈60..548).
 * Polygons/polylines are flat [x0, y0, x1, y1, ...] arrays.
 */
export type Zone = { t: "rect"; x: number; y: number; w: number; h: number } | { t: "circ"; x: number; y: number; r: number };
export interface Slope { x: number; y: number; w: number; h: number; fx: number; fy: number }
/** Rotating bar ("windmill"): centre, half-length, angular speed (rad/s), start angle. */
export interface Mill { x: number; y: number; len: number; speed: number; phase: number }
/** Sliding gate: closed segment a-b, slides `travel` px along unit (dx, dy) to open. */
export interface Gate { ax: number; ay: number; bx: number; by: number; dx: number; dy: number; travel: number; speed: number; phase: number }

export interface HoleDef {
  name: string;
  tip: string;
  par: number;
  tee: [number, number];
  cup: [number, number];
  bounds: number[];
  blocks?: number[][];
  rails?: number[][];
  posts?: [number, number, number][];
  /** Springy two-sided bumpers: ax, ay, bx, by. */
  bumpers?: [number, number, number, number][];
  /** One-way bumpers: ax, ay, bx, by, pass-direction dx, dy (the ball may cross only while moving along d). */
  oneWays?: [number, number, number, number, number, number][];
  sand?: Zone[];
  water?: Zone[];
  slopes?: Slope[];
  mills?: Mill[];
  gates?: Gate[];
}

/** Rectangle with chamfered corners as a flat polygon. */
const cham = (x1: number, y1: number, x2: number, y2: number, c: number) => [
  x1 + c, y1, x2 - c, y1, x2, y1 + c, x2, y2 - c, x2 - c, y2, x1 + c, y2, x1, y2 - c, x1, y1 + c,
];

export const HOLES: HoleDef[] = [
  {
    name: "Opening Green",
    tip: "Drag back from the ball to putt",
    par: 2,
    tee: [200, 300],
    cup: [760, 300],
    bounds: cham(120, 190, 840, 410, 30),
  },
  {
    name: "Dogleg Bank",
    tip: "Use the angled wall to bank around the corner",
    par: 2,
    tee: [170, 450],
    cup: [765, 170],
    bounds: [100, 390, 600, 390, 600, 100, 820, 100, 820, 440, 750, 510, 100, 510],
  },
  {
    name: "Bunker Hill",
    tip: "Sand slows the ball right down",
    par: 3,
    tee: [150, 300],
    cup: [810, 300],
    bounds: cham(80, 120, 880, 480, 36),
    blocks: [[480, 215, 560, 300, 480, 385, 400, 300]],
    sand: [{ t: "circ", x: 625, y: 172, r: 40 }, { t: "circ", x: 340, y: 428, r: 40 }, { t: "circ", x: 800, y: 392, r: 34 }],
  },
  {
    name: "Lagoon Loop",
    tip: "Water hazard: +1 stroke and replay from your last spot",
    par: 3,
    tee: [150, 430],
    cup: [800, 170],
    bounds: cham(80, 100, 880, 500, 40),
    water: [{ t: "circ", x: 460, y: 300, r: 110 }, { t: "circ", x: 570, y: 350, r: 75 }],
    sand: [{ t: "circ", x: 800, y: 330, r: 34 }, { t: "circ", x: 320, y: 165, r: 30 }],
    posts: [[690, 250, 13]],
  },
  {
    name: "Ramp Run",
    tip: "The slope drifts the ball toward the water. Aim high!",
    par: 3,
    tee: [140, 300],
    cup: [820, 300],
    bounds: cham(80, 140, 880, 460, 30),
    slopes: [{ x: 330, y: 140, w: 300, h: 280, fx: 0, fy: 240 }, { x: 690, y: 140, w: 60, h: 320, fx: -230, fy: 0 }],
    water: [{ t: "rect", x: 330, y: 420, w: 300, h: 40 }],
  },
  {
    name: "Windmill Way",
    tip: "Time your putt past the spinning bar",
    par: 3,
    tee: [150, 300],
    cup: [810, 300],
    bounds: cham(80, 120, 880, 480, 30),
    blocks: [[450, 120, 510, 120, 510, 214, 450, 214], [450, 386, 510, 386, 510, 480, 450, 480]],
    posts: [[480, 300, 9]],
    mills: [{ x: 480, y: 300, len: 62, speed: 1.5, phase: 0 }],
    sand: [{ t: "circ", x: 650, y: 186, r: 34 }, { t: "circ", x: 650, y: 414, r: 34 }],
  },
  {
    name: "Gatekeeper",
    tip: "Sliding gates open and close. Wait for the gap",
    par: 4,
    tee: [190, 170],
    cup: [800, 440],
    bounds: [60, 90, 840, 90, 900, 150, 900, 510, 120, 510, 60, 450],
    rails: [[330, 90, 330, 380], [630, 510, 630, 220], [330, 150, 390, 90], [570, 510, 630, 450]],
    gates: [
      { ax: 330, ay: 386, bx: 330, by: 504, dx: 0, dy: -1, travel: 128, speed: 1.1, phase: 0 },
      { ax: 630, ay: 96, bx: 630, by: 214, dx: 0, dy: 1, travel: 128, speed: 1.1, phase: Math.PI },
    ],
    posts: [[480, 300, 14]],
    sand: [{ t: "circ", x: 770, y: 300, r: 34 }],
  },
  {
    name: "One-Way Street",
    tip: "Arrow bumpers only let the ball through one way",
    par: 4,
    tee: [130, 195],
    cup: [120, 440],
    bounds: [60, 90, 860, 90, 900, 130, 900, 470, 860, 510, 60, 510],
    rails: [[60, 300, 200, 300], [280, 300, 700, 300]],
    oneWays: [[520, 306, 520, 504, -1, 0], [206, 300, 274, 300, 0, 1]],
    water: [{ t: "circ", x: 240, y: 405, r: 38 }],
    slopes: [{ x: 720, y: 150, w: 180, h: 300, fx: 0, fy: 170 }],
    sand: [{ t: "circ", x: 430, y: 190, r: 34 }],
  },
  {
    name: "Grand Finale",
    tip: "Windmill tunnel, springy bumper and an uphill green",
    par: 4,
    tee: [130, 440],
    cup: [790, 155],
    bounds: [100, 90, 860, 90, 900, 130, 900, 510, 100, 510, 60, 470, 60, 130],
    rails: [[552, 372, 648, 372]],
    water: [{ t: "rect", x: 560, y: 90, w: 80, h: 278 }],
    mills: [{ x: 600, y: 441, len: 52, speed: 1.3, phase: 0.8 }],
    posts: [[260, 300, 16], [380, 190, 16], [400, 400, 16], [600, 441, 8]],
    bumpers: [[830, 510, 900, 440]],
    slopes: [{ x: 648, y: 220, w: 252, h: 148, fx: 0, fy: 200 }],
    sand: [{ t: "circ", x: 700, y: 140, r: 28 }, { t: "circ", x: 330, y: 470, r: 28 }],
  },
];

export const TOTAL_PAR = HOLES.reduce((a, h) => a + h.par, 0);
/** Strokes allowed before the ball is picked up. */
export const strokeCap = (par: number) => par + 4;
/** Points for a finished hole: max(0, 100 + 40·(par − strokes)) + 200 for a hole-in-one. */
export const holePoints = (par: number, strokes: number) => Math.max(0, 100 + 40 * (par - strokes)) + (strokes === 1 ? 200 : 0);
