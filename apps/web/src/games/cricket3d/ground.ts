/**
 * Maps a game's own ground coordinates onto the league stadium (pure). Near the square the mapping is the
 * identity (same metres, same axes: striker's stumps at the origin, +y towards the bowler, +x the off side),
 * further out it blends into a scale that puts the game's boundary ellipse exactly on the 3D rope
 * (radius 66 m around the middle of the pitch). Shot directions are preserved.
 */
import { BOUNDARY_R, CENTRE_Y } from "../../components/league/match/scene3d/world";

export interface GroundShape {
  /** Game ground centre (y) and boundary semi-axes (x across, y along the pitch). */
  cy: number;
  ax: number;
  by: number;
}

const smooth = (t: number) => { const k = t < 0 ? 0 : t > 1 ? 1 : t; return k * k * (3 - 2 * k); };

/** Writes the world position of game point (x, y) into `out` and returns it. */
export function groundToWorld(g: GroundShape, x: number, y: number, out: { x: number; y: number } = { x: 0, y: 0 }) {
  const ux = x / g.ax, uy = (y - g.cy) / g.by;
  const r = Math.hypot(ux, uy); // 1 = on the game's rope
  const s = smooth((r - 0.32) / 0.55);
  const kx = 1 + (BOUNDARY_R / g.ax - 1) * s;
  const ky = 1 + (BOUNDARY_R / g.by - 1) * s;
  out.x = x * kx;
  out.y = g.cy + (CENTRE_Y - g.cy) * s + (y - g.cy) * ky;
  return out;
}
