import { Transform } from "class-transformer";
import { IsEmail, IsString, Length, Matches, MaxLength } from "class-validator";

export class RegisterDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(12, 128)
  password!: string;
}

export class LoginDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(1, 128)
  password!: string;
}

export class EmailDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class VerifyEmailDto {
  @IsString()
  @Matches(/^dsk_vf_[A-Za-z0-9_-]{43}$/)
  token!: string;

  @IsString()
  @Length(12, 128)
  password!: string;
}

export class RefreshSessionDto {
  @IsString()
  @Matches(/^dsk_rt_[A-Za-z0-9_-]{43}$/)
  refreshToken!: string;
}

export class ResetPasswordDto {
  @IsString()
  @Matches(/^dsk_pw_[A-Za-z0-9_-]{43}$/)
  token!: string;

  @IsString()
  @Length(12, 128)
  newPassword!: string;
}

export class LinkNativeIdentityDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @Length(12, 128)
  password!: string;
}

export class LinkSupabaseIdentityDto {
  @IsString()
  @Length(1, 4096)
  accessToken!: string;
}
