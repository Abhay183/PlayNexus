import { cn } from "@/lib/format";

/** Keyboard key cap, e.g. <Kbd>Esc</Kbd>. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd className={cn("inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-white/15 border-b-white/25 bg-white/[0.06] px-1.5 font-sans text-[11px] font-semibold text-fg/90 shadow-[inset_0_-2px_0_rgb(255_255_255/0.06)]", className)}>
      {children}
    </kbd>
  );
}

/** Renders a controls string like "Arrow keys / WASD, then Space" with recognised keys as key caps. */
const KEY_WORDS = /^(Esc|Escape|Space|Enter|Shift|Tab|[A-Z]|[0-9]|1–9|Arrow keys|Up arrow|Down arrow|Left arrow|Right arrow|WASD|←|→|↑|↓)$/;
export function KeyList({ keys }: { keys: string }) {
  // ", then" / ", or" read as one separator.
  const parts = keys.replace(/,\s*(then|or)\s+/g, " $1 ").split(/(\s*\/\s*|,\s*|\s+or\s+|\s+then\s+)/);
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      {parts.map((p, i) => {
        const t = p.trim();
        if (!t) return null;
        if (/^(\/|,|or|then)$/.test(t)) return <span key={i} className="text-[11px] text-muted">{t === "/" ? "or" : t === "," ? "" : t}</span>;
        return KEY_WORDS.test(t) ? <Kbd key={i}>{t.replace("Arrow keys", "← → ↑ ↓").replace("Up arrow", "↑").replace("Down arrow", "↓").replace("Left arrow", "←").replace("Right arrow", "→")}</Kbd> : <span key={i} className="text-xs font-medium">{t}</span>;
      })}
    </span>
  );
}
