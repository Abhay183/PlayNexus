import { Transform, Type } from "class-transformer";
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from "class-validator";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

/**
 * Formats an admin can pick. DOUBLE_ELIMINATION exists in the schema but is intentionally
 * not offered: it isn't implemented (see docs in tournaments.service.ts).
 */
export const SUPPORTED_FORMATS = ["SINGLE_ELIMINATION", "ROUND_ROBIN"] as const;
export type SupportedFormat = (typeof SUPPORTED_FORMATS)[number];

/** Upper bounds per format: a round robin of n players is n(n-1)/2 games. */
export const MAX_PLAYERS: Record<SupportedFormat, number> = { SINGLE_ELIMINATION: 64, ROUND_ROBIN: 16 };

export class CreateTournamentDto {
  @Transform(trim) @IsString() @Length(3, 80) title: string;
  @Transform(trim) @IsString() @Length(10, 2000) description: string;
  @Transform(trim) @IsString() @Length(10, 4000) rules: string;
  @Matches(/^[a-z0-9-]{1,80}$/) gameSlug: string;
  @IsIn(SUPPORTED_FORMATS as unknown as string[], { message: "Format must be single elimination or round robin" }) format: SupportedFormat;
  @Type(() => Number) @IsInt() @Min(2) @Max(64) maxParticipants: number;
  @IsDateString() startsAt: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() registrationClosesAt?: string | null;
}

export class UpdateTournamentDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 80) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 2000) description?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 4000) rules?: string;
  @IsOptional() @Matches(/^[a-z0-9-]{1,80}$/) gameSlug?: string;
  @IsOptional() @IsIn(SUPPORTED_FORMATS as unknown as string[], { message: "Format must be single elimination or round robin" }) format?: SupportedFormat;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(64) maxParticipants?: number;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() registrationClosesAt?: string | null;
}
