"use client";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface ConfirmOptions { title: string; body: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean }

/**
 * Promise-based confirm dialog that replaces window.confirm (styled, focus-trapped, Esc cancels).
 *   const [confirmUi, confirm] = useConfirm();
 *   if (await confirm({ title: "Remove friend?", confirmLabel: "Remove", danger: true })) …
 *   return <>{confirmUi}…</>
 */
export function useConfirm(): [ReactNode, (o: ConfirmOptions) => Promise<boolean>] {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => { resolver.current?.(false); resolver.current = resolve; setOpts(o); }), []);
  const close = (v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null); };
  const ui = (
    <Dialog
      open={!!opts} onClose={() => close(false)} title={opts?.title ?? ""}
      footer={opts && (
        <>
          <Button variant="ghost" onClick={() => close(false)}>{opts.cancelLabel ?? "Cancel"}</Button>
          <Button variant={opts.danger ? "danger" : "primary"} onClick={() => close(true)}>{opts.confirmLabel}</Button>
        </>
      )}
    >
      {opts?.body && <div className="text-sm text-muted">{opts.body}</div>}
    </Dialog>
  );
  return [ui, ask];
}
