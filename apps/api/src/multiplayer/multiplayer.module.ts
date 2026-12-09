import { Module } from "@nestjs/common";
import { MultiplayerController } from "./multiplayer.controller";
import { MultiplayerGateway } from "./multiplayer.gateway";
import { RoomsService } from "./rooms.service";

@Module({ controllers: [MultiplayerController], providers: [RoomsService, MultiplayerGateway], exports: [RoomsService] })
export class MultiplayerModule {}
