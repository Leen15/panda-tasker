import { AccessService } from './access.service.js';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { UploadAttachmentDto } from '../dto/attachment.dto.js';
import { TaskAttachment } from '../models/task-attachment.entity.js';
import { Task } from '../models/task.entity.js';
import { ActivityType } from '../models/task-activity.entity.js';
import {
  AppBadRequestException,
  AppException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import type { Actor } from '../utils/actor.js';
import { ActivityService } from './activity.service.js';
import {
  attachmentMaxBytes,
  STORAGE_PROVIDER,
  type StorageProvider,
} from './storage/storage-provider.js';

export type AttachmentResponse = {
  id: string;
  taskId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: string;
  uploadedBy: string;
  createdAt: string;
};
function response(row: TaskAttachment): AttachmentResponse {
  return {
    id: row.id,
    taskId: row.taskId,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedBy: row.sourceAuthor?.name ?? row.uploadedBy,
    createdAt: row.createdAt.toISOString(),
  };
}
@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly activity: ActivityService
  ) {}
  private async assertTask(taskId: string): Promise<void> {
    await this.access.task(taskId);
    if (!(await this.dataSource.manager.existsBy(Task, { id: taskId })))
      throw new AppNotFoundException(ErrorCode.TASK_NOT_FOUND, 'Task not found');
  }
  async list(taskId: string): Promise<AttachmentResponse[]> {
    await this.assertTask(taskId);
    return (
      await this.dataSource.manager.find(TaskAttachment, {
        where: { taskId },
        order: { createdAt: 'ASC', id: 'ASC' },
      })
    ).map(response);
  }
  async upload(
    taskId: string,
    dto: UploadAttachmentDto,
    body: AsyncIterable<Uint8Array>,
    actor: Actor,
    provenance?: { id: string; sourceId: string; createdAt?: Date }
  ): Promise<AttachmentResponse> {
    await this.assertTask(taskId);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of body) {
      size += chunk.byteLength;
      if (size > attachmentMaxBytes())
        throw new AppException(
          413,
          ErrorCode.ATTACHMENT_TOO_LARGE,
          'Attachment exceeds the configured size limit'
        );
      chunks.push(Buffer.from(chunk));
    }
    if (!size) throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Attachment is empty');
    const key = randomUUID();
    try {
      await this.storage.put(key, Buffer.concat(chunks), dto.mimeType);
    } catch {
      // A failed write can still leave partial bytes locally or an object in S3.
      await this.cleanupUpload(key);
      throw new AppException(
        503,
        ErrorCode.ATTACHMENT_STORAGE_ERROR,
        'Attachment storage is unavailable'
      );
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        const attachment = await manager.save(
          TaskAttachment,
          manager.create(TaskAttachment, {
            ...provenance,
            taskId,
            originalName: dto.name,
            mimeType: dto.mimeType,
            sizeBytes: String(size),
            storageKey: key,
            uploadedBy: actor.name,
          })
        );
        await this.activity.record(manager, actor, [
          {
            taskId,
            type: ActivityType.ATTACHMENT_ADDED,
            payload: { attachmentId: attachment.id, name: dto.name },
          },
        ]);
        return response(attachment);
      });
    } catch (error) {
      await this.cleanupUpload(key);
      throw error;
    }
  }
  private async cleanupUpload(key: string): Promise<void> {
    await this.storage
      .delete(key)
      .catch((error: unknown) => this.logger.error('Failed to clean up uncommitted upload', error));
  }
  private async find(id: string): Promise<TaskAttachment> {
    const row = await this.dataSource.manager.findOneBy(TaskAttachment, { id });
    if (!row)
      throw new AppNotFoundException(ErrorCode.ATTACHMENT_NOT_FOUND, 'Attachment not found');
    await this.access.conceal(ErrorCode.ATTACHMENT_NOT_FOUND, 'Attachment not found', () =>
      this.access.task(row.taskId)
    );
    return row;
  }
  async download(id: string) {
    const row = await this.find(id);
    try {
      return { attachment: response(row), stream: await this.storage.get(row.storageKey) };
    } catch {
      throw new AppException(
        503,
        ErrorCode.ATTACHMENT_STORAGE_ERROR,
        'Attachment storage is unavailable'
      );
    }
  }
  async delete(id: string, actor: Actor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const row = await manager.findOne(TaskAttachment, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row)
        throw new AppNotFoundException(ErrorCode.ATTACHMENT_NOT_FOUND, 'Attachment not found');
      await this.access.conceal(ErrorCode.ATTACHMENT_NOT_FOUND, 'Attachment not found', () =>
        this.access.task(row.taskId, manager)
      );
      await manager.delete(TaskAttachment, { id });
      await this.activity.record(manager, actor, [
        {
          taskId: row.taskId,
          type: ActivityType.ATTACHMENT_REMOVED,
          payload: { attachmentId: id, name: row.originalName },
        },
      ]);
      // Storage deletion is idempotent; a storage error rolls back metadata and activity together.
      try {
        await this.storage.delete(row.storageKey);
      } catch {
        throw new AppException(
          503,
          ErrorCode.ATTACHMENT_STORAGE_ERROR,
          'Attachment storage is unavailable'
        );
      }
    });
  }
}
