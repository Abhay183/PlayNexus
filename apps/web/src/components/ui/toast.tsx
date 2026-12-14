"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/format";

type Tone = "neutral" | "success" | "danger";
interface ToastItem { id: number; message: ReactNode; tone: Tone; action?: { label: string; onClick: () => void } }
interface ToastApi { show: (message: ReactNode, opts?: { tone?: Tone; action?: ToastItem["action"]; duration?: number }) => void }

const Ctx = createContext<ToastApi | null>(null);

/** Use inside components: const toast = useToast(); toast.show("Saved"). Falls back to a no-op outside the provider. */
export function useToast(): ToastApi {
  return useContext(Ctx) ?? { show: () => {} };
}

/** Mounted once in app/layout.tsx. Toasts sit above the phone tab bar and respect safe areas. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, number>());
  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) window.clearTimeout(t);
    timers.current.delete(id);
  }, []);
  const show = useCallback<ToastApi["show"]>((message, opts = {}) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { id, message, tone: opts.tone ?? "neutral", action: opts.action }]);
    timers.current.set(id, window.setTimeout(() => dismiss(id), opts.duration ?? 4500));
  }, [dismiss]);
  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => window.clearTimeout(t));
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 z-[80] flex flex-col items-center gap-2 px-4 bottom-[calc(var(--mobile-nav-h)+12px)] lg:bottom-6 lg:items-end lg:px-6">
        {items.map((t) => (
          <div key={t.id} className={cn(
            "pointer-events-auto flex w-full max-w-sm animate-rise items-center gap-3 rounded-md border border-line-strong border-l-[3px] bg-[#222] px-4 py-3 text-sm shadow-[var(--shadow-float)]",
            t.tone === "success" ? "border-l-success" : t.tone === "danger" ? "border-l-danger" : "border-l-accent",
          )}>
            <div className="min-w-0 flex-1">{t.message}</div>
            {t.action && <button type="button" className="shrink-0 font-semibold text-accent hover:underline" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded text-muted hover:bg-white/[0.06] hover:text-fg"><X size={16} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
