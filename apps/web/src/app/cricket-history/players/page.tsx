import type { Metadata } from "next";
import Link from "next/link";
import { cn } from "@/lib/format";
import { Pagination } from "@/components/ui/pagination";
import { HistHeading, Monogram, NotImported, Panel, PlayerLink, SectionNav, TableWrap, td, tdR, th, thR } from "@/components/cricket-history/ui";
import { PlayerSearch } from "@/components/cricket-history/player-search";
import { type PlayersPage } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Players" };
const SORTS = [{ k: "runs", label: "Runs" }, { k: "wickets", label: "Wickets" }, { k: "matches", label: "Matches" }, { k: "name", label: "Name" }] as const;

export default async function PlayersPageRoute({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; sort?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 60);
  const page = Math.min(1000, Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1));
  const sort = SORTS.find((s) => s.k === sp.sort)?.k ?? "runs";
  const qs = new URLSearchParams({ page: String(page), pageSize: "30", sort });
  if (q) qs.set("q", q);
  const d = await histGet<PlayersPage>(`/players?${qs}`);
  const href = (p: number, s: string = sort) => { const u = new URLSearchParams(); if (q) u.set("q", q); if (s !== "runs") u.set("sort", s); if (p > 1) u.set("page", String(p)); return `/cricket-history/players${u.size ? `?${u}` : ""}`; };
  return (
    <>
      <SectionNav active="players" />
      <HistHeading title="Players" crumbs={[{ href: "/cricket-history", label: "IPL history" }]} subtitle="Everyone who appeared in a match in the data. Names are as recorded by Cricsheet. Career figures exclude super overs." />
      {!d?.imported ? <NotImported /> : (
        <Panel>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="w-full max-w-md"><PlayerSearch initial={q} sort={sort === "runs" ? undefined : sort} /></div>
            <div className="flex flex-wrap items-center gap-1 text-sm" aria-label="Sort by">
              <span className="mr-1 text-muted">Sort:</span>
              {SORTS.map((s) => <Link key={s.k} href={href(1, s.k)} aria-current={sort === s.k ? "true" : undefined} className={cn("rounded-md px-2.5 py-1", sort === s.k ? "bg-violet/15 text-fg" : "text-muted hover:text-fg")}>{s.label}</Link>)}
            </div>
          </div>
          <p className="mb-3 text-sm text-muted">{d.total.toLocaleString("en")} player{d.total === 1 ? "" : "s"}{q ? ` matching “${q}”` : ""}</p>
          {d.items.length ? (
            <TableWrap label="Players">
              <thead><tr><th className={th}>Player</th><th className={thR}>Matches</th><th className={thR}>Runs</th><th className={thR}>Wickets</th><th className={th}>Seasons</th><th className={th}>Teams (names as in data)</th></tr></thead>
              <tbody>{d.items.map((p) => (
                <tr key={p.playerId}>
                  <td className={td}><span className="flex items-center gap-2.5"><Monogram name={p.name} size={30} /><PlayerLink id={p.playerId} name={p.name} /></span></td>
                  <td className={tdR}>{p.matches}</td><td className={tdR}>{p.runs}</td><td className={tdR}>{p.wickets}</td>
                  <td className={td + " text-muted"}>{p.firstSeason ? (p.firstSeason === p.lastSeason ? p.firstSeason : `${p.firstSeason}–${p.lastSeason}`) : "–"}</td>
                  <td className={td + " max-w-[360px] truncate text-muted"} title={p.teams.join(", ")}>{p.teams.join(", ")}</td>
                </tr>
              ))}</tbody>
            </TableWrap>
          ) : <p className="py-6 text-center text-muted">No players match that search.</p>}
          <Pagination page={d.page} totalPages={d.totalPages} hrefFor={(p) => href(p)} />
        </Panel>
      )}
    </>
  );
}
