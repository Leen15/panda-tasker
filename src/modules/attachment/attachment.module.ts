import { Module } from '@nestjs/common';
import { AttachmentController } from '../../controllers/attachment.controller.js';
import { AttachmentService } from '../../services/attachment.service.js';
import {
  createStorageProvider,
  STORAGE_PROVIDER,
  attachmentMaxBytes,
} from '../../services/storage/storage-provider.js';
import { ActivityModule } from '../activity/activity.module.js';

@Module({
  imports: [ActivityModule],
  controllers: [AttachmentController],
  providers: [
    AttachmentService,
    {
      provide: STORAGE_PROVIDER,
      useFactory: () => {
        attachmentMaxBytes();
        return createStorageProvider();
      },
    },
  ],
  exports: [AttachmentService, STORAGE_PROVIDER],
})
export class AttachmentModule {}
