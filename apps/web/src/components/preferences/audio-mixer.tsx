"use client";
import { useId } from "react";
import { audioSettings, playSfx, previewMusic } from "@/games/engine/sound";
import { useAudioSettings } from "@/components/launcher/use-audio";
import { cn } from "@/lib/format";

type Channel = "volume" | "musicVolume" | "sfxVolume";
const LABELS: Record<Channel, string> = { volume: "Master", musicVolume: "Music", sfxVolume: "Effects" };

/** Mute switch + master / music / effects sliders. Shared by the launcher sound menu and /preferences. */
export function AudioMixer({ compact = false }: { compact?: boolean }) {
  const s = useAudioSettings();
  const id = useId();
  const preview = (c: Channel) => { if (c === "musicVolume") previewMusic(); else playSfx("score"); };
  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold" id={id}>Sound</span>
        <button role="switch" aria-checked={!s.muted} aria-labelledby={id} onClick={() => { audioSettings.set({ muted: !s.muted }); if (s.muted) playSfx("select"); }}
          className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", s.muted ? "bg-white/15" : "bg-violet")}>
          <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", s.muted ? "left-0.5" : "left-[22px]")} />
          <span className="sr-only">{s.muted ? "Sound off" : "Sound on"}</span>
        </button>
      </div>
      {(Object.keys(LABELS) as Channel[]).map((c) => {
        const pct = Math.round(s[c] * 100);
        return (
          <label key={c} className="block">
            <span className="mb-1 flex justify-between text-xs text-muted"><span>{LABELS[c]}</span><span className="tabular-nums">{pct}%</span></span>
            <input type="range" min={0} max={100} step={5} value={pct} disabled={s.muted} aria-label={`${LABELS[c]} volume`} data-channel={c}
              onChange={(e) => audioSettings.set({ [c]: Number(e.target.value) / 100 })}
              onPointerUp={() => preview(c)}
              onKeyUp={(e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") preview(c); }}
              className="w-full accent-[#805CFF] disabled:opacity-40" />
          </label>
        );
      })}
    </div>
  );
}
