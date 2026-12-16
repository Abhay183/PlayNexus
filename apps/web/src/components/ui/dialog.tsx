"use client";
import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/format";
import { IconButton } from "./button";

/**
 * Modal dialog built on the native <dialog> element (focus trap, Esc and inert background for free).
 * variant "dialog" = centred box; "sheet" = bottom sheet on phones, right-side panel from md up.
 * Controlled: open + onClose. Footer actions go in `footer`.
 */
export function Dialog({ open, onClose, title, description, children, footer, variant = "dialog", className, dismissible = true }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode;
  variant?: "dialog" | "sheet"; className?: string; dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // Lock page scroll while open.
  useEffect(() => {
    if (!open) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, [open]);
  // Portal only after hydration (server renders nothing), without a mismatch.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!mounted) return null;
  const sheet = variant === "sheet";
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => { e.preventDefault(); if (dismissible) onClose(); }}
      onClick={(e) => { if (dismissible && e.target === e.currentTarget) onClose(); }}
      className={cn(
        "m-0 max-h-none max-w-none border-0 bg-transparent p-0 text-fg backdrop:bg-black/50 backdrop:backdrop-blur-[2px] open:flex",
        sheet ? "fixed inset-0 h-dvh w-full items-end md:items-stretch md:justify-end" : "fixed inset-0 h-dvh w-full items-center justify-center p-4",
      )}
    >
      <div className={cn(
        "flex max-h-full w-full flex-col overflow-hidden border border-line bg-card shadow-[var(--shadow-float)]",
        sheet ? "max-h-[88dvh] animate-[sheet-up_.18s_ease-out] rounded-t-[1.5rem] pb-[env(safe-area-inset-bottom)] md:h-full md:max-h-none md:max-w-md md:animate-fade md:rounded-none md:border-y-0 md:border-r-0"
          : "max-w-lg animate-zoom rounded-[1.5rem]",
        className,
      )}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-2xl font-bold tracking-tight">{title}</h2>
            {description && <p id={descId} className="mt-1 text-sm text-muted">{description}</p>}
          </div>
          {dismissible && <IconButton aria-label="Close" onClick={onClose} className="-mr-2 -mt-1"><X size={18} /></IconButton>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </dialog>,
    document.body,
  );
}

const noopSubscribe = () => () => {};

/** Shorthand for <Dialog variant="sheet">. */
export function Sheet(props: Omit<Parameters<typeof Dialog>[0], "variant">) {
  return <Dialog {...props} variant="sheet" />;
}
