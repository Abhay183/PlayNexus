import Link from "next/link";
import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/format";
import { CircleAlert, Gamepad2, Moon, SearchX, Trophy, Users } from "lucide-react";
import type { MascotPose, MascotTone } from "./mascot";

/* ------------------------------------------------------------------ Badge */

/** neutral | accent | success | danger (+ info/warning). "default", "violet" and "cyan" are legacy aliases. */
export type BadgeTone = "neutral" | "accent" | "success" | "danger" | "info" | "warning" | "default" | "violet" | "cyan";
const BADGE: Record<BadgeTone, string> = {
  neutral: "bg-fg/[0.06] text-fg/80",
  default: "bg-fg/[0.06] text-fg/80",
  accent: "bg-accent text-accent-ink",
  violet: "bg-accent-soft text-accent",
  warning: "bg-warning/15 text-warning",
  success: "bg-success/15 text-success",
  danger: "bg-danger/15 text-danger",
  info: "bg-info/15 text-info",
  cyan: "bg-info/15 text-info",
};
export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: BadgeTone; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold leading-4 tabular-nums [&_svg]:h-3 [&_svg]:w-3", BADGE[tone], className)}>{children}</span>;
}

/* ------------------------------------------------------------------ Skeleton */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded", className)} aria-hidden />;
}

/* ------------------------------------------------------------------ Card */

/** Bordered panel. `interactive` adds the standard hover (border darkens, soft shadow). */
export function Card({ children, className, interactive = false }: { children: ReactNode; className?: string; interactive?: boolean }) {
  return (
    <div className={cn("rounded-[var(--radius-card)] border border-line bg-card", interactive && "transition-[box-shadow,border-color] duration-200 ease-out hover:border-line-strong hover:shadow-[var(--shadow-lift)]", className)}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ EmptyState */

const EMPTY_ICON: Record<MascotPose, ReactNode> = {
  play: <Gamepad2 strokeWidth={1.75} />, cheer: <Trophy strokeWidth={1.75} />, wave: <Users strokeWidth={1.75} />,
  lost: <SearchX strokeWidth={1.75} />, oops: <CircleAlert strokeWidth={1.75} />, sleep: <Moon strokeWidth={1.75} />,
};

/**
 * Empty / error placeholder: a small doodle (or your `icon`), a title, one line, an optional action.
 * `mascot`/`tone` are accepted for backwards compatibility; the pose just picks the doodle.
 */
export function EmptyState({ icon, title, description, action, mascot, className, compact = false }: {
  icon?: ReactNode; title: string; description?: string; action?: ReactNode; mascot?: MascotPose; tone?: MascotTone; className?: string; compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-line bg-card/60 text-center", compact ? "px-4 py-6" : "px-6 py-12", className)}>
      <div className="mb-4 grid h-11 w-11 place-items-center rounded-full border border-line-strong text-muted [&_svg]:h-5 [&_svg]:w-5" aria-hidden>
        {icon ?? EMPTY_ICON[mascot ?? "play"]}
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ SectionHeader */

/**
 * Section title with an optional count and a link or action on the right. No eyebrow, no icon tile.
 * `icon` is accepted for backwards compatibility and drawn small and muted – prefer leaving it out.
 */
export function SectionHeader({ title, subtitle, action, icon, count, href, linkLabel = "See all", as: H = "h2", id, className }: {
  title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; count?: number | string;
  href?: string; linkLabel?: string; as?: "h2" | "h3"; id?: string; className?: string;
}) {
  return (
    <div className={cn("mb-5 flex items-end justify-between gap-4 border-b border-line pb-3", className)}>
      <div className="min-w-0">
        <H id={id} className="flex items-baseline gap-2.5 font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] sm:text-2xl">
          {icon && <span className="self-center text-subtle [&_svg]:h-[18px] [&_svg]:w-[18px]" aria-hidden>{icon}</span>}
          <span className="min-w-0">{title}</span>
          {count !== undefined && <span className="font-sans text-sm font-medium tabular-nums text-subtle">{count}</span>}
        </H>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {(action || href) && (
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {href && <Link href={href} className="inline-flex h-8 items-center rounded-md px-2 text-sm font-semibold text-muted transition-colors hover:text-fg pointer-coarse:h-10">{linkLabel}</Link>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Form fields */

const fieldBase =
  "w-full rounded-lg border border-line-strong bg-card px-3.5 text-sm text-fg placeholder:text-subtle transition-colors duration-150 hover:border-fg/30 focus:border-fg/45 focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60 aria-invalid:border-danger";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(fieldBase, "h-11", className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(fieldBase, "min-h-24 py-2.5", className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  // Chevron is a background image (.pn-select in globals.css) so the element stays a plain <select>.
  return <select ref={ref} className={cn(fieldBase, "pn-select h-10 appearance-none pr-9 pointer-coarse:h-11", className)} {...p}>{children}</select>;
});

/** Checkbox with label. Pass the usual input props (checked, onChange, name…). */
export const Checkbox = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; description?: ReactNode }>(
  function Checkbox({ label, description, className, id, ...p }, ref) {
    return (
      <label htmlFor={id} className={cn("flex cursor-pointer items-start gap-3 py-1 text-sm", p.disabled && "cursor-not-allowed opacity-60", className)}>
        <input ref={ref} id={id} type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer rounded-sm border border-line-strong bg-card accent-[var(--color-accent)]" {...p} />
        <span>
          <span className="font-medium text-fg">{label}</span>
          {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
        </span>
      </label>
    );
  },
);

/** On/off switch (role="switch"). Controlled: pass checked + onChange(next). */
export function Switch({ checked, onChange, label, description, disabled, id, className }: {
  checked: boolean; onChange: (next: boolean) => void; label: ReactNode; description?: ReactNode; disabled?: boolean; id?: string; className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-4 py-1", className)}>
      <span className="min-w-0 text-sm">
        <span id={id ? `${id}-label` : undefined} className="font-medium text-fg">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </span>
      <button
        type="button" role="switch" id={id} aria-checked={checked} aria-labelledby={id ? `${id}-label` : undefined} disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-150 ease-out disabled:opacity-50 pointer-coarse:my-2.5",
          checked ? "border-accent bg-accent" : "border-line-strong bg-bg-2 hover:border-fg/30")}
      >
        {!id && <span className="sr-only">{label}</span>}
        <span className={cn("absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-[left,background-color] duration-150 ease-out", checked ? "left-[22px] bg-accent-ink" : "left-[3px] bg-muted")} aria-hidden />
      </button>
    </div>
  );
}

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string | null; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-fg">{label}</label>
      {children}
      {error ? <p className="text-xs text-danger" role="alert">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Alert({ tone = "danger", children }: { tone?: "danger" | "success" | "info"; children: ReactNode }) {
  const tones = { danger: "border-l-danger text-fg", success: "border-l-success text-fg", info: "border-l-info text-fg" };
  return <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-lg border border-line border-l-4 bg-card px-3.5 py-2.5 text-sm", tones[tone])}>{children}</div>;
}

/* ------------------------------------------------------------------ Avatar */

// Deterministic toy-colour tints so a list of initials isn't one colour (ink text reads on all of them).
// Translucent tints so the initials (text-fg) stay readable in both themes.
const AVATAR_BG = ["rgb(217 154 11 / 0.24)", "rgb(224 87 58 / 0.22)", "rgb(20 145 106 / 0.22)", "rgb(47 120 208 / 0.22)", "rgb(124 92 220 / 0.22)", "rgb(214 70 140 / 0.2)"];
export function Avatar({ src, name, size = 36, className }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-sans font-bold text-fg", className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36), backgroundColor: AVATAR_BG[h % AVATAR_BG.length] }}
    >
      {initials}
    </span>
  );
}

/* ------------------------------------------------------------------ Progress + stats */

export function ProgressBar({ value, className, label }: { value: number; className?: string; label?: string }) {
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-fg/[0.08]", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

/** A number with a label. `accent` colours the value amber – use for the one key figure in a group. */
export function StatBlock({ label, value, hint, accent = false, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; accent?: boolean; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cn("mt-1 font-display text-[2.25rem] font-bold leading-none tracking-tight tabular-nums", accent ? "text-accent" : "text-fg")}>{value}</dd>
      {hint && <dd className="mt-1 text-xs text-muted">{hint}</dd>}
    </div>
  );
}

/** Wrapper for a row of StatBlocks (renders a <dl>). */
export function StatGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4", className)}>{children}</dl>;
}
