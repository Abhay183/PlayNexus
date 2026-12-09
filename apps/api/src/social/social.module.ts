import { Module } from "@nestjs/common";
import { MultiplayerModule } from "../multiplayer/multiplayer.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { MessagesService } from "./messages.service";
import { SocialController } from "./social.controller";
import { SocialService } from "./social.service";

@Module({ imports: [MultiplayerModule, NotificationsModule], controllers: [SocialController], providers: [SocialService, MessagesService], exports: [SocialService] })
export class SocialModule {}
