"use client";
import Link from "next/link";
import { useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/format";

export interface TabItem<T extends string = string> { value: T; label: ReactNode; count?: number; href?: string }

/**
 * Underline tabs. Two modes:
 * - state tabs: pass value + onChange; renders role="tablist" with arrow-key navigation. Render the panel yourself
 *   with <TabPanel> (or any element with id = tabPanelId(baseId, value)).
 * - link tabs: give every item an href; renders a <nav> of links with aria-current (for URL-driven filters).
 */
export function Tabs<T extends string>({ items, value, onChange, label, className, id }: {
  items: TabItem<T>[]; value: T; onChange?: (v: T) => void; label: string; className?: string; id?: string;
}) {
  const auto = useId();
  const base = id ?? auto;
  const list = useRef<HTMLDivElement>(null);
  const tabClass = (on: boolean) => cn(
    "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors duration-150 pointer-coarse:h-10",
    on ? "bg-card text-fg shadow-[var(--shadow-card)] ring-1 ring-line" : "text-muted hover:text-fg",
  );
  const count = (n?: number) => n !== undefined && <span className="tabular-nums text-xs text-subtle">{n}</span>;

  if (items.every((t) => t.href)) {
    return (
      <nav aria-label={label} className={cn("no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg border border-line bg-bg-2 p-1", className)}>
        {items.map((t) => (
          <Link key={t.value} href={t.href!} className={tabClass(t.value === value)} aria-current={t.value === value ? "page" : undefined}>{t.label}{count(t.count)}</Link>
        ))}
      </nav>
    );
  }
  const move = (dir: number) => {
    const i = items.findIndex((t) => t.value === value);
    const next = items[(i + dir + items.length) % items.length];
    onChange?.(next.value);
    list.current?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className={cn("no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg border border-line bg-bg-2 p-1", className)}
      onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); move(1); } if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); } }}>
      {items.map((t) => {
        const on = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" data-value={t.value} id={`${base}-tab-${t.value}`} aria-selected={on} aria-controls={tabPanelId(base, t.value)}
            tabIndex={on ? 0 : -1} onClick={() => onChange?.(t.value)} className={tabClass(on)}>
            {t.label}{count(t.count)}
          </button>
        );
      })}
    </div>
  );
}

export const tabPanelId = (base: string, value: string) => `${base}-panel-${value}`;

export function TabPanel({ tabsId, value, children, className }: { tabsId: string; value: string; children: ReactNode; className?: string }) {
  return <div role="tabpanel" id={tabPanelId(tabsId, value)} aria-labelledby={`${tabsId}-tab-${value}`} className={className}>{children}</div>;
}
