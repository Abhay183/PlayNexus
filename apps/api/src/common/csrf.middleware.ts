import { ForbiddenException, Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config";

/**
 * CSRF defence for cookie-authenticated requests: state-changing requests must
 * carry a custom header. Browsers cannot send custom headers cross-origin without
 * a CORS preflight, which our CORS policy only allows for the web origin.
 * Combined with SameSite=Lax cookies.
 */
@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    const safe = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
    if (!safe && req.headers[config.csrfHeader] !== "web") {
      throw new ForbiddenException("Missing client header");
    }
    next();
  }
}
