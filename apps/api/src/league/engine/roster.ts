/**
 * Roster lookups (MIRRORED – see types.ts). A Roster is plain JSON (teams + players); this module
 * builds cached id → object indexes so engine code can look players up without module-level data.
 */
import type { Player, Roster, Team } from "./types";

export interface RosterIndex {
  roster: Roster;
  teamIds: string[];
  team(id: string): Team | undefined;
  player(id: string): Player | undefined;
  /** Squad in dataset order (order matters: AI selection breaks ties by it). */
  squad(teamId: string): Player[];
}

const cache = new WeakMap<Roster, RosterIndex>();

export function indexRoster(roster: Roster): RosterIndex {
  const hit = cache.get(roster);
  if (hit) return hit;
  const teams = new Map(roster.teams.map((t) => [t.id, t]));
  const players = new Map(roster.players.map((p) => [p.id, p]));
  const squads = new Map<string, Player[]>();
  for (const p of roster.players) {
    const s = squads.get(p.teamId);
    if (s) s.push(p);
    else squads.set(p.teamId, [p]);
  }
  const idx: RosterIndex = {
    roster,
    teamIds: roster.teams.map((t) => t.id),
    team: (id) => teams.get(id),
    player: (id) => players.get(id),
    squad: (teamId) => [...(squads.get(teamId) ?? [])],
  };
  cache.set(roster, idx);
  return idx;
}

/** Player by id; throws for an unknown id (a corrupt state or a roster that doesn't match the match). */
export function playerOf(roster: Roster, id: string): Player {
  const p = indexRoster(roster).player(id);
  if (!p) throw new Error(`Unknown player ${id}`);
  return p;
}

/** The given teams and their squads only (what a single match needs). */
export function subRoster(roster: Roster, teamIds: readonly string[]): Roster {
  const want = new Set(teamIds);
  return { teams: roster.teams.filter((t) => want.has(t.id)), players: roster.players.filter((p) => want.has(p.teamId)) };
}
