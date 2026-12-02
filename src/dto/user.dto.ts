import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';
export class UpdateUserDto {
  @IsOptional() @IsBoolean() isAdmin?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class MembershipsDto {
  @IsArray() @ArrayMaxSize(1000) @IsUUID('all', { each: true }) projectIds!: string[];
}
