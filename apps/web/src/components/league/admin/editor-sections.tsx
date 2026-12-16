"use client";
/** Draft editor sections: league + award names, teams, squads. Pure controlled inputs over a LeagueDataset. */
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  BOWL_TYPES, DATASET_LIMITS, HANDS, RATING_KEYS, ROLES, slugify, surnameOf,
  type BowlType, type CapAward, type Hand, type LeagueDataset, type Player, type Role, type Team,
} from "@/league/engine";
import { Field, Input, Select } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Crest, contrast } from "@/components/league/team";
import { CapIcon, capInk } from "@/components/league/cap";
import { cn } from "@/lib/format";

export type SetData = (fn: (d: LeagueDataset) => LeagueDataset) => void;

const HEX = /^#[0-9a-f]{6}$/i;
const CARD = "#1b1b1b";
const cell = "h-9 rounded-md border border-line bg-bg-2 px-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-70";

/* ------------------------------ colour input ------------------------------ */

export function ColourInput({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-fg/90">{label}</label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={HEX.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-line bg-bg-2 p-1 disabled:cursor-not-allowed" />
        <Input id={id} value={value} maxLength={7} onChange={(e) => onChange(e.target.value.trim())} className={cn("h-10 font-mono", !HEX.test(value) && "border-danger")} spellCheck={false} />
      </div>
    </div>
  );
}

/* ------------------------------ league + awards ------------------------------ */

export function LeagueSection({ data, set }: { data: LeagueDataset; set: SetData }) {
  const lg = (patch: Partial<LeagueDataset["league"]>) => set((d) => ({ ...d, league: { ...d.league, ...patch } }));
  const aw = <K extends keyof LeagueDataset["awards"]>(k: K, patch: Partial<LeagueDataset["awards"][K]>) => set((d) => ({ ...d, awards: { ...d.awards, [k]: { ...d.awards[k], ...patch } } }));
  const cap = (k: "runLeader" | "wicketLeader", title: string, a: CapAward) => (
    <div id={`sec-awards-${k}`} className="rounded-md border border-line bg-bg-2 p-3">
      <div className="mb-2 flex items-center gap-2"><CapIcon colour={a.colour} size={36} /><span className="text-sm font-semibold" style={{ color: capInk(a.colour) }}>{a.name || title}</span></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`${title} – name`} htmlFor={`aw-${k}-name`} hint={k === "runLeader" ? "Most runs in the season" : "Most wickets in the season"}><Input id={`aw-${k}-name`} value={a.name} maxLength={40} onChange={(e) => aw(k, { name: e.target.value })} /></Field>
        <ColourInput id={`aw-${k}-colour`} label={`${title} – cap colour`} value={a.colour} onChange={(v) => aw(k, { colour: v })} />
      </div>
    </div>
  );
  return (
    <div className="space-y-5">
      <div id="sec-league" className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="League name" htmlFor="lg-name"><Input id="lg-name" value={data.league.name} maxLength={60} onChange={(e) => lg({ name: e.target.value })} /></Field>
        <Field label="Short name" htmlFor="lg-short" hint="2–8 characters, e.g. NPL"><Input id="lg-short" value={data.league.shortName} maxLength={8} onChange={(e) => lg({ shortName: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Tagline" htmlFor="lg-tag" hint="Optional, up to 140 characters"><Input id="lg-tag" value={data.league.tagline} maxLength={140} onChange={(e) => lg({ tagline: e.target.value })} /></Field></div>
      </div>
      <div>
        <h3 className="mb-2 font-display text-base font-bold">Season awards</h3>
        <div className="grid gap-3 xl:grid-cols-2">
          {cap("runLeader", "Run leader cap", data.awards.runLeader)}
          {cap("wicketLeader", "Wicket leader cap", data.awards.wicketLeader)}
        </div>
        <div id="sec-awards" className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="MVP award name" htmlFor="aw-mvp" hint="Most MVP points"><Input id="aw-mvp" value={data.awards.mvp.name} maxLength={40} onChange={(e) => aw("mvp", { name: e.target.value })} /></Field>
          <Field label="Emerging player award name" htmlFor="aw-em" hint="Best MVP points aged 23 or under"><Input id="aw-em" value={data.awards.emerging.name} maxLength={40} onChange={(e) => aw("emerging", { name: e.target.value })} /></Field>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ teams ------------------------------ */

function uniqueId(base: string, taken: Set<string>) {
  const b = (base || "item").slice(0, 40);
  if (!taken.has(b)) return b;
  for (let i = 2; ; i++) if (!taken.has(`${b}-${i}`)) return `${b}-${i}`;
}

export function TeamsSection({ data, set, originalTeamIds, readOnly }: { data: LeagueDataset; set: SetData; originalTeamIds: Set<string>; readOnly: boolean }) {
  const [copyFrom, setCopyFrom] = useState("");
  const setTeam = (i: number, patch: Partial<Team>) => set((d) => {
    const old = d.teams[i];
    const teams = d.teams.map((t, k) => (k === i ? { ...t, ...patch, colors: { ...t.colors, ...(patch.colors ?? {}) } } : t));
    // A new team's id can change: keep its players attached.
    const players = patch.id !== undefined && patch.id !== old.id ? d.players.map((p) => (p.teamId === old.id ? { ...p, teamId: patch.id! } : p)) : d.players;
    return { ...d, teams, players };
  });
  const remove = (i: number) => {
    const t = data.teams[i];
    const n = data.players.filter((p) => p.teamId === t.id).length;
    if (!window.confirm(`Remove ${t.name || t.id}${n ? ` and its ${n} player${n === 1 ? "" : "s"}` : ""} from this draft?`)) return;
    set((d) => ({ ...d, teams: d.teams.filter((_, k) => k !== i), players: d.players.filter((p) => p.teamId !== t.id) }));
  };
  const add = () => set((d) => {
    const taken = new Set([...d.teams.map((t) => t.id), ...d.players.map((p) => p.id)]);
    const id = uniqueId(`new-team-${d.teams.length + 1}`, taken);
    const team: Team = { id, name: "", short: "", city: "", colors: { primary: "#334155", secondary: "#1F2937", accent: "#805CFF" }, motto: "", ground: "", style: "" };
    let players = d.players;
    const src = d.players.filter((p) => p.teamId === copyFrom);
    if (src.length) {
      const pTaken = new Set(d.players.map((p) => p.id));
      const copies = src.map((p) => { const pid = uniqueId(`${id}-${slugify(p.short) || "player"}`, pTaken); pTaken.add(pid); return { ...p, id: pid, teamId: id, r: { ...p.r } }; });
      players = [...players, ...copies];
    }
    return { ...d, teams: [...d.teams, team], players };
  });

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Logos: crests are generated from team colours + monogram; logo upload isn&apos;t available yet. Ids of teams already in this version are fixed; new teams get an editable id.</p>
      {data.teams.map((t, i) => {
        const squad = data.players.filter((p) => p.teamId === t.id).length;
        const lowContrast = HEX.test(t.colors.primary) && HEX.test(t.colors.accent) && HEX.test(t.colors.secondary) && [t.colors.primary, t.colors.accent, t.colors.secondary].every((c) => contrast(c, CARD) < 3);
        return (
          <div key={i} id={`team-${i}`} className="scroll-mt-28 rounded-md border border-line bg-bg-2 p-3 sm:p-4">
            <div className="mb-3 flex items-center gap-3">
              <Crest team={t} size={52} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-lg font-semibold">{t.name || <span className="text-muted">Unnamed team</span>}</p>
                <p className="text-xs text-muted">{t.short || "–"} · {squad} player{squad === 1 ? "" : "s"} (needs {DATASET_LIMITS.minSquad}–{DATASET_LIMITS.maxSquad})</p>
              </div>
              {!readOnly && <Button size="sm" variant="danger" onClick={() => remove(i)} aria-label={`Remove ${t.name || t.id}`}><Trash2 size={14} /><span className="hidden sm:inline">Remove</span></Button>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Id" htmlFor={`t${i}-id`} hint={originalTeamIds.has(t.id) ? "Fixed" : "Lowercase slug"}><Input id={`t${i}-id`} value={t.id} maxLength={24} disabled={originalTeamIds.has(t.id)} onChange={(e) => setTeam(i, { id: e.target.value.toLowerCase() })} /></Field>
              <Field label="Name" htmlFor={`t${i}-name`}><Input id={`t${i}-name`} value={t.name} maxLength={40} onChange={(e) => setTeam(i, { name: e.target.value })} /></Field>
              <Field label="Short code" htmlFor={`t${i}-short`} hint="2–4 letters/digits"><Input id={`t${i}-short`} value={t.short} maxLength={4} onChange={(e) => setTeam(i, { short: e.target.value.toUpperCase() })} /></Field>
              <Field label="City" htmlFor={`t${i}-city`}><Input id={`t${i}-city`} value={t.city} maxLength={40} onChange={(e) => setTeam(i, { city: e.target.value })} /></Field>
              <ColourInput id={`t${i}-c1`} label="Primary colour" value={t.colors.primary} onChange={(v) => setTeam(i, { colors: { ...t.colors, primary: v } })} />
              <ColourInput id={`t${i}-c2`} label="Secondary colour" value={t.colors.secondary} onChange={(v) => setTeam(i, { colors: { ...t.colors, secondary: v } })} />
              <ColourInput id={`t${i}-c3`} label="Accent colour" value={t.colors.accent} onChange={(v) => setTeam(i, { colors: { ...t.colors, accent: v } })} />
              <Field label="Ground" htmlFor={`t${i}-ground`}><Input id={`t${i}-ground`} value={t.ground} maxLength={60} onChange={(e) => setTeam(i, { ground: e.target.value })} /></Field>
              <div className="sm:col-span-2"><Field label="Motto" htmlFor={`t${i}-motto`} hint="Optional"><Input id={`t${i}-motto`} value={t.motto} maxLength={80} onChange={(e) => setTeam(i, { motto: e.target.value })} /></Field></div>
              <div className="sm:col-span-2"><Field label="Description" htmlFor={`t${i}-style`} hint="Optional one-liner about the squad"><Input id={`t${i}-style`} value={t.style} maxLength={140} onChange={(e) => setTeam(i, { style: e.target.value })} /></Field></div>
            </div>
            {lowContrast && <p className="mt-2 text-xs text-warning">All three colours are very dark on the site&apos;s dark cards – names will fall back to white.</p>}
          </div>
        );
      })}
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-line p-3">
          <div className="min-w-48">
            <label htmlFor="copy-squad" className="mb-1 block text-xs text-muted">Start the new team&apos;s squad as a copy of</label>
            <Select id="copy-squad" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Empty squad</option>
              {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name || t.id}</option>)}
            </Select>
          </div>
          <Button variant="secondary" disabled={data.teams.length >= DATASET_LIMITS.maxTeams} onClick={add}><Plus size={16} /> Add team</Button>
          <span className="text-xs text-muted">{data.teams.length}/{DATASET_LIMITS.maxTeams} teams (min {DATASET_LIMITS.minTeams})</span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ squads ------------------------------ */

const ROLE_LABEL: Record<Role, string> = { BAT: "Batter", BOWL: "Bowler", AR: "All-rounder", WK: "Keeper" };
const RATING_LABEL: Record<string, string> = { tech: "Tech", power: "Power", skill: "Skill", control: "Ctrl", field: "Field" };

export function SquadsSection({ data, set, teamId, setTeamId, originalPlayerIds, readOnly }: {
  data: LeagueDataset; set: SetData; teamId: string; setTeamId: (id: string) => void; originalPlayerIds: Set<string>; readOnly: boolean;
}) {
  const team = data.teams.find((t) => t.id === teamId) ?? data.teams[0];
  const rows = data.players.map((p, gi) => ({ p, gi })).filter((x) => team && x.p.teamId === team.id);
  const setPlayer = (gi: number, patch: Partial<Player>) => set((d) => {
    const players = d.players.map((p, k) => {
      if (k !== gi) return p;
      const next = { ...p, ...patch, r: { ...p.r, ...(patch.r ?? {}) } };
      // New players get an id derived from their surname until it's saved.
      if (patch.name !== undefined && !originalPlayerIds.has(p.id)) {
        const taken = new Set(d.players.filter((_, j) => j !== k).map((q) => q.id));
        next.id = uniqueId(`${p.teamId}-${slugify(surnameOf(patch.name)) || "player"}`, taken);
      }
      return next;
    });
    return { ...d, players };
  });
  const remove = (gi: number) => {
    const p = data.players[gi];
    if (!window.confirm(`Remove ${p.name || p.id} from the squad?`)) return;
    set((d) => ({ ...d, players: d.players.filter((_, k) => k !== gi) }));
  };
  const add = () => team && set((d) => {
    const taken = new Set(d.players.map((p) => p.id));
    const p: Player = {
      id: uniqueId(`${team.id}-player`, taken), teamId: team.id, name: "", short: "", role: "BAT", bat: "R", bowl: "none", arm: "R",
      overseas: false, nation: "", age: 24, r: { tech: 50, power: 50, skill: 0, control: 0, field: 60 },
    };
    // Insert after the team's last player so the squad stays together.
    let at = -1;
    d.players.forEach((q, k) => { if (q.teamId === team.id) at = k; });
    const players = [...d.players];
    players.splice(at + 1 || players.length, 0, p);
    return { ...d, players };
  });
  const num = (v: string) => (v.trim() === "" ? 0 : Math.round(Number(v)));

  if (!team) return <p className="text-sm text-muted">Add a team first.</p>;
  const os = rows.filter((x) => x.p.overseas).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="squad-team" className="text-sm font-medium">Squad</label>
        <Select id="squad-team" value={team.id} onChange={(e) => setTeamId(e.target.value)} className="w-auto min-w-52">
          {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name || t.id} ({data.players.filter((p) => p.teamId === t.id).length})</option>)}
        </Select>
        <span className="text-xs text-muted">{rows.length} players · {os} overseas · XI needs ≥1 keeper, ≥5 bowling options, ≤4 overseas</span>
      </div>
      <div className="relative overflow-x-auto rounded-md border border-line">
        <table className="w-full min-w-[1180px] text-sm">
          <caption className="sr-only">Players of {team.name}</caption>
          <thead><tr className="border-b border-line bg-bg-2 text-left text-xs text-muted">
            <th className="p-2 font-medium">Name</th><th className="p-2 font-medium">Short</th><th className="p-2 font-medium">Role</th><th className="p-2 font-medium">Bat</th>
            <th className="p-2 font-medium">Bowling</th><th className="p-2 font-medium">Arm</th><th className="p-2 font-medium">Overseas</th><th className="p-2 font-medium">Nation</th>
            <th className="p-2 font-medium">Age</th>
            {RATING_KEYS.map((k) => <th key={k} className="p-2 font-medium">{RATING_LABEL[k]}</th>)}
            <th className="p-2 font-medium">Id</th><th className="p-2"><span className="sr-only">Remove</span></th>
          </tr></thead>
          <tbody>
            {rows.map(({ p, gi }, n) => {
              const lbl = (f: string) => `${p.name || `Player ${n + 1}`} – ${f}`;
              return (
                <tr key={gi} id={`player-${gi}`} className="scroll-mt-28 border-b border-line/50 last:border-0">
                  <td className="p-1.5"><input aria-label={lbl("name")} className={cn(cell, "w-44")} value={p.name} maxLength={40} onChange={(e) => setPlayer(gi, { name: e.target.value })} /></td>
                  <td className="p-1.5"><input aria-label={lbl("short name")} className={cn(cell, "w-28")} value={p.short} maxLength={24} placeholder={surnameOf(p.name)} onChange={(e) => setPlayer(gi, { short: e.target.value })} /></td>
                  <td className="p-1.5"><select aria-label={lbl("role")} className={cn(cell, "w-32")} value={p.role} onChange={(e) => setPlayer(gi, { role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></td>
                  <td className="p-1.5"><select aria-label={lbl("batting hand")} className={cn(cell, "w-14")} value={p.bat} onChange={(e) => setPlayer(gi, { bat: e.target.value as Hand })}>{HANDS.map((h) => <option key={h} value={h}>{h}</option>)}</select></td>
                  <td className="p-1.5"><select aria-label={lbl("bowling type")} className={cn(cell, "w-28")} value={p.bowl} onChange={(e) => setPlayer(gi, { bowl: e.target.value as BowlType })}>{BOWL_TYPES.map((b) => <option key={b} value={b}>{b}</option>)}</select></td>
                  <td className="p-1.5"><select aria-label={lbl("bowling arm")} className={cn(cell, "w-14")} value={p.arm || "R"} onChange={(e) => setPlayer(gi, { arm: e.target.value as Hand })}>{HANDS.map((h) => <option key={h} value={h}>{h}</option>)}</select></td>
                  <td className="p-1.5 text-center"><input type="checkbox" aria-label={lbl("overseas")} className="h-4 w-4 accent-[var(--color-accent)]" checked={p.overseas} onChange={(e) => setPlayer(gi, { overseas: e.target.checked })} /></td>
                  <td className="p-1.5"><input aria-label={lbl("nation")} className={cn(cell, "w-16 uppercase")} value={p.nation} maxLength={4} onChange={(e) => setPlayer(gi, { nation: e.target.value.toUpperCase() })} /></td>
                  <td className="p-1.5"><input type="number" aria-label={lbl("age")} className={cn(cell, "w-16")} min={DATASET_LIMITS.ageMin} max={DATASET_LIMITS.ageMax} value={p.age} onChange={(e) => setPlayer(gi, { age: num(e.target.value) })} /></td>
                  {RATING_KEYS.map((k) => (
                    <td key={k} className="p-1.5"><input type="number" aria-label={lbl(`${k} rating`)} className={cn(cell, "w-16")} min={0} max={100} value={p.r[k]} onChange={(e) => setPlayer(gi, { r: { ...p.r, [k]: num(e.target.value) } })} /></td>
                  ))}
                  <td className="p-1.5"><input aria-label={lbl("id")} className={cn(cell, "w-44 font-mono text-xs")} value={p.id} maxLength={48} disabled={originalPlayerIds.has(p.id)} onChange={(e) => setPlayer(gi, { id: e.target.value.toLowerCase() })} /></td>
                  <td className="p-1.5">{!readOnly && <Button size="sm" variant="ghost" onClick={() => remove(gi)} aria-label={`Remove ${p.name || p.id}`}><Trash2 size={14} /></Button>}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={16} className="p-4 text-center text-sm text-muted">No players in this squad yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {!readOnly && <Button variant="secondary" disabled={rows.length >= DATASET_LIMITS.maxSquad} onClick={add}><Plus size={16} /> Add player</Button>}
      <p className="text-xs text-muted">Ratings: tech/power/field 1–100; skill/control 1–100 for bowlers (0 allowed only for &ldquo;none&rdquo;). Short name is used in scorecards and commentary (defaults to the surname). Existing player ids are fixed because stored scorecards refer to them.</p>
    </div>
  );
}
