import { Transform } from "class-transformer";
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, Length, Matches, MaxLength } from "class-validator";
import { USERNAME_RE } from "../auth/auth.dto";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

export class UpdateProfileDto {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 40)
  displayName?: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(280)
  bio?: string;

  @IsOptional() @Matches(/^([A-Z]{2})?$/, { message: "Country must be a 2-letter code" })
  country?: string;

  @IsOptional() @IsBoolean()
  isPrivate?: boolean;

  @IsOptional() @IsBoolean()
  showOnlineStatus?: boolean;

  @IsOptional() @IsIn(["everyone", "friends", "none"])
  allowMessagesFrom?: string;

  /** Map of NotificationType -> enabled. */
  @IsOptional() @IsObject()
  notificationPrefs?: Record<string, boolean>;
}

export class ChangeUsernameDto {
  @Transform(trim) @Matches(USERNAME_RE, { message: "Username must be 3–20 letters, numbers or underscores" })
  username: string;
}
