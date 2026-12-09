import { Module } from "@nestjs/common";
import { HistoryAdminController } from "./history-admin.controller";
import { HistoryController } from "./history.controller";
import { HistoryService } from "./history.service";

/** Historical cricket data center (Cricsheet IPL). Isolated: no imports from / exports to gameplay modules. */
@Module({ controllers: [HistoryController, HistoryAdminController], providers: [HistoryService] })
export class CricketHistoryModule {}
