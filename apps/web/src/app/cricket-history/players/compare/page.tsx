import type { Metadata } from "next";
import { HistHeading, Monogram, NotImported, Panel, PlayerLink, SectionNav, TableWrap, td, tdR, th, thR } from "@/components/cricket-history/ui";
import { ComparePicker } from "@/components/cricket-history/compare-picker";
import { type Compare, type Overview, type PlayerCore } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare players" };
const ID = /^[0-9a-f]{8}$/;

type Row = [label: string, get: (p: PlayerCore) => string | number | null, better?: "high" | "low"];
const ROWS: Row[] = [
  ["Matches", (p) => p.career.matches],
  ["Runs", (p) => p.career.batting?.runs ?? 0, "high"],
  ["Batting average", (p) => p.career.batting?.average ?? null, "high"],
  ["Strike rate", (p) => p.career.batting?.strikeRate ?? null, "high"],
  ["Highest score", (p) => p.career.batting?.highest ?? null],
  ["50s / 100s", (p) => (p.career.batting ? `${p.career.batting.fifties} / ${p.career.batting.hundreds}` : null)],
  ["Sixes", (p) => p.career.batting?.sixes ?? 0, "high"],
  ["Wickets", (p) => p.career.bowling?.wickets ?? 0, "high"],
  ["Bowling average", (p) => p.career.bowling?.average ?? null, "low"],
  ["Economy", (p) => p.career.bowling?.economy ?? null, "low"],
  ["Best figures", (p) => p.career.bowling?.best ?? null],
  ["Catches", (p) => p.career.fielding.catches, "high"],
  ["Player of the match", (p) => p.career.playerOfMatch, "high"],
];

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await searchParams;
  const a = sp.a && ID.test(sp.a) ? sp.a : undefined;
  const b = sp.b && ID.test(sp.b) ? sp.b : undefined;
  const [d, o] = await Promise.all([a && b ? histGet<Compare>(`/compare?a=${a}&b=${b}`) : Promise.resolve(null), histGet<Overview>("/overview")]);
  const one = !d && (a || b) ? await histGet<{ player: { id: string; name: string } }>(`/players/${a ?? b}`) : null;
  return (
    <>
      <SectionNav active="players" />
      <HistHeading title="Compare players" crumbs={[{ href: "/cricket-history", label: "IPL history" }, { href: "/cricket-history/players", label: "Players" }]} subtitle="Career figures side by side, computed from the Cricsheet data (super overs excluded)." />
      {!o?.imported ? <NotImported /> : (
        <div className="space-y-6">
          <Panel>
            <div className="grid gap-4 sm:grid-cols-2">
              <ComparePicker side="a" a={a} b={b} current={d?.players[0].player.name ?? (a ? one?.player.name : undefined)} />
              <ComparePicker side="b" a={a} b={b} current={d?.players[1].player.name ?? (b ? one?.player.name : undefined)} />
            </div>
            {!d && <p className="mt-3 text-sm text-muted">{one ? `Selected: ${one.player.name}. Now choose the other player.` : "Choose two players to compare."}</p>}
          </Panel>
          {d && (
            <Panel>
              <TableWrap label="Comparison">
                <thead><tr><th className={th}>Career</th>{d.players.map((p) => <th key={p.player.id} className={thR}><span className="inline-flex items-center gap-2 normal-case"><Monogram name={p.player.name} size={26} /><PlayerLink id={p.player.id} name={p.player.name} /></span></th>)}</tr></thead>
                <tbody>{ROWS.map(([label, get, better]) => {
                  const [x, y] = d.players.map(get);
                  const win = better && typeof x === "number" && typeof y === "number" && x !== y ? ((better === "high" ? x > y : x < y) ? 0 : 1) : -1;
                  return (
                    <tr key={label}><td className={td + " text-muted"}>{label}</td>{[x, y].map((v, i) => <td key={i} className={tdR + (win === i ? " font-bold text-fg" : "")}>{v ?? "–"}{win === i && <span className="sr-only"> (better)</span>}</td>)}</tr>
                  );
                })}</tbody>
              </TableWrap>
              <p className="mt-3 text-sm text-muted">In the data they played {d.sharedMatches.sameTeam} match{d.sharedMatches.sameTeam === 1 ? "" : "es"} together on the same side and {d.sharedMatches.opposingTeams} on opposing sides.</p>
            </Panel>
          )}
        </div>
      )}
    </>
  );
}
