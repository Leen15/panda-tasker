import { NotificationService } from './notifications/notification.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, type EntityManager } from 'typeorm';
import { User } from '../models/user.entity.js';
import { ProjectMember } from '../models/project-member.entity.js';
import { TaskAssignee } from '../models/task-assignee.entity.js';
import { Task } from '../models/task.entity.js';
import { ActivityType } from '../models/task-activity.entity.js';
import type { Actor } from '../utils/actor.js';
import { AppBadRequestException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { AccessService } from './access.service.js';
import { ActivityService } from './activity.service.js';
export type AssigneeChange = { set?: string[]; add?: string[]; remove?: string[] };
@Injectable()
export class AssigneeService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: AccessService,
    private readonly notifications: NotificationService,
    private readonly activity: ActivityService
  ) {}
  async change(taskId: string, change: AssigneeChange, actor: Actor) {
    await this.db.transaction((manager) => this.apply(manager, taskId, change, actor));
  }
  async apply(
    manager: EntityManager,
    taskId: string,
    change: AssigneeChange,
    actor: Actor,
    isCreation = false
  ) {
    await manager.query('SELECT pg_advisory_xact_lock(62106002)');
    const task = await this.access.task(taskId, manager);
    const list = await this.access.list(task.listId, manager);
    const before = await manager.findBy(TaskAssignee, { taskId });
    const removed = new Set(change.remove ?? []);
    const ids = [
      ...new Set([...(change.set ?? before.map((a) => a.userId)), ...(change.add ?? [])]),
    ].filter((id) => !removed.has(id));
    const users = ids.length ? await manager.findBy(User, { id: In(ids), isActive: true }) : [];
    const members = ids.length
      ? await manager.findBy(ProjectMember, { projectId: list.projectId, userId: In(ids) })
      : [];
    if (
      users.length !== ids.length ||
      users.some((u) => !u.isAdmin && !members.some((m) => m.userId === u.id))
    )
      throw new AppBadRequestException(
        ErrorCode.ASSIGNEE_NOT_IN_PROJECT,
        'Assignees must be active project members or administrators'
      );
    const from = before.map((a) => a.userId).sort();
    const to = ids.sort();
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    await manager.delete(TaskAssignee, { taskId });
    if (ids.length)
      await manager.insert(
        TaskAssignee,
        ids.map((userId) => ({ taskId, userId }))
      );
    await manager.update(Task, { id: taskId }, { updatedAt: new Date() });
    await this.activity.record(manager, actor, [
      { taskId, type: ActivityType.ASSIGNEES_CHANGED, payload: { from, to } },
    ]);
    if (!isCreation)
      await this.notifications.enqueue(
        manager,
        taskId,
        actor,
        'assigned',
        to.filter((id) => !from.includes(id))
      );
  }
}
