import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AuditService {
  private readonly log = new Logger("Audit");
  constructor(private prisma: PrismaService) {}

  async record(actorId: string | null, action: string, entity: string, entityId?: string | null, metadata?: Prisma.InputJsonValue, ip?: string) {
    try {
      await this.prisma.auditLog.create({ data: { actorId, action, entity, entityId: entityId ?? null, metadata, ip } });
    } catch (e) {
      // Audit failures must never break the user action, but they must be visible.
      this.log.error(`Failed to write audit log ${action} ${entity}:${entityId}`, e as Error);
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
