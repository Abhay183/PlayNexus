import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";

/** Uniform error shape: { statusCode, message, error }. Never leaks stack traces. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== "http") return;
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message = typeof body === "string" ? body : (body as { message?: unknown }).message ?? exception.message;
      return res.status(status).json({ statusCode: status, message, error: HttpStatus[status] ?? "Error" });
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2002") return res.status(409).json({ statusCode: 409, message: "Already exists", error: "Conflict" });
      if (exception.code === "P2025") return res.status(404).json({ statusCode: 404, message: "Not found", error: "Not Found" });
    }
    this.log.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    return res.status(500).json({ statusCode: 500, message: "Something went wrong", error: "Internal Server Error" });
  }
}
