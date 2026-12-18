import { Body, Controller, Delete, Get, Param, Post, Query, UseFilters } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, RequireAuth } from "../common/decorators";
import { parseId } from "../common/ids";
import type { AuthUser } from "../common/types";
import { parseBatInput, parseBowlInput, type MatchAction } from "./engine";
import { ActMetaDto, BallDto, BowlerDto, CreateSeasonDto, CreateTournamentDto, DecideDto, FieldDto, OverDto, ReviewDto, TossDto, XiDto } from "./league.dto";
import { LeagueDatasetService } from "./league-dataset.service";
import { LeagueService } from "./league.service";
import { LeagueTournamentService } from "./league-tournament.service";
import { StaleMatchFilter } from "./stale-match";

/** Idempotency fields of a match action (see ActMetaDto). */
const meta = (dto: ActMetaDto) => ({ seq: dto.seq, key: dto.key });

/**
 * Nexus Premier League – single-player T20 franchise league.
 * Everything except /league/meta requires login; users only ever see their own seasons (404 otherwise).
 */
@Controller("league")
@UseFilters(StaleMatchFilter)
export class LeagueController {
  constructor(private league: LeagueService, private datasets: LeagueDatasetService, private tournaments: LeagueTournamentService) {}

  @Get("meta")
  meta() { return this.league.meta(); }

  /** Public: a dataset version that has been published (seasons reference these; immutable). Drafts are never served here. */
  @Get("datasets/:id")
  async dataset(@Param("id") id: string) {
    const d = await this.datasets.byId(parseId(id));
    return { id: d.id, name: d.name, version: d.version, status: d.status, publishedAt: d.publishedAt, data: d.data };
  }

  @Get("history")
  @RequireAuth()
  history(@CurrentUser() u: AuthUser) { return this.league.history(u.id); }

  @Get("seasons")
  @RequireAuth()
  list(@CurrentUser() u: AuthUser) { return this.league.listSeasons(u.id); }

  @Post("seasons")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateSeasonDto) { return this.league.createSeason(u.id, dto); }

  @Get("seasons/:id")
  @RequireAuth()
  season(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.league.getSeason(u.id, parseId(id)); }

  @Get("seasons/:id/stats")
  @RequireAuth()
  stats(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.league.seasonStats(u.id, parseId(id)); }

  @Post("seasons/:id/advance")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  advance(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.league.advance(u.id, parseId(id)); }

  @Post("seasons/:id/abandon")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  abandon(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.league.abandon(u.id, parseId(id)); }

  /* ---------------- custom tournaments (own only; matches use the /matches endpoints) ---------------- */

  @Get("tournaments")
  @RequireAuth()
  tournamentList(@CurrentUser() u: AuthUser) { return this.tournaments.list(u.id); }

  @Post("tournaments")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  tournamentCreate(@CurrentUser() u: AuthUser, @Body() dto: CreateTournamentDto) { return this.tournaments.create(u.id, dto); }

  @Get("tournaments/:id")
  @RequireAuth()
  tournament(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.tournaments.get(u.id, parseId(id)); }

  @Get("tournaments/:id/stats")
  @RequireAuth()
  tournamentStats(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.tournaments.stats(u.id, parseId(id)); }

  @Post("tournaments/:id/advance")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  tournamentAdvance(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.tournaments.advance(u.id, parseId(id)); }

  @Post("tournaments/:id/abandon")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  tournamentAbandon(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.tournaments.abandon(u.id, parseId(id)); }

  @Delete("tournaments/:id")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  tournamentDelete(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.tournaments.remove(u.id, parseId(id)); }

  /** `?include=dataset` also returns the season's (immutable) dataset version, so the match page needs one request. */
  @Get("matches/:id")
  @RequireAuth()
  match(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("include") include?: string) {
    return this.league.getMatch(u.id, parseId(id), include === "dataset");
  }

  @Post("matches/:id/toss")
  @RequireAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  toss(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: TossDto) {
    return this.league.act(u.id, parseId(id), () => [{ type: "TOSS", call: dto.call }], meta(dto));
  }

  @Post("matches/:id/decide")
  @RequireAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: DecideDto) {
    return this.league.act(u.id, parseId(id), () => [{ type: "DECIDE", choice: dto.choice }], meta(dto));
  }

  @Post("matches/:id/xi")
  @RequireAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  xi(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: XiDto) {
    return this.league.act(u.id, parseId(id), () => {
      const a: MatchAction = { type: "XI", players: dto.players };
      if (dto.keeper) a.keeper = dto.keeper;
      if (dto.captain) a.captain = dto.captain;
      if (dto.viceCaptain) a.viceCaptain = dto.viceCaptain;
      return [a];
    }, meta(dto));
  }

  /** Engine v3: the user's field setting while their side bowls (validated by the engine; restrictions clamp it). */
  @Post("matches/:id/field")
  @RequireAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  field(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: FieldDto) {
    return this.league.act(u.id, parseId(id), () => [dto.preset === "custom" ? { type: "FIELD", preset: "custom", spots: dto.spots ?? [] } : { type: "FIELD", preset: dto.preset }], meta(dto));
  }

  @Post("matches/:id/bowler")
  @RequireAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  bowler(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: BowlerDto) {
    return this.league.act(u.id, parseId(id), () => [{ type: "BOWLER", playerId: dto.playerId }], meta(dto));
  }

  /** One ball: `input` is a BatInput when batting, a BowlInput when bowling. */
  @Post("matches/:id/ball")
  @RequireAuth()
  @Throttle({ default: { limit: 70, ttl: 60_000 } })
  ball(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: BallDto) {
    return this.league.act(u.id, parseId(id), (st) => {
      const p = st.pending;
      if (p?.kind === "BAT") { const i = parseBatInput(dto.input); return i ? [{ type: "BAT", input: i }] : { error: "Invalid batting input" }; }
      if (p?.kind === "BOWL") { const i = parseBowlInput(dto.input); return i ? [{ type: "BOWL", input: i }] : { error: "Invalid bowling input" }; }
      if (p?.kind === "REVIEW") return { error: "Answer the review first (take it or accept the decision)" };
      return { error: "Not expecting a ball now" };
    }, meta(dto));
  }

  /**
   * Engine v5: take (true) or decline (false) the review offered after a decision against the user's side. Not a
   * ball – exempt from the per-ball interval; idempotent through seq / key like every action.
   */
  @Post("matches/:id/review")
  @RequireAuth()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  review(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: ReviewDto) {
    return this.league.act(u.id, parseId(id), (st) => (st.pending?.kind === "REVIEW" ? [{ type: "REVIEW", take: dto.take }] : { error: "There is no decision to review" }), meta(dto));
  }

  /** Up to the rest of the current over in one request (extra inputs past the over's end are ignored). */
  @Post("matches/:id/over")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  over(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: OverDto) {
    return this.league.act(u.id, parseId(id), (st) => LeagueService.overActions(st, dto.inputs), meta(dto));
  }

  @Post("matches/:id/simulate-innings")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  simInnings(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: ActMetaDto) {
    return this.league.act(u.id, parseId(id), () => [{ type: "SIM_INNINGS" }], meta(dto));
  }

  @Post("matches/:id/simulate-match")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  simMatch(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: ActMetaDto) {
    return this.league.act(u.id, parseId(id), () => [{ type: "SIM_MATCH" }], meta(dto));
  }
}
