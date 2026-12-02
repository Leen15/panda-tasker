import { Global, Module } from '@nestjs/common';
import { NotificationController } from '../../controllers/notification.controller.js';
import { NotificationService } from '../../services/notifications/notification.service.js';
import { NotificationSettingsService } from '../../services/notifications/notification-settings.service.js';
import { MailService } from '../../services/notifications/mail.service.js';
@Global()
@Module({
  controllers: [NotificationController],
  providers: [MailService, NotificationSettingsService, NotificationService],
  exports: [NotificationService, NotificationSettingsService, MailService],
})
export class NotificationsModule {}
