"use client";
import { preferences, type MatchQuality } from "@/lib/preferences";
import { usePreferences } from "@/lib/preferences-hooks";
import { Checkbox, Select } from "@/components/ui/primitives";

const CHANNELS = [["matchCrowd", "Crowd"], ["matchEffects", "Match effects"], ["matchCommentary", "Commentary voice"]] as const;

/** Cricket match centre: 3D graphics quality + independent Crowd / Effects / Commentary levels (device-local). */
export function MatchAudioSettings() {
  const p = usePreferences();
  return (
    <div className="space-y-3" data-testid="match-audio-settings">
      <h3 className="border-t border-line pt-5 text-sm font-semibold">Cricket matches</h3>
      <label className="block text-xs text-muted">3D graphics quality
        <Select value={p.matchQuality} onChange={(e) => preferences.set({ matchQuality: e.target.value as MatchQuality })} className="mt-1 block max-w-xs">
          {(["auto", "high", "medium", "low"] as const).map((q) => <option key={q} value={q}>{q === "auto" ? "Auto (adapts to this device)" : q[0].toUpperCase() + q.slice(1)}</option>)}
        </Select>
      </label>
      {CHANNELS.map(([key, label]) => (
        <label key={key} className="block">
          <span className="mb-1 flex justify-between text-xs text-muted"><span>{label}</span><span className="tabular-nums">{Math.round(p[key] * 100)}%</span></span>
          <input type="range" min={0} max={100} step={5} value={Math.round(p[key] * 100)} aria-label={`${label} volume`} disabled={key === "matchCommentary" && !p.matchSpeech}
            onChange={(e) => preferences.set({ [key]: Number(e.target.value) / 100 })} className="h-6 w-full accent-[var(--color-accent)] disabled:opacity-40 pointer-coarse:h-9" />
        </label>
      ))}
      <Checkbox id="match-speech" checked={p.matchSpeech} onChange={(e) => preferences.set({ matchSpeech: e.target.checked })}
        label="Read the commentary aloud" description="Uses your browser's built-in voice. Off by default." />
    </div>
  );
}
