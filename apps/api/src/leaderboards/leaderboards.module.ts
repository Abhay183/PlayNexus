import { Global, Module } from "@nestjs/common";
import { LeaderboardsController } from "./leaderboards.controller";
import { LeaderboardsService } from "./leaderboards.service";

@Global()
@Module({ controllers: [LeaderboardsController], providers: [LeaderboardsService], exports: [LeaderboardsService] })
export class LeaderboardsModule {}
