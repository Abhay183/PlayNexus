import { Type } from "class-transformer";
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested,
} from "class-validator";
import { COMPETITION_LIMITS, DIFFICULTIES as ENGINE_DIFFICULTIES, FIELD_PRESETS, FORMATS, MAX_OVERS, MIN_OVERS, PITCHES, RR_FINISHES, SEEDINGS, WEATHERS } from "./engine";

export const SEASON_LENGTHS = ["QUICK", "FULL"] as const;
export const DIFFICULTIES = ENGINE_DIFFICULTIES;

/** Points per result. `noResult` is optional (NPL has no rain, so it can't occur) and defaults to 1. */
export class PointsRuleDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(10) win: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10) tie: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10) loss: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10) noResult?: number;
}

export class ConditionsDto {
  @IsIn(PITCHES as unknown as string[]) pitch: (typeof PITCHES)[number];
  @IsIn(WEATHERS as unknown as string[]) weather: (typeof WEATHERS)[number];
  @IsBoolean() night: boolean;
}

export class CreateSeasonDto {
  /** Checked against the published dataset in the service. */
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Unknown team" }) @Length(2, 24, { message: "Unknown team" }) teamId: string;
  @Type(() => Number) @IsInt({ message: "Overs must be a whole number from 1 to 50" }) @Min(MIN_OVERS, { message: "Overs must be a whole number from 1 to 50" }) @Max(MAX_OVERS, { message: "Overs must be a whole number from 1 to 50" }) overs: number;
  @IsIn(SEASON_LENGTHS as unknown as string[]) length: (typeof SEASON_LENGTHS)[number];
  @IsIn(DIFFICULTIES as unknown as string[]) difficulty: (typeof DIFFICULTIES)[number];
  @IsOptional() @IsObject() @ValidateNested() @Type(() => PointsRuleDto) pointsRule?: PointsRuleDto;
  @IsOptional() @IsIn(["SUPER_OVER", "SHARED"]) tieRule?: "SUPER_OVER" | "SHARED";
  @IsOptional() @IsIn(["RANDOM", "FIXED"]) conditionsMode?: "RANDOM" | "FIXED";
  @IsOptional() @IsObject() @ValidateNested() @Type(() => ConditionsDto) conditions?: ConditionsDto;
}

/** Custom tournament. Name is sanitised and team ids / format rules are checked in the service (engine competition.ts). */
export class CreateTournamentDto {
  @IsString() @Length(1, 80) name: string;
  @IsIn(FORMATS as unknown as string[]) format: (typeof FORMATS)[number];
  @IsArray() @ArrayMinSize(COMPETITION_LIMITS.minTeams, { message: "Pick 3 to 12 teams" }) @ArrayMaxSize(COMPETITION_LIMITS.maxTeams, { message: "Pick 3 to 12 teams" }) @ArrayUnique({ message: "Each team can only be picked once" })
  @IsString({ each: true }) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { each: true, message: "Unknown team" }) @Length(2, 24, { each: true, message: "Unknown team" }) teamIds: string[];
  /** The one team the user controls (must be in teamIds). */
  @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Unknown team" }) @Length(2, 24, { message: "Unknown team" }) teamId: string;
  @IsIn(SEEDINGS as unknown as string[]) seeding: (typeof SEEDINGS)[number];
  @IsOptional() @Type(() => Number) @IsIn([1, 2]) rounds?: 1 | 2;
  @IsOptional() @IsIn(RR_FINISHES as unknown as string[]) finish?: (typeof RR_FINISHES)[number];
  @Type(() => Number) @IsInt({ message: "Overs must be a whole number from 1 to 50" }) @Min(MIN_OVERS, { message: "Overs must be a whole number from 1 to 50" }) @Max(MAX_OVERS, { message: "Overs must be a whole number from 1 to 50" }) overs: number;
  @IsIn(DIFFICULTIES as unknown as string[]) difficulty: (typeof DIFFICULTIES)[number];
  @IsOptional() @IsObject() @ValidateNested() @Type(() => PointsRuleDto) pointsRule?: PointsRuleDto;
  @IsOptional() @IsIn(["SUPER_OVER", "SHARED"]) tieRule?: "SUPER_OVER" | "SHARED";
  @IsOptional() @IsIn(["RANDOM", "FIXED"]) conditionsMode?: "RANDOM" | "FIXED";
  @IsOptional() @IsObject() @ValidateNested() @Type(() => ConditionsDto) conditions?: ConditionsDto;
}

/**
 * Idempotency fields accepted by every match action (all optional so older clients keep working):
 *  - seq: the match sequence number the client last saw (MatchView.seq); a mismatch is answered with 409 + the current match.
 *  - key: a client-generated idempotency key; a retry with the key of the last applied action returns that stored result.
 */
export class ActMetaDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) seq?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: "Invalid idempotency key" }) key?: string;
}

export class FieldDto extends ActMetaDto {
  @IsIn([...FIELD_PRESETS, "custom"]) preset: (typeof FIELD_PRESETS)[number] | "custom";
  /** Custom fields: the nine spots (the engine checks names, duplicates and the fielding restrictions). */
  @IsOptional() @IsArray() @ArrayMinSize(9) @ArrayMaxSize(9) @IsString({ each: true }) @Length(1, 32, { each: true }) spots?: string[];
}

export class TossDto extends ActMetaDto {
  @IsIn(["heads", "tails"]) call: "heads" | "tails";
}

export class DecideDto extends ActMetaDto {
  @IsIn(["bat", "bowl"]) choice: "bat" | "bowl";
}

export class XiDto extends ActMetaDto {
  @IsArray() @ArrayMinSize(11) @ArrayMaxSize(11) @IsString({ each: true }) @Length(1, 64, { each: true }) players: string[];
  @IsOptional() @IsString() @Length(1, 64) keeper?: string;
  @IsOptional() @IsString() @Length(1, 64) captain?: string;
  @IsOptional() @IsString() @Length(1, 64) viceCaptain?: string;
}

export class BowlerDto extends ActMetaDto {
  @IsString() @Length(1, 64) playerId: string;
}

/** Engine v5: answer to a pending REVIEW – take the review (true) or accept the on-field decision (false). */
export class ReviewDto extends ActMetaDto {
  @IsBoolean() take: boolean;
}

/** `input` is validated strictly by the engine (exact keys, types, ranges). */
export class BallDto extends ActMetaDto {
  @IsObject() input: Record<string, unknown>;
}

export class OverDto extends ActMetaDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @IsObject({ each: true }) inputs: Record<string, unknown>[];
}

/* ------------------------------ admin: datasets ------------------------------ */

export class CreateDraftDto {
  @IsOptional() @IsString() @Length(10, 40) fromId?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
}

/** Multipart text fields that accompany the optional `data` file. */
export class UpdateDraftDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class ImportDatasetDto {
  @IsIn(["json", "csv"]) format: "json" | "csv";
  @IsOptional() @IsString() @Length(2, 80) name?: string;
}
