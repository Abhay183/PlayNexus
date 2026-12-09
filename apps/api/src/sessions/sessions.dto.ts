import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Matches, Max, Min } from "class-validator";

export class StartSessionDto {
  @Matches(/^[a-z0-9-]{1,80}$/)
  gameSlug: string;

  @IsOptional() @IsIn(["EASY", "NORMAL", "HARD"])
  difficulty?: "EASY" | "NORMAL" | "HARD";
}

export class FinishSessionDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000_000)
  score: number;

  @IsOptional() @IsBoolean()
  won?: boolean;
}
