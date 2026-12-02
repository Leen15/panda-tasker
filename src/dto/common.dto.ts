import { IsOptional, IsUUID } from 'class-validator';

export class MoveAnchorDto {
  @IsOptional() @IsUUID() previousId?: string | null;
  @IsOptional() @IsUUID() nextId?: string | null;
}
