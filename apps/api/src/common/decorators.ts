import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Permission } from "./permissions";
import type { AuthUser } from "./types";

export const AUTH_KEY = "pn:auth";
export const PERM_KEY = "pn:perm";

/** Route requires a logged-in, active user. */
export const RequireAuth = () => SetMetadata(AUTH_KEY, true);
/** Route requires the given permission (implies RequireAuth). */
export const RequirePermission = (p: Permission) => SetMetadata(PERM_KEY, p);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
