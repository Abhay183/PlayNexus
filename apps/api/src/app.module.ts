import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { HttpThrottlerGuard } from "./common/http-throttler.guard";
import { AuthModule } from "./auth/auth.module";
import { AuditModule } from "./common/audit.service";
import { AuthGuard } from "./common/auth.guard";
import { config } from "./common/config";
import { CsrfMiddleware } from "./common/csrf.middleware";
import { AllExceptionsFilter } from "./common/http-exception.filter";
import { MailerModule } from "./common/mailer.service";
import { GamesModule } from "./games/games.module";
import { HealthController } from "./health.controller";
import { LeaderboardsModule } from "./leaderboards/leaderboards.module";
import { MediaModule } from "./media/media.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { PrismaModule } from "./prisma/prisma.service";
import { ProgressionModule } from "./progression/progression.module";
import { RealtimeModule } from "./realtime/realtime.service";
import { SessionsModule } from "./sessions/sessions.module";
import { UsersModule } from "./users/users.module";
import { CommunityModule } from "./community/community.controller";
import { MultiplayerModule } from "./multiplayer/multiplayer.module";
import { AdminModule } from "./admin/admin.module";
import { SocialModule } from "./social/social.module";
import { TournamentsModule } from "./tournaments/tournaments.module";
import { LeagueModule } from "./league/league.module";
import { CricketHistoryModule } from "./cricket-history/history.module";

@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
    JwtModule.register({ global: true, secret: config.jwtSecret, signOptions: { algorithm: "HS256" }, verifyOptions: { algorithms: ["HS256"] } }),
    ScheduleModule.forRoot(),
    PrismaModule, AuditModule, MailerModule, RealtimeModule, MediaModule, NotificationsModule, ProgressionModule, LeaderboardsModule,
    AuthModule, GamesModule, SessionsModule, UsersModule, CommunityModule, MultiplayerModule, AdminModule, SocialModule, TournamentsModule, LeagueModule, CricketHistoryModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: rate-limit first, then resolve the session.
    { provide: APP_GUARD, useClass: HttpThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes("*path");
  }
}
