import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaskActivity } from '../../models/task-activity.entity.js';
import { ActivityService } from '../../services/activity.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([TaskActivity])],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
