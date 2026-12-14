import { Transform, Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MoveAnchorDto } from './common.dto.js';
import { PROJECT_CODE_FORMAT } from '../utils/record-code.js';

class ProjectCodeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(PROJECT_CODE_FORMAT)
  code?: string;
}

export class CreateProjectDto extends ProjectCodeDto {
  @IsString() @IsNotEmpty() @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) icon?: string | null;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}

export class UpdateProjectDto extends ProjectCodeDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) icon?: string | null;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}

export class MoveDto {
  @ValidateNested() @Type(() => MoveAnchorDto) anchor!: MoveAnchorDto;
}
