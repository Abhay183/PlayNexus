"use client";
/**
 * Shared presentation primitives for the league screens (hub, season / tournament dashboards, wizards).
 * Purely visual: every value shown is passed in by the caller from real season / tournament data.
 */
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { cn } from "@/lib/format";
import { Crest } from "../team";

/** "← League hub" style back link used at the top of every league page. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-9 items-center gap-1.5 rounded pr-2 text-sm font-medium text-muted transition-colors hover:text-fg pointer-coarse:min-h-11">
      <ArrowLeft className="h-4 w-4" aria-hidden /> {children}
    </Link>
  );
}

/** Section heading (display font, no decoration); optional right-hand action (link / button). */
export function SectionTitle({ children, action, id, className }: { children: ReactNode; action?: ReactNode; id?: string; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 id={id} className="font-display text-[1.375rem] font-semibold leading-none">
        {children}
      </h2>
      {action}
    </div>
  );
}

export type CompetitionStatus = "ACTIVE" | "COMPLETED" | "ABANDONED";

/** Status label: In progress / Completed / Abandoned (flat badge). */
export function StatusChip({ status, className }: { status: CompetitionStatus; className?: string }) {
  const map = {
    ACTIVE: { text: "In progress", cls: "bg-accent-soft text-accent" },
    COMPLETED: { text: "Completed", cls: "bg-success/15 text-success" },
    ABANDONED: { text: "Abandoned", cls: "bg-white/[0.06] text-muted" },
  }[status];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded px-2 text-xs font-semibold", map.cls, className)}>
      {map.text}
    </span>
  );
}

export interface StatItem { label: string; short?: string; value: ReactNode; hint?: string; tone?: "default" | "success" | "danger" | "accent" }

/** One row of compact stat tiles (tabular numerals); phones use the short labels so all tiles stay on one row. */
export function StatStrip({ items, className }: { items: StatItem[]; className?: string }) {
  return (
    <dl className={cn("grid auto-cols-fr grid-flow-col divide-x divide-line border-y border-line sm:flex sm:flex-wrap sm:border-y-0 sm:divide-x-0 sm:gap-x-8", className)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0 px-2 py-2.5 first:pl-0 sm:px-0 sm:py-0">
          <dt className="truncate text-xs font-medium uppercase tracking-wide text-subtle" title={it.hint ?? it.label}>
            {it.short ? <><span className="sm:hidden">{it.short}</span><span className="hidden sm:inline">{it.label}</span></> : it.label}
          </dt>
          <dd className={cn("mt-1 whitespace-nowrap font-display text-xl font-semibold leading-none tabular-nums sm:text-[1.75rem]",
            it.tone === "success" ? "text-success" : it.tone === "danger" ? "text-danger" : it.tone === "accent" ? "text-accent" : "text-fg")}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Page header for a season / tournament: crest, competition name, team name in its own colour, status, actions,
 * then free content (meta line, progress, stat strip) full-width underneath so nothing is squeezed on phones.
 * The team colour is shown as a thin rule on the left (real data), not as a wash.
 */
export function CompetitionHero({ teamId, ink, eyebrow, title, titleColor, subtitle, status, actions, children }: {
  teamId: string; ink: string; eyebrow: ReactNode; title: ReactNode; titleColor?: string; subtitle?: ReactNode; status?: CompetitionStatus; actions?: ReactNode; children?: ReactNode;
}) {
  return (
    <section className="border-b border-line pb-5">
      <div className="space-y-5 border-l-[3px] pl-4 sm:pl-5" style={{ borderLeftColor: ink }}>
        <div className="flex items-start gap-3 sm:gap-5">
          <Crest teamId={teamId} size={52} className="sm:hidden" />
          <Crest teamId={teamId} size={72} className="hidden sm:block" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-muted">{eyebrow}</p>
              {status && <StatusChip status={status} />}
            </div>
            <h1 className="mt-1 break-words font-display text-[2.25rem] font-bold leading-none sm:text-5xl" style={titleColor ? { color: titleColor } : undefined}>{title}</h1>
            {subtitle && <div className="mt-2 text-sm text-muted">{subtitle}</div>}
          </div>
          {actions && <div className="hidden shrink-0 items-center gap-1 sm:flex">{actions}</div>}
        </div>
        {children}
        {actions && <div className="flex flex-wrap gap-1 sm:hidden">{actions}</div>}
      </div>
    </section>
  );
}

/** Progress line: bar + "12/45 matches". */
export function ProgressLine({ done, total, label = "matches" }: { done: number; total: number; label?: string }) {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.08] sm:max-w-md" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={`${done} of ${total} ${label} played`}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted"><b className="font-semibold text-fg">{done}</b>/{total} {label}</span>
    </div>
  );
}

export interface TabDef<T extends string> { id: T; label: string; icon?: ReactNode }

/** Underlined, horizontally scrollable tab bar (WAI-ARIA tabs: arrow keys / Home / End move between tabs). */
export function LeagueTabs<T extends string>({ tabs, active, onChange, label }: { tabs: TabDef<T>[]; active: T; onChange: (t: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === active);
    const next = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div className="-mx-4 border-b border-line px-4 sm:mx-0 sm:px-0">
      <div ref={ref} role="tablist" aria-label={label} onKeyDown={onKey} className="no-scrollbar flex gap-1 overflow-x-auto">
        {tabs.map((t) => {
          const on = t.id === active;
          return (
            <button key={t.id} role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(t.id)}
              className={cn("relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-t-lg",
                on ? "text-fg" : "text-muted hover:text-fg")}>
              {t.icon}{t.label}
              <span aria-hidden className={cn("absolute inset-x-2 -bottom-px h-0.5 transition-opacity duration-150", on ? "bg-accent opacity-100" : "opacity-0")} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Numbered wizard stepper with connectors. `canGo(i)` decides whether a step can be jumped to. */
export function WizardSteps({ steps, step, onStep, canGo = () => true }: { steps: string[]; step: number; onStep: (i: number) => void; canGo?: (i: number) => boolean }) {
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Steps">
      {steps.map((s, i) => {
        const done = i < step, on = i === step;
        return (
          <li key={s} className="flex min-w-0 items-center gap-2">
            {i > 0 && <span aria-hidden className={cn("h-px w-4 shrink-0 sm:w-8", done || on ? "bg-accent-soft" : "bg-line")} />}
            <button type="button" onClick={() => onStep(i)} disabled={!on && !canGo(i)} aria-current={on ? "step" : undefined}
              className={cn("inline-flex min-h-9 items-center gap-2 rounded pr-1 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50", on ? "text-fg" : done ? "text-fg/80 hover:text-fg" : "text-muted hover:text-fg")}>
              <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold tabular-nums",
                on ? "border-accent bg-accent text-accent-ink" : done ? "border-success/50 bg-success/15 text-success" : "border-line bg-bg-2 text-muted")}>
                {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
              </span>
              <span className={cn("whitespace-nowrap", !on && "hidden md:inline")}>{s}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Page title block for wizards and list pages. */
export function PageTitle({ back, eyebrow, title, description }: { back?: ReactNode; eyebrow?: string; title: ReactNode; description?: ReactNode }) {
  return (
    <div>
      {back && <div className="mb-2">{back}</div>}
      {eyebrow && <p className="mb-1 text-sm font-medium text-accent">{eyebrow}</p>}
      <h1 className="font-display text-[2.25rem] font-bold leading-none sm:text-5xl">{title}</h1>
      {description && <p className="mt-3 max-w-2xl text-muted">{description}</p>}
    </div>
  );
}
