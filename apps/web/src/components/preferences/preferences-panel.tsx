"use client";
import { useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Circle, Cpu, Gauge, Gamepad2, Music, RotateCcw, Sparkles, Type, Volume2, Wand2 } from "lucide-react";
import { audioSettings, playSfx, previewMusic } from "@/games/engine/sound";
import { DPR_CAP } from "@/games/engine/canvas-game";
import { preferences, recommend, type DeviceSignals, type MotionChoice, type QualityChoice, type TextSize } from "@/lib/preferences";
import { useDeviceSignals, useEffectivePreferences, usePreferences } from "@/lib/preferences-hooks";
import { cn } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { AudioMixer } from "./audio-mixer";
import { MatchAudioSettings } from "./match-audio";

/* ---------- small building blocks ---------- */

function Section({ id, title, icon, description, children }: { id: string; title: string; icon: ReactNode; description?: string; children: ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <section aria-labelledby={id}>
        <h2 id={id} className="flex items-center gap-2 font-display text-lg font-semibold"><span className="text-violet-soft">{icon}</span>{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        <div className="mt-4 space-y-5">{children}</div>
      </section>
    </Card>
  );
}

interface Option<T> { value: T; label: string; hint?: string }

function Segmented<T extends string | number>({ label, value, options, onChange, name }: { label: string; value: T; options: Option<T>[]; onChange: (v: T) => void; name: string }) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2 text-sm font-medium">{label}</p>
      <div role="radiogroup" aria-labelledby={id} data-pref={name} className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button key={String(o.value)} type="button" role="radio" aria-checked={on} data-value={String(o.value)} onClick={() => onChange(o.value)}
              className={cn("rounded-xl border px-3 py-2.5 text-left transition-colors", on ? "border-violet bg-violet/15" : "border-line bg-bg-2/60 hover:border-white/25")}>
              <span className="flex items-center justify-between gap-2 text-sm font-semibold">{o.label}{on && <Check size={15} className="shrink-0 text-violet-soft" aria-hidden />}</span>
              {o.hint && <span className="mt-0.5 block text-xs leading-snug text-muted">{o.hint}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange, disabled, name }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; name: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p id={id} className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs leading-snug text-muted">{hint}</p>}
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} disabled={disabled} data-pref={name} onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-violet" : "bg-white/15")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </div>
  );
}

/* ---------- device recommendation ---------- */

const QUALITY_LABEL = { high: "High", balanced: "Balanced", performance: "Performance" } as const;

function signalRows(s: DeviceSignals): [string, string | null][] {
  const yesNo = (b: boolean | null) => (b === null ? null : b ? "Yes" : "No");
  return [
    ["CPU cores", s.cores !== null ? String(s.cores) : null],
    ["Device memory", s.memoryGb !== null ? `about ${s.memoryGb} GB` : null],
    ["Touch screen (coarse pointer)", yesNo(s.coarsePointer)],
    ["Data Saver", yesNo(s.saveData)],
    ["Connection type", s.effectiveType],
    ["OS reduce motion", yesNo(s.prefersReducedMotion)],
  ];
}

function Recommendation({ signals }: { signals: DeviceSignals | null }) {
  const prefs = usePreferences();
  if (!signals) return <div className="skeleton h-40 rounded-xl" aria-hidden />;
  const rec = recommend(signals);
  const applied = prefs.quality === "auto" && prefs.reduceEffects === rec.reduceEffects && prefs.lowBandwidth === rec.lowBandwidth;
  const rows = signalRows(signals);
  return (
    <div className="rounded-xl border border-line bg-bg-2/60 p-4" data-testid="recommendation">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-cyan">Recommended for this device</p>
          <p className="mt-1 font-display text-xl font-bold" data-recommended={rec.quality}>{QUALITY_LABEL[rec.quality]}{rec.reduceEffects ? " · fewer effects" : ""}{rec.lowBandwidth ? " · low bandwidth" : ""}</p>
          <p className="mt-1 text-xs text-muted">Because: {rec.reasons.join("; ")}.</p>
        </div>
        <Button size="sm" variant={applied ? "secondary" : "primary"} disabled={applied}
          onClick={() => { preferences.set({ quality: "auto", reduceEffects: rec.reduceEffects, lowBandwidth: rec.lowBandwidth }); playSfx("select"); }}>
          {applied ? <><Check size={15} /> Using recommended</> : <><Wand2 size={15} /> Use recommended</>}
        </Button>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1">
            <dt className="text-muted">{k}</dt>
            <dd className={cn("text-right", v === null && "text-xs italic text-muted/80")}>{v ?? "not exposed by this browser"}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">This is a quick estimate from hints your browser shares. No benchmark is run, and nothing here is sent to PlayNexus.</p>
    </div>
  );
}

/* ---------- page ---------- */

export function PreferencesPanel() {
  const prefs = usePreferences();
  const eff = useEffectivePreferences();
  const signals = useDeviceSignals();
  const [resetDone, setResetDone] = useState(false);
  const set = (patch: Parameters<typeof preferences.set>[0]) => { setResetDone(false); preferences.set(patch); };
  const autoQuality = signals ? QUALITY_LABEL[recommend(signals).quality] : "…";
  const osReduce = signals?.prefersReducedMotion;

  return (
    <div className="space-y-6 pb-12">
      <p className="flex items-center gap-2 text-sm text-muted"><Check size={15} className="text-success" /> Changes save automatically on this device. They don&apos;t need an account and aren&apos;t synced.</p>

      <Section id="pref-quality" title="Performance & quality" icon={<Gauge size={19} />} description="Lower settings render fewer pixels in games and drop costly visual effects across the site.">
        <Recommendation signals={signals} />
        <Segmented name="quality" label="Quality mode" value={prefs.quality} onChange={(v: QualityChoice) => set({ quality: v })} options={[
          { value: "auto", label: "Auto", hint: `Uses the recommendation (${autoQuality})` },
          { value: "high", label: "High", hint: `Sharpest games (up to ${DPR_CAP.high}× pixel density)` },
          { value: "balanced", label: "Balanced", hint: `Up to ${DPR_CAP.balanced}× pixel density` },
          { value: "performance", label: "Performance", hint: "1× pixels, effects reduced" },
        ]} />
        <p className="flex items-start gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-muted"><Gamepad2 size={14} className="mt-0.5 shrink-0" /> Game quality is read when a game starts. If a game is already open, the change applies the next time you start it from its start screen.</p>
        <Toggle name="lowBandwidth" label="Low-bandwidth mode" checked={prefs.lowBandwidth} onChange={(v) => set({ lowBandwidth: v })}
          hint="Hides the decorative blurred artwork behind the home carousel and game stages; images that are only used as decoration are then skipped. Game thumbnails and the games themselves still load normally." />
      </Section>

      <Section id="pref-motion" title="Motion & effects" icon={<Sparkles size={19} />}>
        <Segmented name="motion" label="Reduce motion" value={prefs.motion} onChange={(v: MotionChoice) => set({ motion: v })} options={[
          { value: "auto", label: "Auto", hint: osReduce === undefined ? "Follow your device setting" : `Follow your device (currently ${osReduce ? "on" : "off"})` },
          { value: "reduce", label: "On", hint: "Stop animations, transitions and confetti" },
          { value: "full", label: "Off", hint: "Always animate" },
        ]} />
        <Toggle name="reduceEffects" label="Reduce visual effects" checked={prefs.reduceEffects || prefs.quality === "performance" || (prefs.quality === "auto" && eff.quality === "performance")}
          disabled={eff.quality === "performance"} onChange={(v) => set({ reduceEffects: v })}
          hint={eff.quality === "performance" ? "Always on in Performance mode." : "Removes background blur, glows, heavy shadows and looping decorative animation."} />
        <p className="text-xs text-muted" aria-live="polite">Currently: motion <b className="text-fg" data-testid="eff-motion">{eff.reducedMotion ? "reduced" : "full"}</b>, effects <b className="text-fg" data-testid="eff-effects">{eff.reducedEffects ? "reduced" : "full"}</b>, quality <b className="text-fg" data-testid="eff-quality">{QUALITY_LABEL[eff.quality]}</b>.</p>
      </Section>

      <Section id="pref-audio" title="Audio" icon={<Volume2 size={19} />} description="Applies to every game and the launcher. Sounds are generated live in your browser.">
        <AudioMixer />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => playSfx("coin")}><Volume2 size={15} /> Test effects</Button>
          <Button size="sm" variant="secondary" onClick={() => previewMusic()}><Music size={15} /> Test music</Button>
        </div>
        <MatchAudioSettings />
      </Section>

      <Section id="pref-display" title="Display" icon={<Type size={19} />}>
        <Segmented name="textSize" label="Text size" value={prefs.textSize} onChange={(v: TextSize) => set({ textSize: v })} options={[
          { value: 100, label: "Default", hint: "100%" },
          { value: 112, label: "Large", hint: "112%" },
          { value: 125, label: "Larger", hint: "125%" },
        ]} />
        <p className="rounded-lg border border-line bg-bg-2/60 px-3 py-2 text-sm">Preview: the quick brown fox jumps over the lazy dog.</p>
      </Section>

      <Section id="pref-controls" title="Controls" icon={<Cpu size={19} />} description="On-screen controls appear in arcade games on touch screens.">
        <Toggle name="largeTouch" label="Larger touch controls" checked={prefs.largeTouch} onChange={(v) => set({ largeTouch: v })} hint="Bigger d-pad and action buttons, easier to hit without looking." />
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line bg-[#070914] p-3" aria-hidden data-testid="touch-preview">
          <div className={cn("grid grid-cols-3 grid-rows-3", prefs.largeTouch ? "gap-1.5" : "gap-1")}>
            {[null, ArrowUp, null, ArrowLeft, null, ArrowRight, null, ArrowDown, null].map((I, i) => I
              ? <span key={i} className={cn("grid place-items-center rounded-2xl border border-white/15 bg-white/10", prefs.largeTouch ? "h-[76px] w-[76px]" : "h-[56px] w-[56px]")}><I size={prefs.largeTouch ? 30 : 22} /></span>
              : <span key={i} />)}
          </div>
          <span className={cn("grid place-items-center rounded-full border border-white/15 bg-white/10", prefs.largeTouch ? "h-[88px] w-[88px]" : "h-[64px] w-[64px]")}><Circle size={prefs.largeTouch ? 30 : 22} /></span>
        </div>
      </Section>

      <Card className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <h2 className="font-display text-lg font-semibold">Reset to defaults</h2>
          <p className="text-sm text-muted">Restores every setting on this page, including audio levels.</p>
        </div>
        <Button variant="secondary" data-testid="reset" onClick={() => { preferences.reset(); audioSettings.reset(); setResetDone(true); }}>
          {resetDone ? <><Check size={16} /> Reset done</> : <><RotateCcw size={16} /> Reset to defaults</>}
        </Button>
      </Card>
    </div>
  );
}
