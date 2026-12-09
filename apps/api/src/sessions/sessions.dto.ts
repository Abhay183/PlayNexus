import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, Matches, Max, Min } from "class-validator";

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

  /** Replay log for games verified by re-playing the round on the server (see sessions/replays). */
  @IsOptional() @IsObject()
  proof?: Record<string, unknown>;
}
