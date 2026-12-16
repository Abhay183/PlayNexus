"use client";
import { useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Circle } from "lucide-react";
import { audioSettings, playSfx, previewMusic } from "@/games/engine/sound";
import { DPR_CAP } from "@/games/engine/canvas-game";
import { preferences, recommend, type DeviceSignals, type MotionChoice, type QualityChoice, type TextSize } from "@/lib/preferences";
import { useDeviceSignals, useEffectivePreferences, usePreferences } from "@/lib/preferences-hooks";
import { cn } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { AudioMixer } from "./audio-mixer";
import { MatchAudioSettings } from "./match-audio";
import { ThemeSwitch } from "@/components/layout/theme-toggle";

/* ---------- small building blocks ---------- */

/** Title + description on the left, controls on the right (stacked below md). */
function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-5 border-t border-line py-8 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 id={id} className="font-display text-[1.375rem] font-semibold leading-tight">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      <div className="min-w-0 space-y-6">{children}</div>
    </section>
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
              className={cn("min-h-11 rounded border px-3 py-2.5 text-left transition-colors duration-150", on ? "border-accent bg-accent-soft" : "border-line-strong bg-bg-2 hover:border-fg/30 hover:bg-card-hover")}>
              <span className="flex items-center justify-between gap-2 text-sm font-semibold">{o.label}{on && <Check size={15} className="shrink-0 text-accent" aria-hidden />}</span>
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
        className={cn("relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50 pointer-coarse:my-2.5",
          checked ? "border-accent bg-accent" : "border-line-strong bg-bg-2 hover:border-fg/30")}>
        <span className={cn("absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-[left,background-color] duration-150", checked ? "left-[22px] bg-accent-ink" : "left-[3px] bg-muted")} aria-hidden />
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
  if (!signals) return <div className="skeleton h-40 rounded-md" aria-hidden />;
  const rec = recommend(signals);
  const applied = prefs.quality === "auto" && prefs.reduceEffects === rec.reduceEffects && prefs.lowBandwidth === rec.lowBandwidth;
  const rows = signalRows(signals);
  return (
    <div className="rounded-md border border-line bg-bg-2 p-4" data-testid="recommendation">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">Suggested for this device</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-tight" data-recommended={rec.quality}>{QUALITY_LABEL[rec.quality]}{rec.reduceEffects ? " · fewer effects" : ""}{rec.lowBandwidth ? " · low bandwidth" : ""}</p>
          <p className="mt-1 text-xs text-muted">Because: {rec.reasons.join("; ")}.</p>
        </div>
        <Button size="sm" variant={applied ? "secondary" : "primary"} disabled={applied}
          onClick={() => { preferences.set({ quality: "auto", reduceEffects: rec.reduceEffects, lowBandwidth: rec.lowBandwidth }); playSfx("select"); }}>
          {applied ? <><Check size={15} aria-hidden /> In use</> : "Use this"}
        </Button>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5">
            <dt className="text-muted">{k}</dt>
            <dd className={cn("text-right", v === null && "text-xs text-subtle")}>{v ?? "not shared by this browser"}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">A rough guess from hints your browser gives out. No benchmark runs, and none of this is sent to PlayNexus.</p>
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
    <div className="pb-12">

      <Section id="pref-quality" title="Performance" description="Lower settings draw fewer pixels in games and drop the heavier visual effects across the site.">
        <Recommendation signals={signals} />
        <Segmented name="quality" label="Quality mode" value={prefs.quality} onChange={(v: QualityChoice) => set({ quality: v })} options={[
          { value: "auto", label: "Auto", hint: `Uses the recommendation (${autoQuality})` },
          { value: "high", label: "High", hint: `Sharpest games (up to ${DPR_CAP.high}× pixel density)` },
          { value: "balanced", label: "Balanced", hint: `Up to ${DPR_CAP.balanced}× pixel density` },
          { value: "performance", label: "Performance", hint: "1× pixels, effects reduced" },
        ]} />
        <p className="border-l-2 border-line-strong pl-3 text-xs text-muted">Games read this when they start. If one is already open, the change applies next time you start it.</p>
        <Toggle name="lowBandwidth" label="Low-bandwidth mode" checked={prefs.lowBandwidth} onChange={(v) => set({ lowBandwidth: v })}
          hint="Skips images that are only decoration, such as the blurred artwork behind game stages. Thumbnails and the games themselves still load." />
      </Section>

      <Section id="pref-motion" title="Motion and effects" description="For motion sensitivity, or to save battery.">
        <Segmented name="motion" label="Reduce motion" value={prefs.motion} onChange={(v: MotionChoice) => set({ motion: v })} options={[
          { value: "auto", label: "Auto", hint: osReduce === undefined ? "Follow your device setting" : `Follow your device (currently ${osReduce ? "on" : "off"})` },
          { value: "reduce", label: "On", hint: "No animations, transitions or confetti" },
          { value: "full", label: "Off", hint: "Always animate" },
        ]} />
        <Toggle name="reduceEffects" label="Reduce visual effects" checked={prefs.reduceEffects || prefs.quality === "performance" || (prefs.quality === "auto" && eff.quality === "performance")}
          disabled={eff.quality === "performance"} onChange={(v) => set({ reduceEffects: v })}
          hint={eff.quality === "performance" ? "Always on in Performance mode." : "Turns off background blur, shadows, artwork zoom and looping decorative animation."} />
        <p className="text-xs text-muted" aria-live="polite">Right now: motion <b className="text-fg" data-testid="eff-motion">{eff.reducedMotion ? "reduced" : "full"}</b>, effects <b className="text-fg" data-testid="eff-effects">{eff.reducedEffects ? "reduced" : "full"}</b>, quality <b className="text-fg" data-testid="eff-quality">{QUALITY_LABEL[eff.quality]}</b>.</p>
      </Section>

      <Section id="pref-audio" title="Sound" description="Applies to every game. The sounds are generated live in your browser.">
        <AudioMixer />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => playSfx("coin")}>Play a test sound</Button>
          <Button size="sm" variant="secondary" onClick={() => previewMusic()}>Play some music</Button>
        </div>
        <MatchAudioSettings />
      </Section>

      <Section id="pref-theme" title="Theme" description="Light, dark, or follow your device's setting. Games always play on a dark stage.">
        <ThemeSwitch />
      </Section>

      <Section id="pref-display" title="Text size" description="Scales text across the site.">
        <Segmented name="textSize" label="Text size" value={prefs.textSize} onChange={(v: TextSize) => set({ textSize: v })} options={[
          { value: 100, label: "Default", hint: "100%" },
          { value: 112, label: "Large", hint: "112%" },
          { value: 125, label: "Larger", hint: "125%" },
        ]} />
        <p className="rounded border border-line bg-bg-2 px-3 py-2.5 text-sm">Preview: the quick brown fox jumps over the lazy dog.</p>
      </Section>

      <Section id="pref-controls" title="Touch controls" description="The on-screen buttons that arcade games show on touch screens.">
        <Toggle name="largeTouch" label="Larger touch controls" checked={prefs.largeTouch} onChange={(v) => set({ largeTouch: v })} hint="Bigger d-pad and action button, easier to hit without looking." />
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-line bg-bg p-3" aria-hidden data-testid="touch-preview">
          <div className={cn("grid grid-cols-3 grid-rows-3", prefs.largeTouch ? "gap-1.5" : "gap-1")}>
            {[null, ArrowUp, null, ArrowLeft, null, ArrowRight, null, ArrowDown, null].map((I, i) => I
              ? <span key={i} className={cn("grid place-items-center rounded-md border border-fg/15 bg-fg/10", prefs.largeTouch ? "h-[76px] w-[76px]" : "h-[56px] w-[56px]")}><I size={prefs.largeTouch ? 30 : 22} /></span>
              : <span key={i} />)}
          </div>
          <span className={cn("grid place-items-center rounded-full border border-fg/15 bg-fg/10", prefs.largeTouch ? "h-[88px] w-[88px]" : "h-[64px] w-[64px]")}><Circle size={prefs.largeTouch ? 30 : 22} /></span>
        </div>
      </Section>

      <Section id="pref-reset" title="Start over" description="Puts every setting on this page back to the default, sound levels included.">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" data-testid="reset" onClick={() => { preferences.reset(); audioSettings.reset(); setResetDone(true); }}>Reset to defaults</Button>
          {resetDone && <span role="status" className="text-sm text-success">Done. Everything is back to default.</span>}
        </div>
      </Section>
    </div>
  );
}
