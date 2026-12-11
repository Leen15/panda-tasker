import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { TaskComment } from '../models/task-comment.entity.js';
import { Task } from '../models/task.entity.js';
import type { Actor } from '../utils/actor.js';
import {
  AppBadRequestException,
  AppForbiddenException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { richTextSearchText, richTextToPlain, sanitizeRichText } from '../utils/rich-text.js';

export type CommentResponse = {
  id: string;
  taskId: string;
  author: string;
  authorName: string;
  body: string;
  editedAt: string | null;
  createdAt: string;
};

function toCommentResponse(comment: TaskComment): CommentResponse {
  return {
    id: comment.id,
    taskId: comment.taskId,
    author: comment.author,
    authorName: comment.sourceAuthor?.name ?? comment.author,
    body: comment.body,
    editedAt: comment.editedAt?.toISOString() ?? null,
    createdAt: comment.createdAt.toISOString(),
  };
}

@Injectable()
export class CommentService {
  constructor(
    private readonly access: AccessService,
    @InjectRepository(TaskComment) private readonly comments: Repository<TaskComment>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>
  ) {}

  async list(taskId: string): Promise<CommentResponse[]> {
    await this.assertTask(taskId);
    const rows = await this.comments.find({
      where: { taskId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map(toCommentResponse);
  }

  async create(
    taskId: string,
    body: string,
    actor: Actor,
    provenance?: { id: string; sourceId: string; createdAt: Date }
  ): Promise<CommentResponse> {
    await this.assertTask(taskId);
    const clean = this.cleanBody(body);
    const comment = await this.comments.save(
      this.comments.create({
        taskId,
        author: actor.name,
        body: clean,
        bodySearchText: richTextSearchText(clean),
        ...provenance,
      })
    );
    return toCommentResponse(comment);
  }

  async update(id: string, body: string, actor: Actor): Promise<CommentResponse> {
    const comment = await this.ownComment(id, actor);
    comment.body = this.cleanBody(body);
    comment.bodySearchText = richTextSearchText(comment.body);
    comment.editedAt = new Date();
    return toCommentResponse(await this.comments.save(comment));
  }

  async delete(id: string, actor: Actor): Promise<void> {
    const comment = await this.ownComment(id, actor);
    await this.comments.softRemove(comment);
  }

  private cleanBody(body: string): string {
    const clean = sanitizeRichText(body);
    if (!richTextToPlain(clean))
      throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, 'Comment is empty');
    return clean;
  }

  private async assertTask(taskId: string): Promise<void> {
    await this.access.task(taskId);
    if (!(await this.tasks.existsBy({ id: taskId }))) {
      throw new AppNotFoundException(ErrorCode.TASK_NOT_FOUND, 'Task not found');
    }
  }

  private async ownComment(id: string, actor: Actor): Promise<TaskComment> {
    const comment = await this.comments.findOneBy({ id });
    if (!comment) throw new AppNotFoundException(ErrorCode.COMMENT_NOT_FOUND, 'Comment not found');
    await this.access.conceal(ErrorCode.COMMENT_NOT_FOUND, 'Comment not found', () =>
      this.access.task(comment.taskId)
    );
    if (comment.author !== actor.name) {
      throw new AppForbiddenException(
        ErrorCode.COMMENT_NOT_AUTHOR,
        'Only the author can change this comment'
      );
    }
    return comment;
  }
}
