import Link from "next/link";
import type { ReactNode } from "react";
import { Database, ExternalLink } from "lucide-react";
import { cn } from "@/lib/format";
import { EmptyState } from "@/components/ui/primitives";
import { fmtDate, histPath, type HistSource } from "@/lib/history-api";

/**
 * Shared building blocks for /cricket-history. No logos, photos or franchise colours: people and
 * teams get neutral monograms. Every table scrolls inside its own container, never the page.
 */

export function HistHeading({ eyebrow = "Historical data", title, subtitle, crumbs, action }: { eyebrow?: string; title: string; subtitle?: ReactNode; crumbs?: { href: string; label: string }[]; action?: ReactNode }) {
  return (
    <div className="mb-6 pt-6">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          {crumbs.map((c, i) => (
            <span key={c.href} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              <Link href={c.href} className="hover:text-fg">{c.label}</Link>
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-widest text-cyan">{eyebrow}</p>
          <h1 className="break-words font-display text-2xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          {subtitle && <div className="mt-2 max-w-3xl text-sm text-muted sm:text-base">{subtitle}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}

/** Neutral initials monogram (no photos, no franchise colours). */
export function Monogram({ name, size = 36, square = false }: { name: string; size?: number; square?: boolean }) {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  const initials = (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase();
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center border border-line bg-bg-2 font-display font-semibold text-muted", square ? "rounded-lg" : "rounded-full")} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </span>
  );
}

export function PlayerLink({ id, name, className }: { id: string | null | undefined; name: string; className?: string }) {
  if (!id) return <span className={className}>{name}</span>;
  return <Link href={histPath.player(id)} className={cn("font-medium text-fg hover:text-violet-soft hover:underline", className)}>{name}</Link>;
}
export function TeamLink({ name, className }: { name: string; className?: string }) {
  return <Link href={histPath.team(name)} className={cn("hover:text-violet-soft hover:underline", className)}>{name}</Link>;
}
export function MatchLink({ id, children, className }: { id: number; children: ReactNode; className?: string }) {
  return <Link href={histPath.match(id)} className={cn("text-violet-soft hover:underline", className)}>{children}</Link>;
}

export function Panel({ title, subtitle, children, className, action }: { title?: string; subtitle?: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border border-line bg-card/80 p-4 sm:p-5", className)}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            {title && <h2 className="font-display text-lg font-semibold">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Horizontal scroll lives here, inside the table's own container. */
export function TableWrap({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cn("relative max-w-full overflow-x-auto rounded-xl border border-line/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet/40", className)}>
      <table className="w-full min-w-max border-collapse text-sm">{children}</table>
    </div>
  );
}
export const th = "whitespace-nowrap border-b border-line bg-bg-2/70 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted";
export const thR = cn(th, "text-right");
export const td = "whitespace-nowrap border-b border-line/50 px-3 py-2";
export const tdR = cn(td, "text-right tabular-nums");

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-bg-2/60 px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-0.5 font-display text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

export function NotInSource({ what }: { what: string }) {
  return <span className="text-muted" title={`${what} is not part of the Cricsheet data`}>Not available in source data</span>;
}

export function NotImported() {
  return (
    <EmptyState mascot="sleep" title="Historical data hasn't been imported yet"
      description="An administrator needs to run the Cricsheet import (Admin → History data, or pnpm --filter api import:cricsheet). Nothing is shown until real data is available." />
  );
}

export function SectionNav({ active }: { active?: "hub" | "players" | "teams" | "venues" | "records" }) {
  const items = [
    { k: "hub", href: "/cricket-history", label: "Seasons" },
    { k: "players", href: "/cricket-history/players", label: "Players" },
    { k: "teams", href: "/cricket-history/teams", label: "Teams" },
    { k: "venues", href: "/cricket-history/venues", label: "Venues" },
    { k: "records", href: "/cricket-history/records", label: "Records" },
  ] as const;
  return (
    <nav aria-label="Historical data sections" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 pt-4 sm:mx-0 sm:px-0">
      {items.map((i) => (
        <Link key={i.k} href={i.href} aria-current={active === i.k ? "page" : undefined}
          className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", active === i.k ? "bg-violet/15 text-fg" : "text-muted hover:bg-white/5 hover:text-fg")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/** ODC-By attribution + non-affiliation notice. Rendered by the /cricket-history layout on every page. */
export function AttributionFooter({ source }: { source: HistSource | null }) {
  return (
    <footer className="mt-12 rounded-2xl border border-line bg-bg-2/60 p-4 text-xs leading-relaxed text-muted sm:p-5">
      <p className="flex items-start gap-2">
        <Database size={14} className="mt-0.5 shrink-0 text-cyan" aria-hidden />
        <span>
          Ball-by-ball data from{" "}
          <a href="https://cricsheet.org/" target="_blank" rel="noopener noreferrer" className="text-fg underline decoration-line underline-offset-2 hover:text-cyan">Cricsheet (cricsheet.org)<ExternalLink size={11} className="ml-0.5 inline" aria-hidden /></a>
          , licensed under{" "}
          <a href="https://opendatacommons.org/licenses/by/1-0/" target="_blank" rel="noopener noreferrer" className="text-fg underline decoration-line underline-offset-2 hover:text-cyan">ODC-By 1.0<ExternalLink size={11} className="ml-0.5 inline" aria-hidden /></a>
          . All statistics, tables and records on these pages are computed by PlayNexus from that data; anything the data does not contain is marked “Not available in source data”.
          {source?.importedAt && <> Last imported {fmtDate(source.importedAt)}{source.dataVersion ? ` (Cricsheet format ${source.dataVersion})` : ""}.</>}
        </span>
      </p>
      <p className="mt-2 pl-[22px]">
        PlayNexus is not affiliated with, endorsed by or connected to the Indian Premier League (IPL), the BCCI or any franchise. Team, tournament and award names
        (including “Orange Cap” and “Purple Cap”) belong to their respective owners and are used here only to describe historical facts. These pages are separate from PlayNexus games and do not affect XP, leaderboards or achievements.
      </p>
    </footer>
  );
}
