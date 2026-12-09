/**
 * Match sounds built on the shared synthesised engine (games/engine/sound.ts) – no audio files.
 * Respects the global mute/volume settings automatically.
 */
import { createSound } from "@/games/engine/sound";
import type { BallEvent } from "@/league/engine";

const snd = createSound();

export const leagueSfx = {
  click: () => snd.play("click"),
  select: () => snd.play("select"),
  coin: () => snd.play("flip"),
  release: () => snd.play("whoosh"),
  /** Willow on leather: short woody knock. */
  bat: (power = 0.6) => { snd.tone(210, 70, { type: "triangle", volume: 0.5 + power * 0.3, slideTo: 120 }); snd.play("thud"); },
  edge: () => snd.tone(900, 40, { type: "square", volume: 0.25, slideTo: 600 }),
  pad: () => snd.play("land"),
  four: () => { snd.play("score"); snd.play("whoosh"); },
  six: () => { snd.play("levelup"); snd.play("whoosh"); },
  /** Stumps rattle + a falling sting. */
  wicket: () => { snd.play("place"); snd.tone(523, 120, { type: "triangle", volume: 0.45 }); setTimeout(() => snd.tone(392, 160, { type: "triangle", volume: 0.45 }), 120); setTimeout(() => snd.tone(262, 320, { type: "triangle", volume: 0.5 }), 260); },
  extra: () => snd.play("tick"),
  error: () => snd.play("error"),
  win: () => snd.play("win"),
  lose: () => snd.play("lose"),
  champion: () => snd.play("achievement"),
};

/** The sound for a completed delivery. */
export function soundForBall(e: BallEvent) {
  if (e.wicket && !e.freeHitSaved) return leagueSfx.wicket();
  if (e.boundary === 6) return leagueSfx.six();
  if (e.boundary === 4) return leagueSfx.four();
  if (e.extras && (e.extras.kind === "wd" || e.extras.kind === "nb") && e.runs === 0) return leagueSfx.extra();
  if (e.contact !== null && e.contact !== undefined && e.contact < 0.2 && e.runs === 0) return leagueSfx.pad();
  if (e.runs > 0 || (e.contact ?? 0) > 0.2) return leagueSfx.bat(Math.min(1, e.runs / 3));
  return leagueSfx.pad();
}
