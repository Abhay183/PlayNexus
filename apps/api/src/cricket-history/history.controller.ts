import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { CompareQueryDto, parseMatchId, parseName, parsePlayerId, parseSeason, PlayersQueryDto, TeamQueryDto } from "./history.dto";
import { HistoryService } from "./history.service";

/**
 * Public, read-only historical IPL data (Cricsheet, ODC-By 1.0). Separate from all PlayNexus gameplay.
 * Data only changes when an import runs, so responses are cacheable: Express adds a weak ETag (304 on
 * If-None-Match) and we allow shared caches to keep them briefly.
 */
const CACHE = "public, max-age=120, stale-while-revalidate=600";

@Controller("history")
export class HistoryController {
  constructor(private history: HistoryService) {}

  @Get("overview") @Header("Cache-Control", CACHE)
  overview() { return this.history.overview(); }

  @Get("seasons/:season") @Header("Cache-Control", CACHE)
  season(@Param("season") season: string) { return this.history.season(parseSeason(season)); }

  @Get("matches/:id") @Header("Cache-Control", CACHE)
  match(@Param("id") id: string) { return this.history.match(parseMatchId(id)); }

  @Get("players") @Header("Cache-Control", CACHE)
  players(@Query() q: PlayersQueryDto) { return this.history.players(q.q, q.page ?? 1, q.pageSize ?? 25, q.sort ?? "runs"); }

  @Get("players/:id") @Header("Cache-Control", CACHE)
  player(@Param("id") id: string) { return this.history.player(parsePlayerId(id)); }

  @Get("compare") @Header("Cache-Control", CACHE)
  compare(@Query() q: CompareQueryDto) { return this.history.compare(q.a, q.b); }

  @Get("teams") @Header("Cache-Control", CACHE)
  teams() { return this.history.teams(); }

  @Get("teams/:name") @Header("Cache-Control", CACHE)
  team(@Param("name") name: string, @Query() q: TeamQueryDto) { return this.history.team(parseName(name), q.vs ? parseName(q.vs) : undefined); }

  @Get("venues") @Header("Cache-Control", CACHE)
  venues() { return this.history.venues(); }

  @Get("records") @Header("Cache-Control", CACHE)
  records() { return this.history.records(); }
}
