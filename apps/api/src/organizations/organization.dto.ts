import { Transform } from "class-transformer";
import { IsString, Length, Matches } from "class-validator";

export class CreateOrganizationDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsString()
  @Length(1, 63)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  slug!: string;
}

export class CreateProjectDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsString()
  @Length(1, 63)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  slug!: string;
}
