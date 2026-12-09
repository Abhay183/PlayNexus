import { Transform, Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";

const toBool = ({ value }: { value: unknown }) => (value === "true" ? true : value === "false" ? false : value);

export const SORTS = ["popular", "trending", "newest", "rating", "az"] as const;
export type GameSort = (typeof SORTS)[number];

export class ListGamesQuery {
  @IsOptional() @IsString() @MaxLength(80) @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  q?: string;

  @IsOptional() @Matches(/^[a-z0-9-]{1,40}$/)
  category?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  multiplayer?: boolean;

  @IsOptional() @IsIn(["EASY", "NORMAL", "HARD"])
  difficulty?: "EASY" | "NORMAL" | "HARD";

  @IsOptional() @IsIn(SORTS)
  sort?: GameSort;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000)
  page?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48)
  pageSize?: number;
}

export class ReviewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5)
  rating: number;

  @IsOptional() @IsString() @MaxLength(1000)
  body?: string;
}

export class ReportDto {
  @IsIn(["broken", "inappropriate", "copyright", "cheating", "spam", "harassment", "other"])
  reason: string;

  @IsOptional() @IsString() @MaxLength(1000)
  details?: string;
}
