import { applyDecorators, CallHandler, ExecutionContext, Injectable, NestInterceptor, UseInterceptors } from "@nestjs/common";
import type { Response } from "express";
import { tap, type Observable } from "rxjs";

/**
 * `Cache-Control` for anonymous, non-personalised GET endpoints, so a shared cache/CDN (e.g. Vercel's edge in
 * front of the API) can answer repeat requests without touching the database.
 *
 * - Set from an interceptor on SUCCESS only: errors (404/5xx) keep the default (uncached), so an outage or a
 *   typo'd URL is never pinned in a CDN. (`@Header()` would also be applied to error responses.)
 * - `maxAgeSec` (browser) defaults to 0: browsers revalidate (cheap with Express' ETag); shared caches keep a copy.
 *
 * NEVER use this on a route that reads `@CurrentUser()` or otherwise varies by cookie: shared caches key on the
 * URL only, so a personalised response would be served to other users.
 */
export function PublicCache(sMaxAgeSec: number, staleWhileRevalidateSec = sMaxAgeSec * 5, maxAgeSec = 0) {
  return applyDecorators(UseInterceptors(new PublicCacheInterceptor(`public, max-age=${maxAgeSec}, s-maxage=${sMaxAgeSec}, stale-while-revalidate=${staleWhileRevalidateSec}`)));
}

@Injectable()
export class PublicCacheInterceptor implements NestInterceptor {
  constructor(private readonly value: string) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = ctx.switchToHttp().getResponse<Response>();
    return next.handle().pipe(tap(() => { if (!res.headersSent) res.setHeader("Cache-Control", this.value); }));
  }
}
