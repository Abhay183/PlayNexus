import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/format";

/**
 * Dense data table. Scrolls horizontally inside its own box on narrow screens (never the page).
 * <Table><thead><tr><Th>…</Th></tr></thead><tbody><tr><Td>…</Td></tr></tbody></Table>
 * Use `numeric` on Th/Td for right-aligned tabular numbers.
 */
export function Table({ children, className, caption }: { children: ReactNode; className?: string; caption?: string }) {
  return (
    <div className={cn("relative overflow-x-auto rounded-[var(--radius-card)] border border-line bg-card", className)}>
      <table className="w-full border-collapse text-sm [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:hover]:bg-fg/[0.025]">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export function Th({ numeric, className, ...p }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <th scope="col" className={cn("whitespace-nowrap bg-bg-2 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-subtle", numeric && "text-right", className)} {...p} />;
}

export function Td({ numeric, className, ...p }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn("px-3 py-2.5 align-middle", numeric && "text-right tabular-nums", className)} {...p} />;
}
