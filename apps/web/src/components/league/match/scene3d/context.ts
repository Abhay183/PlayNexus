/**
 * Builds the scene's MatchContext from engine state (pure) – the integration stage can call
 * `sceneContextFor(state, innings, event)` for every ball instead of assembling it by hand.
 */
import type { BallEvent, InningsState, MatchState, Player, Team } from "../../../../league/engine/types";
import { effectiveOut, fieldPositions } from "../../../../league/engine/field";
import { ballFielders } from "../../../../league/engine/match";
import { indexRoster } from "../../../../league/engine/roster";
import type { Kit, MatchContext, ScenePlayer, SceneTeams } from "./types";

export function kitOf(t: Team | undefined): Kit {
  return t ? { primary: t.colors.primary, secondary: t.colors.secondary, accent: t.colors.accent, short: t.short, name: t.name } : { primary: "#4338CA", secondary: "#CBD5E1", accent: "#22D3EE" };
}

const spinTypes = new Set(["off", "leg", "orthodox", "wrist"]);

function sp(p: Player | undefined, id: string): ScenePlayer {
  return p ? { id: p.id, name: p.name, short: p.short, hand: p.bat, role: p.role, bowl: p.bowl, arm: p.arm } : { id, name: id };
}

export function teamsFor(st: MatchState, inn: InningsState): SceneTeams {
  const idx = indexRoster(st.config.roster);
  return { batting: kitOf(idx.team(inn.battingTeam)), bowling: kitOf(idx.team(inn.bowlingTeam)) };
}

/**
 * Context for a ball of innings `inn`: from the event when given (who actually faced it), otherwise from
 * the innings' current striker / bowler (the next ball).
 */
export function sceneContextFor(st: MatchState, inn: InningsState, ev?: BallEvent | null): MatchContext | null {
  const idx = indexRoster(st.config.roster);
  const strikerId = ev ? ev.striker : inn.striker;
  const nonId = ev ? ev.nonStriker : inn.nonStriker;
  const pend = st.pending && (st.pending.kind === "BAT" || st.pending.kind === "BOWL") ? st.pending : null;
  const bowlerId = ev ? ev.bowler : inn.bowler ?? pend?.bowler ?? inn.lastOverBowler;
  const xi = st.xi[inn.bowlingTeam];
  if (!strikerId || !bowlerId || !xi) return null;
  const striker = idx.player(strikerId), bowler = idx.player(bowlerId);
  const preset = ev?.field ?? inn.field ?? "balanced";
  const custom = ev ? ev.fieldSpots : inn.fieldSpots;
  const over = ev ? ev.over : Math.floor(inn.legal / 6);
  const out = effectiveOut(preset, over, inn.maxOvers, inn.superOver > 0, custom);
  const lefty = striker?.bat === "L";
  const spots = fieldPositions(preset, out, lefty, custom);
  const fielderIds = xi.players.filter((id) => id !== bowlerId && id !== xi.keeper).slice(0, 9);
  // Engine v4 events: the fielders stand where the engine placed them for this ball (so the fielder it named for a
  // catch / save / drop is the one in that region). Right-hander coordinates → mirrored for a left-hander.
  const placed = ev && ev.fielding !== undefined ? ballFielders(st, inn.index, ev) : null;
  if (placed && placed.length) {
    return {
      striker: sp(striker, strikerId), nonStriker: sp(idx.player(nonId), nonId), bowler: sp(bowler, bowlerId), keeper: sp(idx.player(xi.keeper), xi.keeper),
      fielders: placed.slice(0, 9).map((f) => ({ ...sp(idx.player(f.playerId), f.playerId), spot: lefty ? { ...f.spot, x: -f.spot.x } : f.spot })),
      bowlerType: bowler && spinTypes.has(bowler.bowl) ? "spin" : "pace", handedness: lefty ? "L" : "R", field: preset, teams: teamsFor(st, inn),
      end: (over % 2) as 0 | 1, over,
    };
  }
  return {
    striker: sp(striker, strikerId),
    nonStriker: sp(idx.player(nonId), nonId),
    bowler: sp(bowler, bowlerId),
    keeper: sp(idx.player(xi.keeper), xi.keeper),
    fielders: fielderIds.map((id, i) => ({ ...sp(idx.player(id), id), spot: spots[i] })),
    bowlerType: bowler && spinTypes.has(bowler.bowl) ? "spin" : "pace",
    handedness: lefty ? "L" : "R",
    field: preset,
    teams: teamsFor(st, inn),
    end: (over % 2) as 0 | 1,
    over,
  };
}
