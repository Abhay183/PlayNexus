import { BadRequestException } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";

export class PlayersQueryDto {
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(5) @Max(100) pageSize?: number;
  @IsOptional() @IsIn(["runs", "wickets", "matches", "name"]) sort?: "runs" | "wickets" | "matches" | "name";
}

const PLAYER_ID = /^[0-9a-f]{8}$/;

export class CompareQueryDto {
  @IsString() @Matches(PLAYER_ID) a!: string;
  @IsString() @Matches(PLAYER_ID) b!: string;
}

export class TeamQueryDto {
  @IsOptional() @IsString() @MaxLength(80) vs?: string;
}

export function parseSeason(v: string): number {
  const n = Number(v);
  if (!/^\d{4}$/.test(v) || n < 2000 || n > 2100) throw new BadRequestException("Invalid season");
  return n;
}
export function parseMatchId(v: string): number {
  if (!/^\d{1,9}$/.test(v)) throw new BadRequestException("Invalid match id");
  return Number(v);
}
export function parsePlayerId(v: string): string {
  if (!PLAYER_ID.test(v)) throw new BadRequestException("Invalid player id");
  return v;
}
export function parseName(v: string, what = "team"): string {
  if (typeof v !== "string" || !v.trim() || v.length > 200 || /[\u0000-\u001f]/.test(v)) throw new BadRequestException(`Invalid ${what}`);
  return v;
}
