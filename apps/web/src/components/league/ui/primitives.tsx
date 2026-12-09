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
    <Link href={href} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg pr-2 text-sm font-medium text-muted transition-colors hover:text-fg">
      <ArrowLeft className="h-4 w-4" aria-hidden /> {children}
    </Link>
  );
}

/** Section heading with a short accent bar; optional right-hand action (link / button). */
export function SectionTitle({ children, action, id, className }: { children: ReactNode; action?: ReactNode; id?: string; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 id={id} className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
        <span aria-hidden className="h-4 w-1 rounded-full bg-gradient-to-b from-violet to-cyan" />
        {children}
      </h2>
      {action}
    </div>
  );
}

export type CompetitionStatus = "ACTIVE" | "COMPLETED" | "ABANDONED";

/** Status pill: In progress (live dot) / Completed / Abandoned. */
export function StatusChip({ status, className }: { status: CompetitionStatus; className?: string }) {
  const map = {
    ACTIVE: { text: "In progress", cls: "border-cyan/30 bg-cyan/10 text-cyan", dot: "bg-cyan" },
    COMPLETED: { text: "Completed", cls: "border-success/30 bg-success/10 text-success", dot: "bg-success" },
    ABANDONED: { text: "Abandoned", cls: "border-line bg-white/5 text-muted", dot: "bg-muted" },
  }[status];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold uppercase tracking-wider", map.cls, className)}>
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", map.dot, status === "ACTIVE" && "motion-safe:animate-pulse")} />
      {map.text}
    </span>
  );
}

export interface StatItem { label: string; short?: string; value: ReactNode; hint?: string; tone?: "default" | "success" | "danger" | "accent" }

/** One row of compact stat tiles (tabular numerals); phones use the short labels so all tiles stay on one row. */
export function StatStrip({ items, className }: { items: StatItem[]; className?: string }) {
  return (
    <dl className={cn("grid auto-cols-fr grid-flow-col gap-1.5 sm:flex sm:flex-wrap sm:gap-2", className)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0 rounded-xl border border-white/[0.07] bg-black/20 px-2 py-2 sm:min-w-[6.5rem] sm:px-3">
          <dt className="truncate text-[10px] font-bold uppercase tracking-wider text-muted sm:tracking-widest" title={it.hint ?? it.label}>
            {it.short ? <><span className="sm:hidden">{it.short}</span><span className="hidden sm:inline">{it.label}</span></> : it.label}
          </dt>
          <dd className={cn("mt-1 whitespace-nowrap font-gaming text-lg font-bold leading-none tabular-nums sm:text-xl",
            it.tone === "success" ? "text-success" : it.tone === "danger" ? "text-danger" : it.tone === "accent" ? "text-violet-soft" : "text-fg")}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Page hero for a season / tournament: team-colour wash + accent bar, crest, eyebrow, title, status, actions,
 * then free content (meta line, progress, stat strip) full-width underneath so nothing is squeezed on phones.
 */
export function CompetitionHero({ teamId, ink, eyebrow, title, titleColor, subtitle, status, actions, children }: {
  teamId: string; ink: string; eyebrow: ReactNode; title: ReactNode; titleColor?: string; subtitle?: ReactNode; status?: CompetitionStatus; actions?: ReactNode; children?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-line" style={{ background: `radial-gradient(120% 140% at 0% 0%, ${ink}2e, transparent 55%), linear-gradient(180deg, #121830, #0E1322)` }}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: `linear-gradient(180deg, ${ink}, ${ink}33)` }} />
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-8 hidden opacity-[0.07] sm:block"><Crest teamId={teamId} size={220} /></div>
      <div className="relative space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-3 sm:gap-5">
          <Crest teamId={teamId} size={56} className="drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)] sm:hidden" />
          <Crest teamId={teamId} size={76} className="hidden drop-shadow-[0_10px_20px_rgba(0,0,0,0.5)] sm:block" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
              {status && <StatusChip status={status} />}
            </div>
            <h1 className="mt-1 break-words font-display text-2xl font-bold leading-tight tracking-tight sm:text-[2rem]" style={titleColor ? { color: titleColor } : undefined}>{title}</h1>
            {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
          </div>
          {actions && <div className="hidden shrink-0 items-center gap-1 sm:flex">{actions}</div>}
        </div>
        {children}
        {actions && <div className="flex flex-wrap gap-1 border-t border-white/[0.06] pt-3 sm:hidden">{actions}</div>}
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
        <div className="h-full rounded-full bg-gradient-to-r from-violet to-cyan" style={{ width: `${pct}%` }} />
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
              className={cn("relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet/60 rounded-t-lg",
                on ? "text-fg" : "text-muted hover:text-fg")}>
              {t.icon}{t.label}
              <span aria-hidden className={cn("absolute inset-x-2 -bottom-px h-0.5 rounded-full transition-opacity", on ? "bg-gradient-to-r from-violet to-cyan opacity-100" : "opacity-0")} />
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
            {i > 0 && <span aria-hidden className={cn("h-px w-4 shrink-0 sm:w-8", done || on ? "bg-violet/60" : "bg-line")} />}
            <button type="button" onClick={() => onStep(i)} disabled={!on && !canGo(i)} aria-current={on ? "step" : undefined}
              className={cn("inline-flex min-h-9 items-center gap-2 rounded-full pr-1 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50", on ? "text-fg" : done ? "text-fg/80 hover:text-fg" : "text-muted hover:text-fg")}>
              <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold tabular-nums",
                on ? "border-violet bg-violet text-white shadow-[0_0_0_4px_rgb(128_92_255/0.2)]" : done ? "border-success/50 bg-success/15 text-success" : "border-line bg-bg-2 text-muted")}>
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
      {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan">{eyebrow}</p>}
      <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      {description && <p className="mt-2 max-w-2xl text-sm text-muted sm:text-base">{description}</p>}
    </div>
  );
}
