import { Controller, Get, Param, Res } from "@nestjs/common";
import type { Response } from "express";
import { MediaService } from "./media.service";

@Controller("media")
export class MediaController {
  constructor(private media: MediaService) {}

  @Get(":id")
  async get(@Param("id") id: string, @Res() res: Response) {
    if (!/^[a-z0-9]{10,40}$/.test(id)) return res.status(404).end();
    const file = await this.media.get(id);
    res.setHeader("Content-Type", file.mime);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.end(Buffer.from(file.data));
  }
}
