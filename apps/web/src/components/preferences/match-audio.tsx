"use client";
import { preferences, type MatchQuality } from "@/lib/preferences";
import { usePreferences } from "@/lib/preferences-hooks";

const CHANNELS = [["matchCrowd", "Crowd"], ["matchEffects", "Match effects"], ["matchCommentary", "Commentary voice"]] as const;

/** Cricket match centre: 3D graphics quality + independent Crowd / Effects / Commentary levels (device-local). */
export function MatchAudioSettings() {
  const p = usePreferences();
  return (
    <div className="space-y-3" data-testid="match-audio-settings">
      <div className="text-sm font-semibold">Cricket matches</div>
      <label className="block text-xs text-muted">3D graphics quality
        <select value={p.matchQuality} onChange={(e) => preferences.set({ matchQuality: e.target.value as MatchQuality })} className="mt-1 block h-9 w-full max-w-xs rounded-lg border border-line bg-card px-2 text-sm text-fg">
          {(["auto", "high", "medium", "low"] as const).map((q) => <option key={q} value={q}>{q === "auto" ? "Auto (adapts to this device)" : q[0].toUpperCase() + q.slice(1)}</option>)}
        </select>
      </label>
      {CHANNELS.map(([key, label]) => (
        <label key={key} className="block">
          <span className="mb-1 flex justify-between text-xs text-muted"><span>{label}</span><span className="tabular-nums">{Math.round(p[key] * 100)}%</span></span>
          <input type="range" min={0} max={100} step={5} value={Math.round(p[key] * 100)} aria-label={`${label} volume`} disabled={key === "matchCommentary" && !p.matchSpeech}
            onChange={(e) => preferences.set({ [key]: Number(e.target.value) / 100 })} className="w-full accent-[#805CFF] disabled:opacity-40" />
        </label>
      ))}
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Read the commentary aloud <span className="block text-xs text-muted">Uses your browser&apos;s built-in voice. Off by default.</span></span>
        <input type="checkbox" checked={p.matchSpeech} onChange={(e) => preferences.set({ matchSpeech: e.target.checked })} className="h-5 w-5 shrink-0 accent-[#805CFF]" />
      </label>
    </div>
  );
}
