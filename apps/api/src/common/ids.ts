import { BadRequestException } from "@nestjs/common";
import { USERNAME_RE } from "../auth/auth.dto";

const ID_RE = /^[a-z0-9]{10,40}$/;

/** Validates a cuid-style route param before it reaches the database. */
export function parseId(v: unknown): string {
  if (typeof v !== "string" || !ID_RE.test(v)) throw new BadRequestException("Invalid id");
  return v;
}

export function parseUsername(v: unknown): string {
  if (typeof v !== "string" || !USERNAME_RE.test(v)) throw new BadRequestException("Invalid username");
  return v;
}
