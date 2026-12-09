import { fmtDate, type BatLeader, type BowlLeader, type Figure, type Score, type TeamTotal } from "@/lib/history-api";
import { MatchLink, PlayerLink, TableWrap, td, tdR, th, thR, TeamLink } from "./ui";

export function BatLeaderTable({ rows, label, metric = "runs" }: { rows: BatLeader[]; label: string; metric?: "runs" | "sixes" }) {
  if (!rows.length) return <p className="text-sm text-muted">No data.</p>;
  return (
    <TableWrap label={label}>
      <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Inns</th><th className={thR}>{metric === "sixes" ? "6s" : "Runs"}</th><th className={thR}>{metric === "sixes" ? "Runs" : "HS"}</th><th className={thR}>Avg</th><th className={thR}>SR</th><th className={thR}>50/100</th></tr></thead>
      <tbody>{rows.map((p, i) => (
        <tr key={p.playerId}>
          <td className={td}>{i + 1}</td><td className={td}><PlayerLink id={p.playerId} name={p.name} /></td><td className={tdR}>{p.innings}</td>
          <td className={tdR + " font-semibold"}>{metric === "sixes" ? p.sixes : p.runs}</td><td className={tdR}>{metric === "sixes" ? p.runs : p.highest}</td>
          <td className={tdR}>{p.average ?? "–"}</td><td className={tdR}>{p.strikeRate ?? "–"}</td><td className={tdR}>{p.fifties}/{p.hundreds}</td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}

export function BowlLeaderTable({ rows, label }: { rows: BowlLeader[]; label: string }) {
  if (!rows.length) return <p className="text-sm text-muted">No data.</p>;
  return (
    <TableWrap label={label}>
      <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Inns</th><th className={thR}>Overs</th><th className={thR}>Wkts</th><th className={thR}>Best</th><th className={thR}>Avg</th><th className={thR}>Econ</th></tr></thead>
      <tbody>{rows.map((p, i) => (
        <tr key={p.playerId}>
          <td className={td}>{i + 1}</td><td className={td}><PlayerLink id={p.playerId} name={p.name} /></td><td className={tdR}>{p.innings}</td><td className={tdR}>{p.overs}</td>
          <td className={tdR + " font-semibold"}>{p.wickets}</td><td className={tdR}>{p.best}</td><td className={tdR}>{p.average ?? "–"}</td><td className={tdR}>{p.economy ?? "–"}</td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}

export function FiguresTable({ rows, label }: { rows: Figure[]; label: string }) {
  if (!rows.length) return <p className="text-sm text-muted">No data.</p>;
  return (
    <TableWrap label={label}>
      <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Figures</th><th className={thR}>Overs</th><th className={th}>Team</th><th className={th}>Against</th><th className={th}>Match</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={`${r.playerId}-${r.matchId}-${i}`}>
          <td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td><td className={tdR + " font-semibold"}>{r.wickets}/{r.runs}</td><td className={tdR}>{r.overs}</td>
          <td className={td}><TeamLink name={r.team} /></td><td className={td}><TeamLink name={r.opponent} /></td><td className={td}><MatchLink id={r.matchId}>{fmtDate(r.date)}</MatchLink></td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}

export function ScoresTable({ rows, label, metric = "runs" }: { rows: Score[]; label: string; metric?: "runs" | "sixes" }) {
  if (!rows.length) return <p className="text-sm text-muted">No data.</p>;
  return (
    <TableWrap label={label}>
      <thead><tr><th className={th}>#</th><th className={th}>Player</th>{metric === "sixes" && <th className={thR}>6s</th>}<th className={thR}>Score</th><th className={thR}>Balls</th><th className={th}>Team</th><th className={th}>Against</th><th className={th}>Match</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={`${r.playerId}-${r.matchId}-${i}`}>
          <td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td>{metric === "sixes" && <td className={tdR + " font-semibold"}>{r.sixes}</td>}
          <td className={tdR + (metric === "runs" ? " font-semibold" : "")}>{r.runs}{r.notOut ? "*" : ""}</td><td className={tdR}>{r.balls}</td>
          <td className={td}><TeamLink name={r.team} /></td><td className={td}><TeamLink name={r.opponent} /></td><td className={td}><MatchLink id={r.matchId}>{fmtDate(r.date)}</MatchLink></td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}

export function TotalsTable({ rows, label }: { rows: TeamTotal[]; label: string }) {
  if (!rows.length) return <p className="text-sm text-muted">No data.</p>;
  return (
    <TableWrap label={label}>
      <thead><tr><th className={th}>#</th><th className={th}>Team</th><th className={thR}>Total</th><th className={thR}>Overs</th><th className={th}>Against</th><th className={th}>Match</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={`${r.matchId}-${r.innings}`}>
          <td className={td}>{i + 1}</td><td className={td}><TeamLink name={r.team} /></td><td className={tdR + " font-semibold"}>{r.runs}/{r.wickets}</td><td className={tdR}>{r.overs}</td>
          <td className={td}><TeamLink name={r.opponent} /></td><td className={td}><MatchLink id={r.matchId}>{r.season} · {fmtDate(r.date)}</MatchLink></td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}
