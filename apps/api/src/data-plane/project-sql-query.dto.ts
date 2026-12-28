import { ArrayMaxSize, IsArray, IsOptional, IsString, Length } from "class-validator";

export class ProjectSqlQueryDto {
  @IsString()
  @Length(1, 16_000)
  sql!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  parameters?: unknown[];
}
