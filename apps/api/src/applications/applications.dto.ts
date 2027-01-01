import { Transform } from "class-transformer";
import { IsIn, IsString, Length, Matches } from "class-validator";

export class CreateApplicationDto {
  @Transform(({ value }: { value: unknown }) => typeof value === "string" ? value.trim() : value)
  @IsString() @Length(2,120) name!: string;
  @IsString() @Length(2,63) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) slug!: string;
}
export class AddApplicationMemberDto {
  @IsString() @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i) userId!: string;
  @IsString() @IsIn(["user","artist","moderator","finance","admin"]) role!: string;
}
