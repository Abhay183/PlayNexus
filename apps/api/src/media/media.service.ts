import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const MAX_BYTES = 512 * 1024;

/** Detects image type from magic bytes – the client-supplied mimetype is never trusted. */
export function sniffImage(buf: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

@Injectable()
export class MediaService {
  constructor(private prisma: PrismaService) {}

  async store(file: Express.Multer.File | undefined, kind: "avatar" | "thumbnail" | "banner", ownerId: string | null) {
    if (!file?.buffer?.length) throw new BadRequestException("No file uploaded");
    if (file.size > MAX_BYTES) throw new BadRequestException("Image must be 512 KB or smaller");
    const mime = sniffImage(file.buffer);
    if (!mime) throw new BadRequestException("Only PNG, JPEG or WebP images are allowed");
    const row = await this.prisma.mediaFile.create({ data: { kind, mime, size: file.size, data: new Uint8Array(file.buffer), ownerId } });
    return { id: row.id, url: `/api/media/${row.id}` };
  }

  async get(id: string) {
    const row = await this.prisma.mediaFile.findUnique({ where: { id } });
    if (!row) throw new NotFoundException();
    return row;
  }

  async remove(id: string) {
    await this.prisma.mediaFile.deleteMany({ where: { id } });
  }
}
