import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotContains,
  ValidateNested,
} from 'class-validator';
import type { BulkAction } from '../services/task.service.js';
import { AppBadRequestException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { MoveAnchorDto } from './common.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RICH_TEXT = 200_000;

export class TaskSearchDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @NotContains(String.fromCharCode(0))
  q!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2_147_483_617) offset?: number;
}

export class CreateTaskDto {
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) assigneeIds?: string[];
  @IsUUID() listId!: string;
  @IsString() @IsNotEmpty() @MaxLength(500) title!: string;
  @IsOptional() @IsString() @MaxLength(MAX_RICH_TEXT) description?: string;
  @IsOptional() @IsUUID() statusId?: string;
  @IsOptional() @Matches(DATE) startDate?: string | null;
  @IsOptional() @Matches(DATE) dueDate?: string | null;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) tagIds?: string[];
  @IsOptional() @IsObject() values?: Record<string, unknown>;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}

export class UpdateTaskDto {
  @IsOptional() @IsUUID() parentId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) assigneeIds?: string[];
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(500) title?: string;
  @IsOptional() @IsString() @MaxLength(MAX_RICH_TEXT) description?: string;
  @IsOptional() @IsUUID() statusId?: string;
  @IsOptional() @Matches(DATE) startDate?: string | null;
  @IsOptional() @Matches(DATE) dueDate?: string | null;
  @IsOptional() @IsObject() values?: Record<string, unknown>;
}

export class ChangeAssigneesDto {
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) set?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) add?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) remove?: string[];
}
export class ChangeTagsDto {
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) add?: string[];
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) remove?: string[];
}

export class MoveTaskDto {
  @IsOptional() @IsUUID() listId?: string;
  @IsOptional() @IsUUID() statusId?: string;
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
}

export class DuplicateTaskDto {
  @IsOptional() @IsString() @MaxLength(500) title?: string;
}

const BULK_ACTIONS = [
  'set_status',
  'add_tags',
  'add_assignees',
  'remove_assignees',
  'remove_tags',
  'move',
  'duplicate',
  'archive',
  'unarchive',
  'delete',
] as const;

export class BulkActionDto {
  @IsOptional() @ValidateNested() @Type(() => MoveAnchorDto) anchor?: MoveAnchorDto;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) assigneeIds?: string[];
  @IsIn(BULK_ACTIONS) type!: (typeof BULK_ACTIONS)[number];
  @IsOptional() @IsUUID() statusId?: string;
  @IsOptional() @IsObject() statusByList?: Record<string, string>;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) tagIds?: string[];
  @IsOptional() @IsUUID() listId?: string;
}

export class BulkTasksDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) taskIds!: string[];
  @ValidateNested() @Type(() => BulkActionDto) action!: BulkActionDto;
}

export class FieldFilterDto {
  @IsUUID() fieldId!: string;
  @IsIn(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_empty', 'is_not_empty'])
  op!: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_empty' | 'is_not_empty';
  @IsOptional() value?: string | boolean | null;
}

export class SortDto {
  @IsString() @IsNotEmpty() column!: string;
  @IsIn(['asc', 'desc']) direction!: 'asc' | 'desc';
}

export class TaskQueryDto {
  @IsOptional() @IsBoolean() assignedToMe?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) assigneeIds?: string[];
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) statusIds?: string[];
  @IsOptional() @IsIn(['active', 'completed']) statusCategory?: 'active' | 'completed';
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) tagIds?: string[];
  @IsOptional() @IsIn(['any', 'all', 'none']) tagMode?: 'any' | 'all' | 'none';
  @IsOptional() @Matches(DATE) dueFrom?: string;
  @IsOptional() @Matches(DATE) dueTo?: string;
  @IsOptional() @IsBoolean() hasDueDate?: boolean;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldFilterDto)
  fieldFilters?: FieldFilterDto[];
  @IsOptional() @IsIn(['exclude', 'only', 'include']) archived?: 'exclude' | 'only' | 'include';
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SortDto) sort?: SortDto[];
  @IsOptional() @IsBoolean() groupByStatus?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(1000) limit?: number;
  @IsOptional() @IsInt() @Min(0) offset?: number;
}

export class CommentDto {
  @IsString() @IsNotEmpty() @MaxLength(100_000) body!: string;
}

export function toBulkAction(dto: BulkActionDto): BulkAction {
  const missing = (field: string): never => {
    throw new AppBadRequestException(
      ErrorCode.VALIDATION_FAILED,
      `${field} is required for ${dto.type}`
    );
  };
  switch (dto.type) {
    case 'set_status':
      if (!dto.statusId && !dto.statusByList) return missing('statusId or statusByList');
      return { type: dto.type, statusId: dto.statusId, statusByList: dto.statusByList };
    case 'add_tags':
    case 'remove_tags':
      return { type: dto.type, tagIds: dto.tagIds?.length ? dto.tagIds : missing('tagIds') };
    case 'add_assignees':
    case 'remove_assignees':
      return {
        type: dto.type,
        assigneeIds: dto.assigneeIds?.length ? dto.assigneeIds : missing('assigneeIds'),
      };
    case 'move':
      return {
        type: dto.type,
        listId: dto.listId ?? missing('listId'),
        statusId: dto.statusId ?? missing('statusId'),
        anchor: dto.anchor ?? undefined,
      };
    default:
      return { type: dto.type };
  }
}
