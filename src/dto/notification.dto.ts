import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
export class NotificationPreferencesDto {
  @IsOptional() @IsIn(['off', 'assigned', 'all']) taskEmailMode?: 'off' | 'assigned' | 'all';
  @IsOptional() @IsBoolean() dueReminders?: boolean;
  @IsOptional() @IsIn(['en', 'it']) language?: 'en' | 'it';
}
export class ReminderSettingsDto {
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) time?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(366)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(365, { each: true })
  daysBefore?: number[] | null;
}
