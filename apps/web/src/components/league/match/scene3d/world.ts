/**
 * World layout of the broadcast cricket scene (pure). Units are metres.
 *
 *  x = lateral, + = the OFF side of a right-handed striker (left-handers mirror x)
 *  y = along the pitch from the striker's stumps (0) to the bowler's stumps (PITCH_LEN)
 *  z = height
 *
 * The ground is a circle around the middle of the pitch. Field spots from engine/field.ts are measured
 * from the striker's stumps (radius 1 = boundary) and mapped with `spotToWorld`.
 */
import type { Hand } from "../../../../league/engine/types";
import type { FieldSpot } from "../../../../league/engine/field";
import { clamp } from "./math";

export const PITCH_LEN = 20.12;
export const POPPING = 1.22;
export const STRIP_W = 3.05;
export const STUMP_H = 0.711;
export const STUMP_GAP = 0.114;
export const CENTRE_X = 0;
export const CENTRE_Y = PITCH_LEN / 2;
/** Rope distance from the centre of the ground. */
export const BOUNDARY_R = 66;
export const BOARD_R = 70;
export const STAND_R = 73;
/** Field-spot unit radius in metres (from the striker's stumps). */
export const SPOT_UNIT = 70;
/** Where the bat meets the ball (y) and the ball "arrives" for timing. */
export const CONTACT_Y = 1.45;
/** Pavilion gate angle around the ground centre (0 = behind the bowler, π = behind the striker). */
export const PAVILION_ANGLE = (215 * Math.PI) / 180;

/** Region → angle from straight down the ground in degrees (+ = off side). Mirrors engine regionFor() names. */
export const REGION_ANGLE: Record<string, number> = {
  "the sightscreen": 0, "long-off": 16, "mid-off": 22, "long-on": -16, "mid-on": -22, "extra cover": 40, "deep extra cover": 40,
  cover: 55, "deep cover": 55, point: 85, "deep point": 85, "backward point": 110, "third man": 145, midwicket: -58, "deep midwicket": -58,
  "cow corner": -42, "square leg": -90, "deep square leg": -90, "backward square leg": -115, "fine leg": -150, "short fine leg": -150,
};

/** +1 for a right-handed striker, −1 for a left-hander (multiplies x). */
export const offSign = (hand: Hand | undefined) => (hand === "L" ? -1 : 1);

/** Ground point on the circle at angle φ (0 = behind the bowler's end, π/2 = +x). */
export function ringPoint(phi: number, r: number): [number, number] {
  return [CENTRE_X + Math.sin(phi) * r, CENTRE_Y + Math.cos(phi) * r];
}

/**
 * Change of ends: the scene always looks along the pitch from behind the bowler (the striker's stumps at y = 0), so
 * when the bowler bowls from the other end (odd overs, `end` = 1) the stadium dressing turns 180° about the centre of
 * the ground. Ground angle of a stadium feature (authored for end 0) as seen from end `end`.
 */
export const endAngle = (phi: number, end: 0 | 1 | undefined) => (end === 1 ? phi + Math.PI : phi);
/** A world point of the end-0 stadium as seen from end `end` (180° about the centre of the ground). */
export function endPoint(x: number, y: number, end: 0 | 1 | undefined): [number, number] { return end === 1 ? [-x, 2 * CENTRE_Y - y] : [x, y]; }

export function pavilionGate(end?: 0 | 1): [number, number] { return ringPoint(endAngle(PAVILION_ANGLE, end), BOUNDARY_R + 2); }

/** Big screen (above the stand behind the striker's end at end 0): ground angle, radius and height of its centre. */
export const SCREEN = { angle: Math.PI * 0.86, r: 106, z: 38 } as const;
export function screenPoint(end?: 0 | 1): [number, number, number] { const [x, y] = ringPoint(endAngle(SCREEN.angle, end), SCREEN.r); return [x, y, SCREEN.z]; }

/** Unit direction for a shot region (from the striker), already mirrored for the hand. */
export function regionDir(region: string | null, off: number): [number, number] {
  const a = ((REGION_ANGLE[region ?? ""] ?? 0) * Math.PI) / 180;
  return [Math.sin(a) * off, Math.cos(a)];
}

/** Distance along (dx, dy) from (px, py) to the boundary circle of radius r. */
export function distToRing(px: number, py: number, dx: number, dy: number, r = BOUNDARY_R): number {
  const ox = px - CENTRE_X, oy = py - CENTRE_Y;
  const b = ox * dx + oy * dy;
  const c = ox * ox + oy * oy - r * r;
  const disc = b * b - c;
  return disc <= 0 ? 0 : -b + Math.sqrt(disc);
}

/** Distance of a point from the centre of the ground. */
export const fromCentre = (x: number, y: number) => Math.hypot(x - CENTRE_X, y - CENTRE_Y);

/** Field spot (unit, from field.ts – already mirrored for left-handers there) → world metres, kept inside the rope. */
export function spotToWorld(s: Pick<FieldSpot, "x" | "y">): [number, number] {
  let x = s.x * SPOT_UNIT, y = -s.y * SPOT_UNIT;
  const d = fromCentre(x, y), max = BOUNDARY_R - 5;
  if (d > max) { const k = max / d; x = CENTRE_X + (x - CENTRE_X) * k; y = CENTRE_Y + (y - CENTRE_Y) * k; }
  return [x, y];
}

export interface Homes {
  striker: [number, number];
  nonStriker: [number, number];
  bowlerMark: [number, number];
  bowlerCrease: [number, number];
  keeper: [number, number];
  umpireBowl: [number, number];
  umpireLeg: [number, number];
}

/**
 * Role home positions for a ball.
 * @param off  +1 right-handed striker, −1 left-handed.
 * @param arm  bowling arm (over the wicket: the bowler runs in on the side that brings the arm over the stumps).
 */
export function homes(off: number, arm: Hand, spin: boolean): Homes {
  // Facing −y the bowler's right hand is on −x, so a right-armer runs in slightly on +x.
  const side = arm === "L" ? -1 : 1;
  return {
    striker: [-0.42 * off, 1.05],
    nonStriker: [-1.25 * side, PITCH_LEN - 0.6],
    bowlerMark: [0.9 * side, PITCH_LEN + (spin ? 7.5 : 19)],
    bowlerCrease: [0.42 * side, PITCH_LEN - 1.15],
    keeper: spin ? [0.3 * off, -0.95] : [0.55 * off, -11.5],
    umpireBowl: [-0.35 * side, PITCH_LEN + 2.4],
    umpireLeg: [-21 * off, 1.1],
  };
}

/** Run-up length used by clips (m). */
export const runupLength = (spin: boolean) => (spin ? 7.5 : 19);

/** Delivery flight time (release → bat line) in ms – identical to the classic pitch scene so UI timing hints stay valid. */
export const flightMs = (speedKmh: number) => Math.round(clamp(700 + (150 - speedKmh) * 5, 620, 1150));
/** Run-up (visible) before release, ms. */
export const runupMs = (spin: boolean) => (spin ? 1250 : 1900);

/** Height of the stand surface at radius r from the centre (lower tier, concourse, upper tier). */
export function standHeightAt(r: number): number {
  if (r < STAND_R) return 0;
  if (r <= 90) return 1.2 + (r - STAND_R) * (8.8 / (90 - STAND_R));
  if (r <= 93) return 12.5;
  return 13 + Math.min(r - 93, 17) * (13 / 17);
}
