import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { ChangeUsernameDto, UpdateProfileDto } from "./users.dto";
import { UsersService } from "./users.service";

const upload = FileInterceptor("file", { limits: { fileSize: 512 * 1024, files: 1 } });

@Controller()
export class UsersController {
  constructor(private users: UsersService) {}

  @Get("users/search")
  @RequireAuth()
  search(@CurrentUser() u: AuthUser, @Query("q") q?: string) {
    return this.users.search(String(q ?? "").trim().slice(0, 30), u.id);
  }

  @Get("users/:username")
  profile(@Param("username") username: string, @CurrentUser() u?: AuthUser) {
    return this.users.publicProfile(String(username).slice(0, 30), u?.id);
  }

  @Get("me/dashboard")
  @RequireAuth()
  dashboard(@CurrentUser() u: AuthUser) { return this.users.dashboard(u.id); }

  @Patch("me/profile")
  @RequireAuth()
  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateProfileDto) { return this.users.updateProfile(u.id, dto); }

  @Patch("me/username")
  @RequireAuth()
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  username(@CurrentUser() u: AuthUser, @Body() dto: ChangeUsernameDto) { return this.users.changeUsername(u.id, dto.username); }

  @Post("me/avatar")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @UseInterceptors(upload)
  avatar(@CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) { return this.users.setAvatar(u.id, file); }

  @Delete("me/avatar")
  @RequireAuth()
  removeAvatar(@CurrentUser() u: AuthUser) { return this.users.removeAvatar(u.id); }
}
