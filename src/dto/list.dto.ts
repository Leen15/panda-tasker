import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AggregationType } from '../models/list-column.entity.js';
import { StatusCategory } from '../models/list-status.entity.js';
import type { ListViewConfig } from '../models/task-list.entity.js';
import { MoveAnchorDto } from './common.dto.js';

const MAX_RICH_TEXT = 200_000;

export class CreateListDto {
  @IsUUID() projectId!: string;
  @IsString() @IsNotEmpty() @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(MAX_RICH_TEXT) description?: string;
}

export class UpdateListDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(MAX_RICH_TEXT) description?: string;
  @IsOptional() @IsObject() viewConfig?: ListViewConfig;
}

export class CreateStatusDto {
  @IsString() @IsNotEmpty() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
  @IsOptional() @IsEnum(StatusCategory) category?: StatusCategory;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}

export class UpdateStatusDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
  @IsOptional() @IsEnum(StatusCategory) category?: StatusCategory;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}

export class DeleteStatusDto {
  @IsOptional() @IsUUID() replacementStatusId?: string;
}

export class UpdateColumnDto {
  @IsOptional() @IsBoolean() isVisible?: boolean;
  @IsOptional() @IsInt() @Min(40) @Max(1200) width?: number | null;
  @IsOptional() @IsEnum(AggregationType) aggregation?: AggregationType;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}

export class MoveListDto {
  @IsOptional() @IsUUID() projectId?: string;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}
