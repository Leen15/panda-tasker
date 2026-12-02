import { Module } from '@nestjs/common';
import { McpController } from '../../controllers/mcp.controller.js';
import { McpService } from '../../services/mcp.service.js';
import { ProjectModule } from '../project/project.module.js';
import { ListModule } from '../list/list.module.js';
import { TagModule } from '../tag/tag.module.js';
import { CustomFieldModule } from '../custom-field/custom-field.module.js';
import { TaskModule } from '../task/task.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';

@Module({
  imports: [
    ProjectModule,
    ListModule,
    TagModule,
    CustomFieldModule,
    TaskModule,
    ActivityModule,
    AttachmentModule,
  ],
  controllers: [McpController],
  providers: [McpService],
})
export class McpModule {}
