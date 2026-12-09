import { ArgumentsHost, Catch, ConflictException, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";

/**
 * 409 for a match action made against an older match state (stale `seq`, or lost a concurrent race).
 * The body carries the current match view so the client can resync without another request:
 *   { statusCode: 409, error: "Conflict", code: "STALE_SEQ", message, match }
 */
export class StaleMatchException extends ConflictException {
  constructor(message: string, match: unknown) {
    super({ statusCode: 409, error: "Conflict", code: "STALE_SEQ", message, match });
  }
}

/**
 * The global AllExceptionsFilter reduces every error to { statusCode, message, error }; this controller-scoped
 * filter (it only catches StaleMatchException) keeps the `code` and `match` fields of that one 409.
 */
@Catch(StaleMatchException)
export class StaleMatchFilter implements ExceptionFilter {
  catch(exception: StaleMatchException, host: ArgumentsHost) {
    if (host.getType() !== "http") return;
    host.switchToHttp().getResponse<Response>().status(409).json(exception.getResponse());
  }
}
