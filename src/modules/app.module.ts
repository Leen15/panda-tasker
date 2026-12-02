import { UsersModule } from './users/users.module.js';
import { AttachmentModule } from './attachment/attachment.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { NotificationsModule } from './notifications/notifications.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from '../controllers/health.controller.js';
import { CustomFieldModule } from './custom-field/custom-field.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ListModule } from './list/list.module.js';
import { ProjectModule } from './project/project.module.js';
import { TagModule } from './tag/tag.module.js';
import { ClickupModule } from './clickup/clickup.module.js';
import { AuthModule } from './auth/auth.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { TaskModule } from './task/task.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    NotificationsModule,
    ScheduleModule.forRoot(),
    UsersModule,
    AuthModule,
    McpModule,
    ClickupModule,
    ProjectModule,
    ListModule,
    TagModule,
    CustomFieldModule,
    TaskModule,
    AttachmentModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
