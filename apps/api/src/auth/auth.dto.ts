import { Transform } from "class-transformer";
import { IsEmail, IsString, Length, Matches, MaxLength, MinLength } from "class-validator";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);

export const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

export class RegisterDto {
  @Transform(lower) @IsEmail({}, { message: "Enter a valid email" }) @MaxLength(254)
  email: string;

  @Transform(trim) @Matches(USERNAME_RE, { message: "Username must be 3–20 letters, numbers or underscores" })
  username: string;

  @IsString() @Matches(PASSWORD_RE, { message: "Password must be 8+ characters with at least one letter and one number" })
  password: string;
}

export class LoginDto {
  /** Email or username. */
  @Transform(trim) @IsString() @Length(3, 254)
  identifier: string;

  @IsString() @MinLength(1) @MaxLength(128)
  password: string;
}

export class ForgotPasswordDto {
  @Transform(lower) @IsEmail() @MaxLength(254)
  email: string;
}

export class ResetPasswordDto {
  @IsString() @Length(20, 200)
  token: string;

  @IsString() @Matches(PASSWORD_RE, { message: "Password must be 8+ characters with at least one letter and one number" })
  password: string;
}

export class ChangePasswordDto {
  @IsString() @MaxLength(128)
  currentPassword: string;

  @IsString() @Matches(PASSWORD_RE, { message: "Password must be 8+ characters with at least one letter and one number" })
  newPassword: string;
}

export class VerifyEmailDto {
  @IsString() @Length(20, 200)
  token: string;
}
