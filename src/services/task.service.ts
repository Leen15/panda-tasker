import { isUUID } from 'class-validator';
import { assignTaskCodes, findTaskIdByCode } from './task-codes.js';
import { lockContainerMoves, transferProjectMetadata } from './container-move.js';
import { TaskAttachment } from '../models/task-attachment.entity.js';
import { STORAGE_PROVIDER, type StorageProvider } from './storage/storage-provider.js';
import { TaskAssignee } from '../models/task-assignee.entity.js';
import { ActivityOrigin } from '../models/task-activity.entity.js';
import { NotificationService } from './notifications/notification.service.js';
import { AssigneeService } from './assignee.service.js';
import { AccessService } from './access.service.js';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, type EntityManager } from 'typeorm';
import { CustomFieldValue } from '../models/custom-field-value.entity.js';
import { ListStatus, StatusCategory } from '../models/list-status.entity.js';
import { ProjectTag } from '../models/project-tag.entity.js';
import { ActivityType } from '../models/task-activity.entity.js';
import { TaskList } from '../models/task-list.entity.js';
import { TaskTag } from '../models/task-tag.entity.js';
import { Task } from '../models/task.entity.js';
import type { Actor } from '../utils/actor.js';
import {
  AppBadRequestException,
  AppException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionBetween } from '../utils/position.js';
import { richTextSearchText, sanitizeRichText } from '../utils/rich-text.js';
import { ActivityService } from './activity.service.js';
import { CustomFieldService, isValidDate } from './custom-field.service.js';
import { ListService } from './list.service.js';
import { positionAtEnd, positionForMove, type MoveAnchor } from './ordering.js';
import { TagService } from './tag.service.js';
import { TaskQueryService, type TaskRow } from './task-query.service.js';

export type TaskDetail = TaskRow & {
  projectId: string;
  projectCode: string;
  description: string;
  createdBy: string;
  sourceSystem: string | null;
  sourceId: string | null;
};

export type TaskInput = {
  parentId?: string | null;
  assigneeIds?: string[];
  title?: string;
  description?: string;
  statusId?: string;
  startDate?: string | null;
  dueDate?: string | null;
  values?: Record<string, unknown>;
};

export type BulkAction =
  | { type: 'add_assignees' | 'remove_assignees'; assigneeIds: string[] }
  | { type: 'set_status'; statusId?: string; statusByList?: Record<string, string> }
  | { type: 'add_tags'; tagIds: string[] }
  | { type: 'remove_tags'; tagIds: string[] }
  | { type: 'move'; listId: string; statusId: string; anchor?: MoveAnchor }
  | { type: 'duplicate' }
  | { type: 'archive' }
  | { type: 'unarchive' }
  | { type: 'delete' };

const MAX_BULK = 500;

@Injectable()
export class TaskService {
  constructor(
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly assignees: AssigneeService,
    private readonly notifications: NotificationService,
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly listService: ListService,
    private readonly tagService: TagService,
    private readonly fieldService: CustomFieldService,
    private readonly queryService: TaskQueryService,
    private readonly activityService: ActivityService
  ) {}

  private async taskOrFail(id: string, manager: EntityManager): Promise<Task> {
    let task = await this.access.task(id, manager);
    if (!manager.queryRunner?.isTransactionActive) return task;
    for (;;) {
      const { listId } = task;
      await this.lockHierarchy(manager, listId);
      task = await this.access.task(id, manager);
      if (task.listId === listId) return task;
    }
  }

  private async lockHierarchy(manager: EntityManager, listId: string): Promise<TaskList> {
    let list = await this.access.list(listId, manager);
    // One transaction lock covers hierarchy changes and moves between lists in the project.
    // Advisory locks do not conflict with the foreign-key locks acquired while moving tasks.
    for (;;) {
      const { projectId } = list;
      await manager.query(
        "SELECT pg_advisory_xact_lock(hashtext('panda-tasker:task-hierarchy'), hashtext($1))",
        [projectId]
      );
      list = await this.access.list(listId, manager);
      if (list.projectId === projectId) return list;
    }
  }

  private async validateParent(
    manager: EntityManager,
    listId: string,
    parentId: string | null,
    taskId?: string
  ): Promise<void> {
    if (!parentId) return;
    if (parentId === taskId)
      throw new AppBadRequestException(
        ErrorCode.TASK_PARENT_INVALID,
        'A task cannot be its own parent'
      );
    const parent = await this.access.task(parentId, manager);
    if (parent.listId !== listId)
      throw new AppBadRequestException(
        ErrorCode.TASK_PARENT_NOT_IN_LIST,
        'Parent must belong to the same list'
      );
    if (parent.parentTaskId || (taskId && (await manager.existsBy(Task, { parentTaskId: taskId }))))
      throw new AppBadRequestException(
        ErrorCode.TASK_DEPTH_INVALID,
        'Only one level of subtasks is supported'
      );
  }

  private parentActivity(taskId: string, from: string | null, to: string | null) {
    return { taskId, type: ActivityType.MOVED, payload: { parent: { from, to } } };
  }

  private async projectIdOf(listId: string, manager: EntityManager): Promise<string> {
    return (await this.listService.findOrFail(listId, manager)).projectId;
  }

  private date(value: string | null | undefined): string | null | undefined {
    if (value === undefined || value === null) return value;
    if (!isValidDate(value))
      throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, `Invalid date: ${value}`);
    return value;
  }

  private applyStatus(task: Task, status: ListStatus, completedAt = new Date()): void {
    task.statusId = status.id;
    if (status.category === StatusCategory.COMPLETED) task.completedAt ??= completedAt;
    else task.completedAt = null;
  }

  async resolveReference(reference: string): Promise<string> {
    if (isUUID(reference)) return reference;
    const id = await findTaskIdByCode(this.dataSource.manager, reference);
    if (!id) throw new AppNotFoundException(ErrorCode.TASK_NOT_FOUND, 'Task not found');
    await this.access.task(id);
    return id;
  }

  async get(reference: string): Promise<TaskDetail> {
    const id = await this.resolveReference(reference);
    const task = await this.taskOrFail(id, this.dataSource.manager);
    const projectId = await this.projectIdOf(task.listId, this.dataSource.manager);
    const [row] = await this.queryService.rowsByIds(projectId, [id]);
    if (!row) throw new AppNotFoundException(ErrorCode.TASK_NOT_FOUND, 'Task not found');
    return {
      ...row,
      projectId,
      projectCode: row.code.split('-')[0],
      description: task.description,
      createdBy: task.createdBy,
      sourceSystem: task.sourceSystem,
      sourceId: task.sourceId,
    };
  }

  async create(
    input: TaskInput & { listId: string; title: string; tagIds?: string[]; anchor?: MoveAnchor },
    actor: Actor,
    provenance?: { id: string; sourceId: string },
    options: { notifySelf?: boolean } = {}
  ): Promise<TaskDetail> {
    const id = await this.dataSource.transaction(async (manager) => {
      const list = await this.lockHierarchy(manager, input.listId);
      await this.validateParent(manager, list.id, input.parentId ?? null);
      const status = input.statusId
        ? await this.listService.statusInList(list.id, input.statusId, manager)
        : await manager.findOne(ListStatus, {
            where: { listId: list.id },
            order: { position: 'ASC' },
          });
      if (!status)
        throw new AppBadRequestException(ErrorCode.STATUS_NOT_IN_LIST, 'The list has no status');
      const description = sanitizeRichText(input.description ?? '');
      const task = manager.create(Task, {
        id: provenance?.id,
        sourceSystem: provenance ? 'clickup' : null,
        sourceId: provenance?.sourceId ?? null,
        listId: list.id,
        parentTaskId: input.parentId ?? null,
        title: input.title.trim(),
        description,
        descriptionSearchText: richTextSearchText(description),
        startDate: this.date(input.startDate) ?? null,
        dueDate: this.date(input.dueDate) ?? null,
        createdBy: actor.name,
        position: await positionForMove(
          manager,
          Task,
          { listId: list.id, parentTaskId: input.parentId ?? null },
          input.anchor ?? {}
        ),
      });
      this.applyStatus(task, status);
      await manager.save(task);
      await assignTaskCodes(manager, list.projectId, [task.id]);
      const assigneeIds = [
        ...new Set([
          ...(input.assigneeIds ?? []),
          ...(actor.userId && actor.origin !== ActivityOrigin.IMPORT ? [actor.userId] : []),
        ]),
      ];
      if (assigneeIds.length)
        await this.assignees.apply(manager, task.id, { set: assigneeIds }, actor, true);
      const tags = await this.tagService.assertInProject(
        list.projectId,
        input.tagIds ?? [],
        manager
      );
      if (tags.length)
        await manager.insert(
          TaskTag,
          tags.map((tag) => ({ taskId: task.id, tagId: tag.id }))
        );
      await this.fieldService.writeValues(manager, list.projectId, task.id, input.values ?? {});
      await this.activityService.record(manager, actor, [
        {
          taskId: task.id,
          type: ActivityType.TASK_CREATED,
          payload: { listId: list.id, statusId: status.id },
        },
      ]);
      if (task.parentTaskId)
        await this.activityService.record(manager, actor, [
          this.parentActivity(task.id, null, task.parentTaskId),
        ]);
      await this.notifications.enqueue(
        manager,
        task.id,
        actor,
        'task_created',
        assigneeIds,
        options
      );
      return task.id;
    });
    return this.get(id);
  }

  async update(id: string, input: TaskInput, actor: Actor): Promise<TaskDetail> {
    await this.dataSource.transaction(async (manager) => {
      const task = await this.taskOrFail(id, manager);
      const projectId = await this.projectIdOf(task.listId, manager);
      if (input.assigneeIds) {
        await this.assignees.apply(manager, id, { set: input.assigneeIds }, actor);
        task.updatedAt = new Date();
      }
      const activities: {
        taskId: string;
        type: ActivityType;
        payload?: Record<string, unknown>;
      }[] = [];

      if (input.parentId !== undefined && input.parentId !== task.parentTaskId) {
        await this.validateParent(manager, task.listId, input.parentId, id);
        activities.push(this.parentActivity(id, task.parentTaskId, input.parentId));
        task.parentTaskId = input.parentId;
        task.position = await positionAtEnd(
          manager,
          Task,
          { listId: task.listId, parentTaskId: input.parentId },
          id
        );
      }
      if (input.title !== undefined && input.title.trim() !== task.title) {
        activities.push({
          taskId: id,
          type: ActivityType.TITLE_CHANGED,
          payload: { from: task.title, to: input.title.trim() },
        });
        task.title = input.title.trim();
      }
      if (input.description !== undefined) {
        const attachments = await manager.find(TaskAttachment, {
          where: { taskId: id },
          select: { id: true },
        });
        const description = sanitizeRichText(
          input.description,
          attachments.map(({ id }) => id)
        );
        if (description !== task.description) {
          // Descriptions autosave often: record at most one entry per actor every 10 minutes.
          const recent = await manager.query<unknown[]>(
            `SELECT 1 FROM task_activities WHERE task_id = $1 AND type = $2 AND actor = $3
             AND created_at > now() - interval '10 minutes' LIMIT 1`,
            [id, ActivityType.DESCRIPTION_CHANGED, actor.name]
          );
          if (!recent.length)
            activities.push({ taskId: id, type: ActivityType.DESCRIPTION_CHANGED });
          task.description = description;
          task.descriptionSearchText = richTextSearchText(description);
        }
      }
      if (input.statusId !== undefined && input.statusId !== task.statusId) {
        const [from, to] = await Promise.all([
          manager.findOneByOrFail(ListStatus, { id: task.statusId }),
          this.listService.statusInList(task.listId, input.statusId, manager),
        ]);
        this.applyStatus(task, to);
        activities.push({
          taskId: id,
          type: ActivityType.STATUS_CHANGED,
          payload: { from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name } },
        });
      }
      const startDate = this.date(input.startDate);
      const dueDate = this.date(input.dueDate);
      const dateChanges: Record<string, { from: string | null; to: string | null }> = {};
      if (startDate !== undefined && startDate !== task.startDate) {
        dateChanges.startDate = { from: task.startDate, to: startDate };
        task.startDate = startDate;
      }
      if (dueDate !== undefined && dueDate !== task.dueDate) {
        dateChanges.dueDate = { from: task.dueDate, to: dueDate };
        task.dueDate = dueDate;
      }
      if (Object.keys(dateChanges).length)
        activities.push({ taskId: id, type: ActivityType.DATES_CHANGED, payload: dateChanges });

      const fieldChanges = await this.fieldService.writeValues(
        manager,
        projectId,
        id,
        input.values ?? {}
      );
      for (const change of fieldChanges) {
        activities.push({
          taskId: id,
          type: ActivityType.FIELD_CHANGED,
          payload: {
            fieldId: change.field.id,
            fieldName: change.field.name,
            from: change.from,
            to: change.to,
          },
        });
      }
      if (!activities.length && !fieldChanges.length) {
        await manager.save(task);
        return;
      }
      task.updatedAt = new Date();
      await manager.save(task);
      await this.activityService.record(manager, actor, activities);
    });
    return this.get(id);
  }

  async changeTags(
    id: string,
    change: { add?: string[]; remove?: string[] },
    actor: Actor
  ): Promise<TaskDetail> {
    await this.dataSource.transaction(async (manager) => {
      const task = await this.taskOrFail(id, manager);
      await this.applyTagChange(manager, [task], change, actor);
    });
    return this.get(id);
  }

  // Adds and removes tags without touching unrelated tags.
  private async applyTagChange(
    manager: EntityManager,
    tasks: Task[],
    change: { add?: string[]; remove?: string[] },
    actor: Actor
  ): Promise<void> {
    const listIds = [...new Set(tasks.map((task) => task.listId))];
    const lists = await manager.findBy(TaskList, { id: In(listIds) });
    const projectIds = new Set(lists.map((list) => list.projectId));
    if (projectIds.size !== 1) {
      throw new AppBadRequestException(
        ErrorCode.BULK_SELECTION_INVALID,
        'Tags can change only on tasks of one project'
      );
    }
    const [projectId] = projectIds;
    const add = await this.tagService.assertInProject(projectId, change.add ?? [], manager);
    const remove = await this.tagService.assertInProject(projectId, change.remove ?? [], manager);
    const taskIds = tasks.map((task) => task.id);
    const existing = await manager.findBy(TaskTag, { taskId: In(taskIds) });
    const has = new Set(existing.map((row) => `${row.taskId}:${row.tagId}`));
    const activities: { taskId: string; type: ActivityType; payload: Record<string, unknown> }[] =
      [];
    for (const taskId of taskIds) {
      const added = add.filter((tag) => !has.has(`${taskId}:${tag.id}`));
      const removed = remove.filter((tag) => has.has(`${taskId}:${tag.id}`));
      if (added.length)
        await manager.insert(
          TaskTag,
          added.map((tag) => ({ taskId, tagId: tag.id }))
        );
      if (removed.length)
        await manager.delete(TaskTag, { taskId, tagId: In(removed.map((tag) => tag.id)) });
      if (!added.length && !removed.length) continue;
      const names = (tags: ProjectTag[]) => tags.map((tag) => tag.name);
      activities.push({
        taskId,
        type: ActivityType.TAGS_CHANGED,
        payload: { added: names(added), removed: names(removed) },
      });
    }
    if (!activities.length) return;
    await manager.update(
      Task,
      { id: In(activities.map((entry) => entry.taskId)) },
      { updatedAt: new Date() }
    );
    await this.activityService.record(manager, actor, activities);
  }

  // Moves a task inside its list (reorder, optionally changing status) or to another accessible list.
  async move(
    id: string,
    input: { listId?: string; statusId?: string; anchor?: MoveAnchor },
    actor: Actor
  ): Promise<TaskDetail> {
    await this.dataSource.transaction(async (manager) => {
      await lockContainerMoves(manager);
      const task = await this.taskOrFail(id, manager);
      await this.moveTask(manager, task, input, actor);
    });
    return this.get(id);
  }

  private async moveTask(
    manager: EntityManager,
    task: Task,
    input: { listId?: string; statusId?: string; anchor?: MoveAnchor; completedAt?: Date },
    actor: Actor,
    isMovingWithParent = false
  ): Promise<void> {
    const targetListId = input.listId ?? task.listId;
    const isListChanged = targetListId !== task.listId;
    let destinationStatusId = input.statusId;
    const activities: { taskId: string; type: ActivityType; payload?: Record<string, unknown> }[] =
      [];
    const children =
      isListChanged && !task.parentTaskId
        ? await manager.find(Task, {
            where: { parentTaskId: task.id },
            order: { position: 'ASC', id: 'ASC' },
          })
        : [];
    if (isListChanged) {
      const [from, to] = await Promise.all([
        this.listService.findOrFail(task.listId, manager),
        this.listService.findOrFail(targetListId, manager),
      ]);
      if (from.projectId !== to.projectId && !isMovingWithParent) {
        await transferProjectMetadata(manager, from.projectId, to.projectId, [
          task.id,
          ...children.map((child) => child.id),
        ]);
        await assignTaskCodes(manager, to.projectId, [
          task.id,
          ...children.map((child) => child.id),
        ]);
      }
      if (!input.statusId) {
        const sourceStatus = await manager.findOneByOrFail(ListStatus, { id: task.statusId });
        const statuses = await manager.find(ListStatus, {
          where: { listId: targetListId },
          order: { position: 'ASC', id: 'ASC' },
        });
        const mapped =
          statuses.find((status) => status.name === sourceStatus.name) ??
          statuses.find((status) => status.category === sourceStatus.category) ??
          statuses[0];
        if (!mapped)
          throw new AppBadRequestException(
            ErrorCode.STATUS_NOT_IN_LIST,
            'Destination list has no statuses'
          );
        // Keep input unchanged so children map their own statuses independently.
        destinationStatusId = mapped.id;
      }
      activities.push({
        taskId: task.id,
        type: ActivityType.MOVED,
        payload: {
          from: { id: from.id, name: from.name, projectId: from.projectId },
          to: { id: to.id, name: to.name, projectId: to.projectId },
          project: { from: from.projectId, to: to.projectId },
        },
      });
    }
    if (destinationStatusId && (isListChanged || destinationStatusId !== task.statusId)) {
      const [fromStatus, toStatus] = await Promise.all([
        manager.findOneByOrFail(ListStatus, { id: task.statusId }),
        this.listService.statusInList(targetListId, destinationStatusId, manager),
      ]);
      this.applyStatus(task, toStatus, input.completedAt);
      activities.push({
        taskId: task.id,
        type: ActivityType.STATUS_CHANGED,
        payload: {
          from: { id: fromStatus.id, name: fromStatus.name },
          to: { id: toStatus.id, name: toStatus.name },
        },
      });
    }
    if (isListChanged && task.parentTaskId && !isMovingWithParent) {
      activities.push(this.parentActivity(task.id, task.parentTaskId, null));
      task.parentTaskId = null;
    }
    task.position =
      isListChanged && !input.anchor
        ? await positionAtEnd(manager, Task, {
            listId: targetListId,
            parentTaskId: task.parentTaskId,
          })
        : await positionForMove(
            manager,
            Task,
            { listId: targetListId, parentTaskId: task.parentTaskId },
            input.anchor ?? {},
            task.id
          );
    task.listId = targetListId;
    if (activities.length) task.updatedAt = new Date();
    await manager.save(task);
    await this.activityService.record(manager, actor, activities);
    for (const child of children)
      await this.moveTask(
        manager,
        child,
        { listId: targetListId, statusId: input.statusId },
        actor,
        true
      );
  }

  async duplicate(id: string, input: { title?: string }, actor: Actor): Promise<TaskDetail> {
    const copyId = await this.dataSource.transaction(async (manager) =>
      this.duplicateTask(manager, id, input.title, actor)
    );
    return this.get(copyId);
  }

  // Copies title, description, list, status, dates, tags and field values. Comments and history are not copied.
  private async duplicateTask(
    manager: EntityManager,
    id: string,
    title: string | undefined,
    actor: Actor
  ): Promise<string> {
    const source = await this.taskOrFail(id, manager);
    const next = await manager
      .createQueryBuilder(Task, 't')
      .where('t.listId = :listId', { listId: source.listId })
      .andWhere('t.parent_task_id IS NOT DISTINCT FROM :parentId', {
        parentId: source.parentTaskId,
      })
      .andWhere('t.position > :position', { position: source.position })
      .orderBy('t.position', 'ASC')
      .getOne();
    // Attachments are not duplicated, so their inline references cannot follow the copy.
    const description = sanitizeRichText(source.description);
    const copy = manager.create(Task, {
      listId: source.listId,
      parentTaskId: source.parentTaskId,
      statusId: source.statusId,
      title: title?.trim() || source.title,
      description,
      descriptionSearchText: richTextSearchText(description),
      startDate: source.startDate,
      dueDate: source.dueDate,
      completedAt: source.completedAt ? new Date() : null,
      createdBy: actor.name,
      position: positionBetween(source.position, next?.position ?? null),
    });
    await manager.save(copy);
    await assignTaskCodes(manager, await this.projectIdOf(copy.listId, manager), [copy.id]);
    await manager.query(
      `INSERT INTO task_tags (task_id, tag_id) SELECT $2, tag_id FROM task_tags WHERE task_id = $1`,
      [source.id, copy.id]
    );
    await manager.query(
      'INSERT INTO task_assignees (task_id, user_id) SELECT $2, user_id FROM task_assignees WHERE task_id = $1',
      [source.id, copy.id]
    );
    if (actor.userId && actor.origin !== ActivityOrigin.IMPORT)
      await this.assignees.apply(manager, copy.id, { add: [actor.userId] }, actor, true);
    const values = await manager.findBy(CustomFieldValue, { taskId: source.id });
    if (values.length) {
      await manager.insert(
        CustomFieldValue,
        values.map(({ fieldId, valueText, valueNumber, valueDate, valueBool, valueOption }) => ({
          taskId: copy.id,
          fieldId,
          valueText,
          valueNumber,
          valueDate,
          valueBool,
          valueOption,
        }))
      );
    }
    await this.activityService.record(manager, actor, [
      {
        taskId: copy.id,
        type: ActivityType.TASK_DUPLICATED,
        payload: { sourceTaskId: source.id, sourceTitle: source.title },
      },
    ]);
    const assigned = await manager.findBy(TaskAssignee, { taskId: copy.id });
    await this.notifications.enqueue(
      manager,
      copy.id,
      actor,
      'task_created',
      assigned.map((row) => row.userId)
    );
    return copy.id;
  }

  async setArchived(id: string, isArchived: boolean, actor: Actor): Promise<TaskDetail> {
    await this.dataSource.transaction(async (manager) => {
      const task = await this.taskOrFail(id, manager);
      await this.archiveTasks(manager, [task], isArchived, actor);
    });
    return this.get(id);
  }

  private async archiveTasks(
    manager: EntityManager,
    tasks: Task[],
    isArchived: boolean,
    actor: Actor
  ): Promise<void> {
    const changed = tasks.filter((task) => (task.archivedAt !== null) !== isArchived);
    if (!changed.length) return;
    await manager.update(
      Task,
      { id: In(changed.map((task) => task.id)) },
      { archivedAt: isArchived ? new Date() : null, updatedAt: new Date() }
    );
    await this.activityService.record(
      manager,
      actor,
      changed.map((task) => ({
        taskId: task.id,
        type: isArchived ? ActivityType.ARCHIVED : ActivityType.UNARCHIVED,
      }))
    );
  }

  async delete(id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.taskOrFail(id, manager);
      await this.deleteTasks(manager, [id]);
    });
  }

  private async deleteTasks(manager: EntityManager, ids: string[]): Promise<string[]> {
    const children = await manager.findBy(Task, { parentTaskId: In(ids) });
    const deletedIds = [...new Set([...ids, ...children.map((task) => task.id)])];
    const attachments = await manager.findBy(TaskAttachment, { taskId: In(deletedIds) });
    for (const attachment of attachments) {
      try {
        await this.storage.delete(attachment.storageKey);
      } catch {
        throw new AppException(
          503,
          ErrorCode.ATTACHMENT_STORAGE_ERROR,
          'Attachment storage is unavailable'
        );
      }
    }
    await manager.delete(Task, { id: In(ids) });
    return deletedIds;
  }

  // Bulk actions run in one transaction: either every task changes or none does.
  async bulk(
    taskIds: string[],
    action: BulkAction,
    actor: Actor
  ): Promise<{ tasks: TaskRow[]; deletedIds: string[] }> {
    const ids = [...new Set(taskIds)];
    if (!ids.length || ids.length > MAX_BULK) {
      throw new AppBadRequestException(
        ErrorCode.BULK_SELECTION_INVALID,
        `Select between 1 and ${MAX_BULK} tasks`
      );
    }
    return this.dataSource.transaction(async (manager) => {
      if (action.type === 'move') await lockContainerMoves(manager);
      let tasks = await manager.find(Task, {
        where: { id: In(ids) },
        order: { position: 'ASC' },
      });
      if (tasks.length !== ids.length) {
        throw new AppNotFoundException(
          ErrorCode.TASK_NOT_FOUND,
          'Some selected tasks no longer exist'
        );
      }
      const lists = await manager.findBy(TaskList, {
        id: In([...new Set(tasks.map((task) => task.listId))]),
      });
      for (const list of lists) await this.access.project(list.projectId, manager);
      const projectIds = [...new Set(lists.map((list) => list.projectId))];
      if (projectIds.length !== 1) {
        throw new AppBadRequestException(
          ErrorCode.BULK_SELECTION_INVALID,
          'Select tasks of a single project'
        );
      }
      for (const list of [...lists].sort((a, b) => a.id.localeCompare(b.id)))
        await this.lockHierarchy(manager, list.id);
      tasks = await manager.find(Task, { where: { id: In(ids) }, order: { position: 'ASC' } });
      if (tasks.length !== ids.length)
        throw new AppNotFoundException(
          ErrorCode.TASK_NOT_FOUND,
          'Some selected tasks no longer exist'
        );
      let resultIds = ids;
      switch (action.type) {
        case 'add_assignees':
        case 'remove_assignees':
          for (const task of tasks)
            await this.assignees.apply(
              manager,
              task.id,
              action.type === 'add_assignees'
                ? { add: action.assigneeIds }
                : { remove: action.assigneeIds },
              actor
            );
          break;
        case 'set_status':
          await this.bulkStatus(manager, tasks, action, actor);
          break;
        case 'add_tags':
          await this.applyTagChange(manager, tasks, { add: action.tagIds }, actor);
          break;
        case 'remove_tags':
          await this.applyTagChange(manager, tasks, { remove: action.tagIds }, actor);
          break;
        case 'move': {
          let moving = tasks.filter((row) => !row.parentTaskId || !ids.includes(row.parentTaskId));
          if (action.anchor !== undefined) {
            const byId = new Map(moving.map((task) => [task.id, task]));
            moving = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
            const first = moving[0];
            if (
              moving.some(
                (task) => task.listId !== action.listId || task.parentTaskId !== first.parentTaskId
              )
            )
              throw new AppBadRequestException(
                ErrorCode.BULK_SELECTION_INVALID,
                'Ordered moves require siblings in the destination list'
              );
            if (
              [action.anchor.previousId, action.anchor.nextId].some((id) => id && ids.includes(id))
            )
              throw new AppBadRequestException(
                ErrorCode.POSITION_ANCHOR_INVALID,
                'An anchor cannot be part of the selection'
              );
            await this.listService.statusInList(action.listId, action.statusId, manager);
          }
          let anchor = action.anchor;
          // One date for the whole selection keeps its order in groups sorted by completion.
          const completedAt = new Date();
          for (const task of moving) {
            const previousPosition = task.position;
            await this.moveTask(
              manager,
              task,
              {
                listId: action.listId,
                statusId:
                  action.anchor !== undefined && task.parentTaskId
                    ? task.statusId
                    : action.statusId,
                anchor,
                completedAt,
              },
              actor
            );
            if (anchor !== undefined) {
              await this.activityService.record(manager, actor, [
                {
                  taskId: task.id,
                  type: ActivityType.MOVED,
                  payload: { position: { from: previousPosition, to: task.position } },
                },
              ]);
              anchor = { previousId: task.id };
            }
          }
          resultIds = [
            ...new Set([
              ...ids,
              ...(await manager.findBy(Task, { parentTaskId: In(ids) })).map((task) => task.id),
            ]),
          ];
          break;
        }
        case 'duplicate': {
          const copies: string[] = [];
          for (const task of tasks)
            copies.push(await this.duplicateTask(manager, task.id, undefined, actor));
          resultIds = [...ids, ...copies];
          break;
        }
        case 'archive':
        case 'unarchive':
          await this.archiveTasks(manager, tasks, action.type === 'archive', actor);
          break;
        case 'delete':
          return { tasks: [], deletedIds: await this.deleteTasks(manager, ids) };
      }
      return {
        tasks: await this.queryService.rowsByIds(
          action.type === 'move'
            ? (await this.access.list(action.listId, manager)).projectId
            : projectIds[0],
          resultIds,
          manager
        ),
        deletedIds: [],
      };
    });
  }

  // Statuses belong to lists: a single statusId is valid only when all tasks share one list,
  // otherwise statusByList must map every involved list to one of its own statuses.
  private async bulkStatus(
    manager: EntityManager,
    tasks: Task[],
    action: { statusId?: string; statusByList?: Record<string, string> },
    actor: Actor
  ): Promise<void> {
    const listIds = [...new Set(tasks.map((task) => task.listId))];
    const statusFor = new Map<string, ListStatus>();
    for (const listId of listIds) {
      const statusId =
        action.statusByList?.[listId] ?? (listIds.length === 1 ? action.statusId : undefined);
      if (!statusId) {
        throw new AppBadRequestException(
          ErrorCode.STATUS_AMBIGUOUS_FOR_SELECTION,
          'Selected tasks belong to lists with different statuses: choose a status for each list',
          { listIds }
        );
      }
      statusFor.set(listId, await this.listService.statusInList(listId, statusId, manager));
    }
    const fromStatuses = await manager.findBy(ListStatus, {
      id: In([...new Set(tasks.map((task) => task.statusId))]),
    });
    const activities: { taskId: string; type: ActivityType; payload: Record<string, unknown> }[] =
      [];
    // One date for the whole selection keeps its order in groups sorted by completion.
    const completedAt = new Date();
    for (const task of tasks) {
      const to = statusFor.get(task.listId);
      if (!to || to.id === task.statusId) continue;
      const from = fromStatuses.find((status) => status.id === task.statusId);
      this.applyStatus(task, to, completedAt);
      task.updatedAt = new Date();
      activities.push({
        taskId: task.id,
        type: ActivityType.STATUS_CHANGED,
        payload: { from: { id: from?.id, name: from?.name }, to: { id: to.id, name: to.name } },
      });
    }
    await manager.save(tasks);
    await this.activityService.record(manager, actor, activities);
  }
}
