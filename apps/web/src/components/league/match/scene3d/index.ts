/**
 * 3D broadcast cricket scene – public entry. This module is light (no three.js): the renderer itself is
 * loaded on demand with `loadCricketScene()` so three.js lives in its own lazily loaded chunk.
 */
export type * from "./types";
export type { CricketScene, SceneStats } from "./cricket-scene";
export { isWebGLAvailable, qualityFromDocument } from "./webgl";
export { sceneContextFor, teamsFor, kitOf } from "./context";
export { sameDelivery } from "./choreographer";
export { flightMs, runupMs } from "./world";

/** Dynamically imports the three.js renderer (code-split). */
export const loadCricketScene = () => import("./cricket-scene").then((m) => m.CricketScene);
