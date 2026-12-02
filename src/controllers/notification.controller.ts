import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { NotificationPreferencesDto, ReminderSettingsDto } from '../dto/notification.dto.js';
import { NotificationSettingsService } from '../services/notifications/notification-settings.service.js';
@Controller()
export class NotificationController {
  constructor(private readonly settings: NotificationSettingsService) {}
  @Get('users/me/notifications') preferences() {
    return this.settings.getPreferences();
  }
  @Patch('users/me/notifications') savePreferences(@Body() input: NotificationPreferencesDto) {
    return this.settings.savePreferences(input);
  }
  @Get('admin/system-settings') system() {
    return this.settings.getSystem();
  }
  @Put('admin/system-settings') saveSystem(@Body() input: ReminderSettingsDto) {
    return this.settings.saveSystem(input);
  }
}
