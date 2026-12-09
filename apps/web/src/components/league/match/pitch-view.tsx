"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { H, PitchScene, W } from "./pitch-scene";

export interface PitchHandle { scene(): PitchScene | null }

/** Canvas wrapper for the pitch scene. Tapping it is a batting input (face / swing). */
export const PitchView = forwardRef<PitchHandle, { reducedMotion: boolean; reducedEffects: boolean; onTap?: () => void; label: string }>(function PitchView(
  { reducedMotion, reducedEffects, onTap, label },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<PitchScene | null>(null);
  useImperativeHandle(ref, () => ({ scene: () => scene.current }), []);

  useEffect(() => {
    if (!canvas.current) return;
    const s = new PitchScene(canvas.current, { reducedMotion, reducedEffects });
    scene.current = s;
    const onResize = () => s.resize();
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("resize", onResize); s.destroy(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; fx updates go through setFx below
  }, []);
  useEffect(() => { scene.current?.setFx({ reducedMotion, reducedEffects }); }, [reducedMotion, reducedEffects]);

  return (
    <canvas
      ref={canvas}
      width={W}
      height={H}
      onPointerDown={(e) => { if (onTap) { e.preventDefault(); onTap(); } }}
      className="mx-auto block aspect-[16/10] w-full max-w-[calc(60vh*1.6)] [@media(orientation:landscape)_and_(max-height:520px)]:max-w-[calc(74vh*1.6)] touch-manipulation select-none"
      role="img"
      aria-label={label}
    />
  );
});
