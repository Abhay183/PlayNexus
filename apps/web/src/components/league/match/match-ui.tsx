"use client";
/**
 * Small presentation primitives shared by the match centre: segmented controls with key hints in one consistent
 * spot, icon buttons with tooltips, a lightweight menu, a modal dialog and the broadcast keyframes.
 * Built on the design tokens in globals.css (no new dependencies).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/format";

/** Overlay keyframes (wipe-in stings, slide-in lower thirds). Rendered once by the match centre. */
export function BroadcastKeyframes() {
  return (
    <style>{`
@keyframes pn-wipe{from{clip-path:inset(0 100% 0 0);opacity:.4}to{clip-path:inset(0 0 0 0);opacity:1}}
@keyframes pn-slide{from{transform:translateX(-24px);opacity:0}to{transform:none;opacity:1}}
@keyframes pn-rise{from{transform:translateY(10px);opacity:0}to{transform:none;opacity:1}}
@keyframes pn-fade{from{opacity:0}to{opacity:1}}
@keyframes pn-live{0%,100%{opacity:1}50%{opacity:.35}}
.pn-wipe{animation:pn-wipe .42s cubic-bezier(.2,.8,.2,1) both}
.pn-slide{animation:pn-slide .38s cubic-bezier(.2,.8,.2,1) both}
.pn-rise{animation:pn-rise .3s cubic-bezier(.2,.8,.2,1) both}
.pn-live{animation:pn-live 1.6s ease-in-out infinite}
.pn-fade-in{animation:pn-fade .2s ease-out both}
/* Reduced motion: globals.css shortens every animation to its end state. */
`}</style>
  );
}

/**
 * Match layout modes (data attributes on the match-centre root). Plain CSS so it wins over the utility classes:
 *   data-imm="1"     immersive full screen (Fullscreen API or a fixed full-viewport layer on iOS): the stage fills the
 *                    screen; the side panel is a translucent drawer (landscape / desktop) or a compact bottom dock
 *                    (phone portrait); header, summary and tabs are hidden (tabs via the "Match details" sheet).
 *   data-theatre="1" desktop theatre: the match breaks out of the page container, the stage is as tall as the
 *                    viewport allows and the side panel floats over the stage's right edge.
 *   data-drawer      "open" / "closed" side panel in both modes.
 * From 1600px the match uses a wider container so the stage isn't capped at ~1000px.
 */
export function MatchLayoutStyles() {
  return (
    <style>{`
@media (min-width:1600px){.mc-root:not([data-imm]){margin-inline:calc(50% - min(50vw - 1.5rem, 920px))}}
.mc-root[data-imm="1"]{position:fixed;inset:0;z-index:80;margin:0!important;background:#000;display:flex;flex-direction:column;overflow:hidden;overscroll-behavior:none;
  padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);height:100dvh}
.mc-root[data-imm="1"]>*{margin-block:0!important}
.mc-root[data-imm="1"] .mc-hide-imm{display:none!important}
.mc-root[data-imm="1"] .mc-grid{position:relative;flex:1 1 auto;min-height:0;display:block}
.mc-root[data-imm="1"] .mc-stagebox{position:absolute;inset:0}
.mc-root[data-imm="1"] .mc-stage{position:absolute!important;inset:0!important;height:100%!important;max-height:none!important;min-height:0!important;aspect-ratio:auto!important;border-radius:0!important;border:0!important;box-shadow:none!important}
.mc-root[data-imm="1"] .mc-aside{position:absolute!important;top:0!important;right:0;bottom:0;width:min(42vw,340px);margin:0;overflow-y:auto;overscroll-behavior:contain;z-index:62;
  background:rgb(7 10 20/.72);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-left:1px solid rgb(255 255 255/.1);padding:.5rem;transition:transform .25s ease}
.mc-root[data-imm="1"] .mc-aside>*+*{margin-top:.375rem}
.mc-root[data-imm="1"] .mc-dockaction{--tw-ring-color:#070a14}
.mc-root[data-imm="1"] .mc-dock{background:transparent;border-color:rgb(255 255 255/.08);box-shadow:none;padding:.5rem}
.mc-root[data-imm="1"] .mc-phone-bar{bottom:calc(.5rem + env(safe-area-inset-bottom))!important}
.mc-root[data-imm="1"][data-drawer="closed"] .mc-aside{transform:translateX(100%);visibility:hidden}
.mc-root[data-imm="1"][data-drawer="open"] .mc-shift{right:calc(min(42vw,340px) + .5rem)!important}
.mc-root[data-imm="1"][data-drawer="closed"] .mc-shift{right:.5rem!important}
@media (orientation:portrait) and (max-width:767px){
  .mc-root[data-imm="1"] .mc-grid{display:flex;flex-direction:column}
  .mc-root[data-imm="1"] .mc-stagebox{position:relative;flex:1 1 auto;min-height:52%}
  .mc-root[data-imm="1"] .mc-aside{position:relative!important;width:auto;max-height:48%;flex:0 1 auto;border-left:0;border-top:1px solid rgb(255 255 255/.1);transform:none!important;visibility:visible!important;background:#070a14}
  .mc-root[data-imm="1"][data-drawer] .mc-shift{right:.5rem!important}
  .mc-root[data-imm="1"] .mc-drawer-btn{display:none}
}
@media (min-width:1024px){
  .mc-root[data-theatre="1"]{margin-inline:calc(50% - 50vw + 1.5rem)}
  .mc-root[data-theatre="1"] .mc-grid{grid-template-columns:minmax(0,1fr)!important;position:relative}
  .mc-root[data-theatre="1"] .mc-stage{aspect-ratio:auto!important;height:calc(100dvh - 6rem)!important;max-height:none!important}
  .mc-root[data-theatre="1"] .mc-aside{position:absolute!important;top:.75rem!important;right:.75rem;width:360px;max-height:calc(100% - 1.5rem);overflow-y:auto;overscroll-behavior:contain;z-index:35;
    background:rgb(7 10 20/.78);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid rgb(255 255 255/.1);border-radius:1rem;padding:.5rem}
  .mc-root[data-theatre="1"] .mc-dock{background:transparent;border-color:rgb(255 255 255/.08);box-shadow:none}
  .mc-root[data-theatre="1"][data-drawer="closed"] .mc-aside{display:none}
  .mc-root[data-theatre="1"][data-drawer="open"] .mc-shift{right:calc(360px + 1.5rem)!important}
}
`}</style>
  );
}

/* ------------------------------------------------------------------ segmented control */

export interface SegOption<T extends string> { id: T; label: string; kbd?: string; disabled?: boolean; title?: string }

/**
 * One segmented group: equal-width cells with a fixed height and single-line labels (never wrap). Key hints live in
 * one consistent spot – the group label's right side (GroupLabel `keys`) – never inside the cells.
 */
export function Segmented<T extends string>({ label, options, value, onChange, disabled, cols, className, size = "md" }: {
  label: string; options: SegOption<T>[]; value: T; onChange: (v: T) => void; disabled?: boolean; cols?: string; className?: string; size?: "sm" | "md";
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-1 rounded-xl border border-line bg-bg/60 p-1", cols ?? "grid-flow-col auto-cols-fr", className)}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled || o.disabled}
            title={o.title ?? (o.kbd ? `${o.label} (${o.kbd})` : undefined)}
            onClick={() => onChange(o.id)}
            className={cn(
              "relative flex min-w-0 items-center justify-center whitespace-nowrap rounded-lg px-1.5 font-semibold transition-colors touch-manipulation disabled:cursor-not-allowed disabled:opacity-35",
              size === "sm" ? "h-9 text-xs max-sm:h-11" : "h-11 text-[13px]",
              on ? "bg-violet text-white shadow-[0_4px_14px_-4px_rgb(128_92_255/0.8)]" : "text-muted hover:bg-white/[0.05] hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Small uppercase group label with an optional key hint on the right. */
/**
 * Small screens (phone portrait and phone landscape): while a delivery is live the option groups collapse, so the
 * one big action (SWING! / the release meter / "Bowling…") never sits on top of them. Desktop keeps everything.
 */
export const collapseOnPhone = (on: boolean) => (on ? "max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden" : undefined);
/** The one-line summary of the locked choices, shown only where the groups collapsed. */
export function PickSummary({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return null;
  return <p className="hidden truncate rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-center text-[13px] font-semibold text-fg max-sm:block [@media(orientation:landscape)_and_(max-height:520px)]:block">{children}</p>;
}

/** Phones (portrait and landscape): the collapsed bowling plan with an "Edit plan" toggle; hidden on larger screens. */
export function PlanSummary({ show, open, onToggle, children }: { show: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  if (!show) return null;
  return (
    <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-1 pl-3 max-sm:flex [@media(orientation:landscape)_and_(max-height:520px)]:flex" data-testid="plan-summary">
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{children}</span>
      <button type="button" onClick={onToggle} aria-expanded={open} className="h-11 shrink-0 whitespace-nowrap rounded-lg border border-line bg-bg/60 px-3 text-xs font-bold text-fg hover:bg-white/5">{open ? "Done" : "Edit plan"}</button>
    </div>
  );
}

export function GroupLabel({ children, keys, id, phoneHidden }: { children: ReactNode; keys?: string; id?: string; phoneHidden?: boolean }) {
  return (
    <div className={cn("mb-1 flex items-center justify-between gap-2 px-0.5", phoneHidden && "max-sm:sr-only")}>
      <span id={id} className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{children}</span>
      {keys && <span className="hidden text-[10px] font-semibold text-muted/80 lg:inline">{keys}</span>}
    </div>
  );
}

/** The big primary action of the dock (Face the ball / Run in & bowl / SWING!). */
export function DockAction({ tone = "primary", children, kbd, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "swing" | "idle"; kbd?: string }) {
  return (
    <button
      type="button"
      {...p}
      className={cn(
        // Phones: sticky above the bottom nav; a 10px ring in the dock colour masks the controls scrolling underneath.
        "mc-dockaction flex h-14 w-full select-none items-center max-sm:sticky max-sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-sm:z-10 max-sm:ring-[10px] max-sm:ring-[rgb(19_24_38)] justify-center gap-2.5 whitespace-nowrap rounded-2xl font-display text-lg font-bold tracking-tight touch-manipulation transition-transform disabled:cursor-not-allowed [@media(orientation:landscape)_and_(max-height:520px)]:h-12 [@media(orientation:landscape)_and_(max-height:520px)]:sticky [@media(orientation:landscape)_and_(max-height:520px)]:bottom-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-10",
        tone === "primary" && "bg-gradient-to-r from-violet to-[#4f7dff] text-white shadow-[0_12px_30px_-12px_rgb(128_92_255/0.9)] hover:brightness-110 active:scale-[0.99] disabled:opacity-50",
        tone === "swing" && "bg-warning font-extrabold uppercase tracking-wide text-[#2A1A00] shadow-[0_12px_30px_-12px_rgb(255_181_71/0.95)] active:scale-[0.98]",
        tone === "idle" && "border border-line bg-[#1a2033] text-muted",
        className,
      )}
    >
      {children}
      {kbd && <Kbd className={cn("max-lg:hidden", tone === "swing" ? "border-black/20 bg-black/10 text-[#2A1A00]" : "border-white/25 bg-white/15 text-white")}>{kbd}</Kbd>}
    </button>
  );
}

/* ------------------------------------------------------------------ icon button + menu */

const overlayBase = "grid h-10 w-10 place-items-center rounded-xl border text-white shadow-[0_6px_18px_-8px_rgb(0_0_0/0.8)] backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-cyan max-sm:h-11 max-sm:w-11 [@media(orientation:landscape)_and_(max-height:520px)]:h-11 [@media(orientation:landscape)_and_(max-height:520px)]:w-11";
/** Floating stage button (all the same size); `on` = pressed / open. */
export const overlayBtn = (on = false) => cn(overlayBase, on ? "border-violet/60 bg-violet/40" : "border-white/10 bg-[#070a14]/70 hover:bg-[#070a14]/90");

export function IconButton({ label, tip, align, active, className, children, onClick, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tip?: string; align?: "start" | "end"; active?: boolean }) {
  const open = p["aria-expanded"] === true || p["aria-expanded"] === "true";
  return (
    <button
      type="button" aria-label={label} data-tip={open ? undefined : tip ?? label} data-tip-align={align} {...p}
      // A pointer click must not leave a focus ring + tooltip stuck over the stage (keyboard focus keeps them).
      onClick={(e) => { onClick?.(e); if (e.detail > 0) e.currentTarget.blur(); }}
      className={cn(overlayBtn(!!active), className)}
    >
      {children}
    </button>
  );
}

export interface MenuItem<T extends string> { id: T; label: string; hint?: string }

/** Single-choice dropdown menu (menuitemradio). Closes on choice, outside click and Escape. */
export function ChoiceMenu<T extends string>({ label, tip, icon, items, value, onChange, align = "end", up = false, variant = "overlay" }: {
  label: string; tip?: string; icon: ReactNode; items: MenuItem<T>[]; value: T; onChange: (v: T) => void; align?: "start" | "end";
  /** Open upwards (menus in the stage's lower row). */
  up?: boolean;
  /** "overlay": floating stage button; "bar": a cell inside a control bar. */
  variant?: "overlay" | "bar";
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key, true); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} data-tip={open || up ? undefined : tip ?? label} data-tip-align={align} onClick={(e) => { setOpen((o) => !o); if (e.detail > 0) e.currentTarget.blur(); }}
        className={variant === "overlay" ? overlayBtn(open) : cn("grid h-9 w-9 place-items-center rounded-lg text-white/80 max-sm:h-11 max-sm:w-11", open ? "bg-white/15" : "hover:bg-white/10")}>
        {icon}
      </button>
      {open && (
        <div id={id} role="menu" aria-label={label} className={cn("absolute z-50 min-w-[13rem] max-h-[min(calc(100dvh-5rem),420px)] overflow-y-auto overscroll-contain scrollbar-thin", up ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]", "rounded-xl border border-line bg-bg-2/95 p-1 text-sm shadow-2xl backdrop-blur-md pn-rise", align === "end" ? "right-0" : "left-0")}>
          {items.map((it) => (
            <button key={it.id} type="button" role="menuitemradio" aria-checked={value === it.id} onClick={() => { onChange(it.id); setOpen(false); }} className={cn("flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06] [@media(max-height:520px)]:py-1.5", value === it.id ? "text-fg" : "text-muted")}>
              <Check className={cn("h-4 w-4 shrink-0 text-violet-soft", value !== it.id && "invisible")} aria-hidden />
              <span className="flex-1 font-medium">{it.label}</span>
              {it.hint && <span className="text-[11px] text-muted">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ dialog */

/** Modal dialog: Escape / backdrop closes (unless `persistent`), first action autofocused by the caller. */
export function MatchDialog({ title, eyebrow, onClose, children, footer, persistent, wide, labelId }: {
  title: ReactNode; eyebrow?: ReactNode; onClose?: () => void; children?: ReactNode; footer?: ReactNode; persistent?: boolean; wide?: boolean; labelId: string;
}) {
  useEffect(() => {
    if (persistent || !onClose) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose, persistent]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/70 p-4 backdrop-blur-[2px] pn-fade-in" role="dialog" aria-modal="true" aria-labelledby={labelId} onPointerDown={(e) => { if (!persistent && e.target === e.currentTarget) onClose?.(); }}>
      <div className={cn("relative max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl border border-line bg-bg-2 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)] pn-rise", wide ? "max-w-lg" : "max-w-md")}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {eyebrow && <div className="mb-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">{eyebrow}</div>}
            <h2 id={labelId} className="font-display text-lg font-bold leading-snug">{title}</h2>
          </div>
          {!persistent && onClose && (
            <button type="button" onClick={onClose} className="-mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg" aria-label="Close"><X className="h-4 w-4" /></button>
          )}
        </div>
        {children && <div className="px-5 py-4">{children}</div>}
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** A row of the keyboard-shortcuts dialog. */
export function KeyRow({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="text-fg/90">{children}</span>
      <span className="flex shrink-0 items-center gap-1">{keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</span>
    </li>
  );
}

/** "Vedant Apte" → "V. Apte"; one-word names unchanged. Never truncates the surname. */
export function initialsName(name: string | undefined | null): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? "";
  const last = parts[parts.length - 1];
  return `${parts.slice(0, -1).map((w) => `${w[0]}.`).join("")} ${last}`;
}
