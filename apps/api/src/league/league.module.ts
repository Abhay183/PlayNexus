import { Module } from "@nestjs/common";
import { LeagueAdminController } from "./league-admin.controller";
import { LeagueController } from "./league.controller";
import { LeagueDatasetService } from "./league-dataset.service";
import { LeagueService } from "./league.service";
import { LeagueTournamentService } from "./league-tournament.service";

@Module({ controllers: [LeagueController, LeagueAdminController], providers: [LeagueService, LeagueDatasetService, LeagueTournamentService], exports: [LeagueDatasetService] })
export class LeagueModule {}
