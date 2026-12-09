import { Controller, Get, Module } from "@nestjs/common";
import { appCache } from "../common/cache";
import { PublicCache } from "../common/http-cache";
import { PrismaService } from "../prisma/prisma.service";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

/** Public read endpoint for active announcements (shown on the homepage). */
@Controller("announcements")
export class AnnouncementsController {
  constructor(private prisma: PrismaService) {}
  @Get() @PublicCache(60)
  active() {
    return appCache.wrap("announcements", 60_000, () =>
      this.prisma.announcement.findMany({ where: { active: true }, orderBy: { createdAt: "desc" }, take: 3, select: { id: true, title: true, body: true, createdAt: true } }));
  }
}

@Module({ controllers: [AdminController, AnnouncementsController], providers: [AdminService] })
export class AdminModule {}
