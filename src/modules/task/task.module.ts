import { AttachmentModule } from '../attachment/attachment.module.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TaskController } from '../../controllers/task.controller.js';
import { TaskComment } from '../../models/task-comment.entity.js';
import { Task } from '../../models/task.entity.js';
import { CommentService } from '../../services/comment.service.js';
import { TaskQueryService } from '../../services/task-query.service.js';
import { TaskService } from '../../services/task.service.js';
import { TaskSearchService } from '../../services/task-search.service.js';
import { ActivityModule } from '../activity/activity.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CustomFieldModule } from '../custom-field/custom-field.module.js';
import { ListModule } from '../list/list.module.js';
import { TagModule } from '../tag/tag.module.js';

@Module({
  imports: [
    AttachmentModule,
    AuthModule,
    TypeOrmModule.forFeature([Task, TaskComment]),
    ListModule,
    TagModule,
    CustomFieldModule,
    ActivityModule,
  ],
  controllers: [TaskController],
  providers: [TaskService, TaskQueryService, TaskSearchService, CommentService],
  exports: [TaskService, TaskQueryService, CommentService],
})
export class TaskModule {}
