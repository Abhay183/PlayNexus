import type { Metadata } from "next";
import { HistHeading, Monogram, NotImported, Panel, SectionNav, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { type TeamsList } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;
export const metadata: Metadata = { title: "Teams" };

export default async function TeamsPage() {
  const d = await histGet<TeamsList>("/teams");
  return (
    <>
      <SectionNav active="teams" />
      <HistHeading title="Teams" crumbs={[{ href: "/cricket-history", label: "IPL history" }]} subtitle="One row per team name exactly as it appears in the data. Renamed franchises are listed under each name separately." />
      {!d?.imported || !d.teams.length ? <NotImported /> : (
        <Panel subtitle={d.groupingNote}>
          <TableWrap label="Teams">
            <thead><tr><th className={th}>Team</th><th className={th}>Seasons</th><th className={thR}>P</th><th className={thR}>W</th><th className={thR}>L</th><th className={thR}>T</th><th className={thR}>NR</th><th className={thR}>Win %</th><th className={thR}>Finals</th><th className={thR}>Titles</th><th className={th}>Also appears as</th></tr></thead>
            <tbody>{d.teams.map((t) => (
              <tr key={t.team}>
                <td className={td}><span className="flex items-center gap-2.5"><Monogram name={t.team} size={30} square /><TeamLink name={t.team} className="font-medium" /></span></td>
                <td className={td + " text-muted"}>{t.firstSeason === t.lastSeason ? t.firstSeason : `${t.firstSeason}–${t.lastSeason}`} ({t.seasons})</td>
                <td className={tdR}>{t.played}</td><td className={tdR}>{t.won}</td><td className={tdR}>{t.lost}</td><td className={tdR}>{t.tied}</td><td className={tdR}>{t.noResult}</td>
                <td className={tdR}>{t.won + t.lost ? ((t.won / (t.won + t.lost)) * 100).toFixed(1) : "–"}</td>
                <td className={tdR}>{t.finals}</td><td className={tdR + " font-semibold"}>{t.titles}</td>
                <td className={td}>{t.alsoAppearsAs.length ? t.alsoAppearsAs.map((n) => <TeamLink key={n} name={n} className="text-muted" />) : <span className="text-muted">–</span>}</td>
              </tr>
            ))}</tbody>
          </TableWrap>
          <p className="mt-3 text-xs text-muted">W/L exclude ties (decided by super over, counted under T) and no results. Win % = W / (W + L). Titles = finals won in the data.</p>
        </Panel>
      )}
    </>
  );
}
