import { Controller, Get, Param, Query } from "@nestjs/common";
import { PublicCache } from "../common/http-cache";
import { CompareQueryDto, parseMatchId, parseName, parsePlayerId, parseSeason, PlayersQueryDto, TeamQueryDto } from "./history.dto";
import { HistoryService } from "./history.service";

/**
 * Public, read-only historical IPL data (Cricsheet, ODC-By 1.0). Separate from all PlayNexus gameplay.
 * Data only changes when an import runs, so responses are cacheable: Express adds a weak ETag (304 on
 * If-None-Match); browsers keep them 5 min, shared caches/CDN 1 h (then serve stale while refetching, up to a day).
 */
const Cache = () => PublicCache(3600, 86_400, 300);

@Controller("history")
export class HistoryController {
  constructor(private history: HistoryService) {}

  @Get("overview") @Cache()
  overview() { return this.history.overview(); }

  @Get("seasons/:season") @Cache()
  season(@Param("season") season: string) { return this.history.season(parseSeason(season)); }

  @Get("matches/:id") @Cache()
  match(@Param("id") id: string) { return this.history.match(parseMatchId(id)); }

  @Get("players") @Cache()
  players(@Query() q: PlayersQueryDto) { return this.history.players(q.q, q.page ?? 1, q.pageSize ?? 25, q.sort ?? "runs"); }

  @Get("players/:id") @Cache()
  player(@Param("id") id: string) { return this.history.player(parsePlayerId(id)); }

  @Get("compare") @Cache()
  compare(@Query() q: CompareQueryDto) { return this.history.compare(q.a, q.b); }

  @Get("teams") @Cache()
  teams() { return this.history.teams(); }

  @Get("teams/:name") @Cache()
  team(@Param("name") name: string, @Query() q: TeamQueryDto) { return this.history.team(parseName(name), q.vs ? parseName(q.vs) : undefined); }

  @Get("venues") @Cache()
  venues() { return this.history.venues(); }

  @Get("records") @Cache()
  records() { return this.history.records(); }
}
