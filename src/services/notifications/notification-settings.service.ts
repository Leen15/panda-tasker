import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { User } from '../../models/user.entity.js';
import { SystemSetting } from '../../models/system-setting.entity.js';
import { AccessService } from '../access.service.js';
import type {
  NotificationPreferencesDto,
  ReminderSettingsDto,
} from '../../dto/notification.dto.js';
import { effectiveSchedule, reminderDefaults } from './reminder-calendar.js';
export const preferences = (user: User) => ({
  taskEmailMode: user.taskEmailMode,
  dueReminders: user.dueReminders,
  language: user.language,
});
@Injectable()
export class NotificationSettingsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: AccessService
  ) {}
  async getPreferences() {
    const user = await this.access.user();
    return preferences(await this.db.manager.findOneByOrFail(User, { id: user.id }));
  }
  async savePreferences(input: NotificationPreferencesDto) {
    const user = await this.access.user();
    // null is not a preference; @IsOptional also accepts null.
    const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null));
    if (Object.keys(changes).length) await this.db.manager.update(User, { id: user.id }, changes);
    return this.getPreferences();
  }
  async effective() {
    const override = await this.db.manager.findOneBy(SystemSetting, { key: 'reminder_schedule' });
    return {
      ...effectiveSchedule(reminderDefaults(), override?.value ?? {}),
      timezone: process.env.NOTIFICATIONS_TIMEZONE ?? 'Europe/Rome',
    };
  }
  async getSystem() {
    await this.access.admin();
    return this.effective();
  }
  async saveSystem(input: ReminderSettingsDto) {
    await this.access.admin();
    await this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(62107001)');
      const row = await manager.findOneBy(SystemSetting, { key: 'reminder_schedule' });
      const value = row?.value ?? {};
      if (input.time === null) delete value.time;
      else if (input.time !== undefined) value.time = input.time;
      if (input.daysBefore === null) delete value.daysBefore;
      else if (input.daysBefore !== undefined) value.daysBefore = [...new Set(input.daysBefore)];
      await manager.save(SystemSetting, { key: 'reminder_schedule', value });
    });
    return this.effective();
  }
}
