import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/format";
import { Mascot, type MascotPose, type MascotTone } from "./mascot";

export function Badge({ children, tone = "default", className }: { children: ReactNode; tone?: "default" | "violet" | "cyan" | "success" | "warning" | "danger"; className?: string }) {
  const tones = {
    default: "bg-white/5 text-muted border-line",
    violet: "bg-violet/15 text-violet-soft border-violet/30",
    cyan: "bg-cyan/10 text-cyan border-cyan/25",
    success: "bg-success/10 text-success border-success/25",
    warning: "bg-warning/10 text-warning border-warning/25",
    danger: "bg-danger/10 text-danger border-danger/25",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-lg", className)} aria-hidden />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-[var(--radius-card)] border border-line bg-card/80", className)}>{children}</div>;
}

export function EmptyState({ icon, title, description, action, mascot, tone }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode; mascot?: MascotPose; tone?: MascotTone }) {
  return (
    <div className="relative flex flex-col items-center justify-center overflow-hidden rounded-[var(--radius-card)] border border-white/[0.07] bg-[radial-gradient(60%_80%_at_50%_0%,rgb(128_92_255/0.10),transparent_70%)] bg-bg-2/50 px-6 py-10 text-center">
      {mascot ? <Mascot pose={mascot} tone={tone} size={112} className="mb-3" />
        : icon && <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-violet/10 text-violet-soft">{icon}</div>}
      <h3 className="font-display text-lg font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SectionHeader({ title, subtitle, action, icon }: { title: string; subtitle?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="flex items-center gap-3 font-display text-xl font-bold tracking-tight sm:text-2xl">
          {icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet/30 to-cyan/15 text-violet-soft ring-1 ring-inset ring-violet/30 [&_svg]:h-[18px] [&_svg]:w-[18px]">{icon}</span>}
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const fieldBase = "w-full rounded-lg border border-line bg-bg-2 px-3 text-sm text-fg placeholder:text-muted/60 transition-colors focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/30 disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(fieldBase, "h-11", className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(fieldBase, "min-h-24 py-2.5", className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return <select ref={ref} className={cn(fieldBase, "h-10 pr-8", className)} {...p}>{children}</select>;
});

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string | null; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-fg/90">{label}</label>
      {children}
      {error ? <p className="text-xs text-danger" role="alert">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Alert({ tone = "danger", children }: { tone?: "danger" | "success" | "info"; children: ReactNode }) {
  const tones = { danger: "border-danger/30 bg-danger/10 text-danger", success: "border-success/30 bg-success/10 text-success", info: "border-cyan/30 bg-cyan/10 text-cyan" };
  return <div role={tone === "danger" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2.5 text-sm", tones[tone])}>{children}</div>;
}

export function Avatar({ src, name, size = 36, className }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-full object-cover ring-1 ring-line", className)} style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet to-cyan font-display font-bold text-white ring-1 ring-line", className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials}
    </span>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-white/5", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
