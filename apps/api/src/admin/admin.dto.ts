import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from "class-validator";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

export class UpdateGameDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 80) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 160) shortDescription?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 5000) description?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 5000) instructions?: string;
  @IsOptional() @IsIn(["DRAFT", "ACTIVE", "INACTIVE"]) status?: "DRAFT" | "ACTIVE" | "INACTIVE";
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @IsIn(["EASY", "NORMAL", "HARD"]) difficulty?: "EASY" | "NORMAL" | "HARD";
  @IsOptional() @Matches(/^#[0-9a-fA-F]{6}$/) accentColor?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) @Max(100000) maxScorePerSecond?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000_000) maxScore?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3600) minSessionSec?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @Matches(/^[a-z0-9-]{1,40}$/, { each: true }) categorySlugs?: string[];
}

export class UpdateCategoryDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 40) name?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(5, 300) description?: string;
  @IsOptional() @Matches(/^[a-z0-9-]{2,40}$/) icon?: string;
}

export class UserStatusDto {
  @IsIn(["ACTIVE", "SUSPENDED", "BANNED"]) status: "ACTIVE" | "SUSPENDED" | "BANNED";
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) reason?: string;
}

export class UserRoleDto {
  @IsIn(["USER", "SUPPORT", "MODERATOR", "ADMIN", "SUPER_ADMIN"]) role: "USER" | "SUPPORT" | "MODERATOR" | "ADMIN" | "SUPER_ADMIN";
}

export class ReportUpdateDto {
  @IsIn(["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"]) status: "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) resolution?: string;
}

export class AnnouncementDto {
  @Transform(trim) @IsString() @Length(3, 120) title: string;
  @Transform(trim) @IsString() @Length(3, 2000) body: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class AnnouncementPatchDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 120) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(3, 2000) body?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
