import { Module } from "@nestjs/common";
import { MultiplayerModule } from "../multiplayer/multiplayer.module";
import { TournamentsController } from "./tournaments.controller";
import { TournamentsService } from "./tournaments.service";

@Module({ imports: [MultiplayerModule], controllers: [TournamentsController], providers: [TournamentsService] })
export class TournamentsModule {}
