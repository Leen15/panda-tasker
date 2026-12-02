import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ListController } from '../../controllers/list.controller.js';
import { ListColumn } from '../../models/list-column.entity.js';
import { ListStatus } from '../../models/list-status.entity.js';
import { TaskList } from '../../models/task-list.entity.js';
import { ListService } from '../../services/list.service.js';
import { ActivityModule } from '../activity/activity.module.js';
import { ProjectModule } from '../project/project.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([TaskList, ListStatus, ListColumn]),
    ProjectModule,
    ActivityModule,
  ],
  controllers: [ListController],
  providers: [ListService],
  exports: [ListService],
})
export class ListModule {}
