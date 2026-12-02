import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { User } from '../models/user.entity.js';
import { Project } from '../models/project.entity.js';
import { ProjectMember } from '../models/project-member.entity.js';
import { TaskList } from '../models/task-list.entity.js';
import { Task } from '../models/task.entity.js';
import { actorContext } from '../utils/actor.js';
import {
  AppForbiddenException,
  AppNotFoundException,
  AppUnauthorizedException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';

@Injectable()
export class AccessService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  async user(manager: EntityManager = this.db.manager): Promise<Pick<User, 'id' | 'isAdmin'>> {
    const actor = actorContext.getStore();
    if (!actor?.userId) {
      // Only the local CLI and local service tests may run outside an HTTP context.
      if ((process.env.AUTH_MODE ?? 'none') === 'none' && !actor) return { id: '', isAdmin: true };
      throw new AppUnauthorizedException(ErrorCode.AUTH_REQUIRED, 'Authenticated user required');
    }
    const user = await manager.findOneBy(User, { id: actor.userId });
    if (!user?.isActive)
      throw new AppForbiddenException(ErrorCode.USER_INACTIVE, 'User is inactive');
    return user;
  }
  async admin(manager: EntityManager = this.db.manager): Promise<void> {
    if (!(await this.user(manager)).isAdmin)
      throw new AppForbiddenException(ErrorCode.ADMIN_REQUIRED, 'Administrator required');
  }
  async project(id: string, manager: EntityManager = this.db.manager): Promise<void> {
    const user = await this.user(manager);
    const exists = await manager.existsBy(Project, { id });
    if (
      !exists ||
      (!user.isAdmin &&
        !(await manager.existsBy(ProjectMember, { projectId: id, userId: user.id })))
    )
      throw new AppNotFoundException(ErrorCode.PROJECT_NOT_FOUND, 'Project not found');
  }
  async conceal<T>(code: ErrorCode, message: string, operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AppNotFoundException) throw new AppNotFoundException(code, message);
      throw error;
    }
  }
  async list(id: string, manager: EntityManager = this.db.manager): Promise<TaskList> {
    const row = await manager.findOneBy(TaskList, { id });
    if (!row) throw new AppNotFoundException(ErrorCode.LIST_NOT_FOUND, 'List not found');
    await this.conceal(ErrorCode.LIST_NOT_FOUND, 'List not found', () =>
      this.project(row.projectId, manager)
    );
    return row;
  }
  async task(id: string, manager: EntityManager = this.db.manager): Promise<Task> {
    const row = await manager.findOneBy(Task, { id });
    if (!row) throw new AppNotFoundException(ErrorCode.TASK_NOT_FOUND, 'Task not found');
    await this.conceal(ErrorCode.TASK_NOT_FOUND, 'Task not found', () =>
      this.list(row.listId, manager)
    );
    return row;
  }
}
