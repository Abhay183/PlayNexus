/**
 * "How to play" demo clips: real gameplay recorded from each game, with burned-in captions.
 * Files live in public/games/<moduleKey>/demo.mp4 (+ demo.jpg poster); src/games/demo-videos.json lists only the
 * clips that exist, so a game without one simply falls back to its thumbnail.
 */
import manifest from "@/games/demo-videos.json";

export interface DemoVideo {
  src: string;
  poster: string;
  durationSec: number;
  width: number;
  height: number;
  captions: string[];
}

const DEMOS = manifest as Record<string, DemoVideo>;

/** The demo clip for a game's moduleKey, or null. Own-property lookup only. */
export function demoFor(moduleKey: string | null | undefined): DemoVideo | null {
  if (!moduleKey || !Object.prototype.hasOwnProperty.call(DEMOS, moduleKey)) return null;
  return DEMOS[moduleKey];
}
