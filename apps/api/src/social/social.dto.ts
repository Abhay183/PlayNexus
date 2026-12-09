import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString, Length, MaxLength } from "class-validator";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

export class ReportUserDto {
  @IsIn(["harassment", "cheating", "spam", "inappropriate_name", "inappropriate_avatar", "impersonation", "other"])
  reason: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) details?: string;
}

export class SendMessageDto {
  @Transform(trim) @IsString() @Length(1, 2000, { message: "Messages must be 1–2000 characters" }) body: string;
}

export class InviteDto {
  @IsString() @Length(3, 20) username: string;
}
