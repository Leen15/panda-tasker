import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CustomFieldType } from '../models/custom-field-definition.entity.js';

export class SelectOptionDto {
  @IsOptional() @IsString() @MaxLength(64) id!: string;
  @IsString() @IsNotEmpty() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(32) color!: string;
}

export class FieldConfigDto {
  @IsOptional() @IsInt() @Min(0) @Max(6) precision?: number;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SelectOptionDto)
  options?: SelectOptionDto[];
}

export class CreateFieldDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsEnum(CustomFieldType) type!: CustomFieldType;
  @IsOptional() @IsString() @Matches(/^[a-z][a-z0-9_]{0,63}$/) key?: string;
  @IsOptional() @ValidateNested() @Type(() => FieldConfigDto) config?: FieldConfigDto;
  @IsOptional() @IsString() @MaxLength(1000) formula?: string | null;
  @IsOptional() @IsUUID() visibleInListId?: string;
}

export class UpdateFieldDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) name?: string;
  @IsOptional() @ValidateNested() @Type(() => FieldConfigDto) config?: FieldConfigDto;
  @IsOptional() @IsString() @MaxLength(1000) formula?: string | null;
}
