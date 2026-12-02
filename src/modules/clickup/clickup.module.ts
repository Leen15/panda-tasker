import { Module } from '@nestjs/common';
import { ClickupImportService } from '../../services/clickup/import.service.js';
import { ProjectModule } from '../project/project.module.js';
import { ListModule } from '../list/list.module.js';
import { TagModule } from '../tag/tag.module.js';
import { CustomFieldModule } from '../custom-field/custom-field.module.js';
import { TaskModule } from '../task/task.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';

@Module({
  imports: [ProjectModule, ListModule, TagModule, CustomFieldModule, TaskModule, AttachmentModule],
  providers: [ClickupImportService],
  exports: [ClickupImportService],
})
export class ClickupModule {}
