import { Type } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { MoveAnchorDto } from './common.dto.js';

export class CreateProjectDto {
  @IsString() @IsNotEmpty() @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) icon?: string | null;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}

export class UpdateProjectDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) icon?: string | null;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}

export class MoveDto {
  @ValidateNested() @Type(() => MoveAnchorDto) anchor!: MoveAnchorDto;
}
