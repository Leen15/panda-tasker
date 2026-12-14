import { assignTaskCodes } from './task-codes.js';
import { lockContainerMoves, transferProjectMetadata, remapReferences } from './container-move.js';
import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, type EntityManager, type Repository } from 'typeorm';
import {
  CustomFieldDefinition,
  NUMERIC_FIELD_TYPES,
} from '../models/custom-field-definition.entity.js';
import { AggregationType, BuiltinColumn, ListColumn } from '../models/list-column.entity.js';
import { ListStatus, StatusCategory } from '../models/list-status.entity.js';
import { ActivityType } from '../models/task-activity.entity.js';
import { TaskList, type ListViewConfig } from '../models/task-list.entity.js';
import { Task } from '../models/task.entity.js';
import type { Actor } from '../utils/actor.js';
import {
  AppBadRequestException,
  AppConflictException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionsAfter } from '../utils/position.js';
import { sanitizeRichText } from '../utils/rich-text.js';
import { ActivityService } from './activity.service.js';
import { positionAtEnd, positionForMove, type MoveAnchor } from './ordering.js';
import { ProjectService } from './project.service.js';

export type StatusResponse = {
  id: string;
  listId: string;
  name: string;
  color: string;
  category: StatusCategory;
  position: string;
};

export type ColumnResponse = {
  id: string;
  builtin: BuiltinColumn | null;
  fieldId: string | null;
  isVisible: boolean;
  position: string;
  width: number | null;
  aggregation: AggregationType;
};

export type ListResponse = {
  id: string;
  projectId: string;
  name: string;
  description: string;
  position: string;
  viewConfig: ListViewConfig;
  archivedAt: string | null;
  statuses: StatusResponse[];
  columns: ColumnResponse[];
  createdAt: string;
  updatedAt: string;
};

const DEFAULT_STATUSES = [
  { name: 'To do', color: 'slate', category: StatusCategory.ACTIVE },
  { name: 'Done', color: 'green', category: StatusCategory.COMPLETED },
];

const DEFAULT_BUILTIN_COLUMNS: { builtin: BuiltinColumn; isVisible: boolean }[] = [
  { builtin: BuiltinColumn.TITLE, isVisible: true },
  { builtin: BuiltinColumn.STATUS, isVisible: true },
  { builtin: BuiltinColumn.TAGS, isVisible: true },
  { builtin: BuiltinColumn.DUE_DATE, isVisible: true },
  { builtin: BuiltinColumn.START_DATE, isVisible: false },
  { builtin: BuiltinColumn.CREATED_AT, isVisible: false },
  { builtin: BuiltinColumn.UPDATED_AT, isVisible: false },
];

export function toStatusResponse(status: ListStatus): StatusResponse {
  return {
    id: status.id,
    listId: status.listId,
    name: status.name,
    color: status.color,
    category: status.category,
    position: status.position,
  };
}

function toColumnResponse(column: ListColumn): ColumnResponse {
  return {
    id: column.id,
    builtin: column.builtin,
    fieldId: column.fieldId,
    isVisible: column.isVisible,
    position: column.position,
    width: column.width,
    aggregation: column.aggregation,
  };
}

@Injectable()
export class ListService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(TaskList) private readonly lists: Repository<TaskList>,
    @InjectRepository(ListStatus) private readonly statuses: Repository<ListStatus>,
    @InjectRepository(ListColumn) private readonly columns: Repository<ListColumn>,
    private readonly projectService: ProjectService,
    private readonly activityService: ActivityService
  ) {}

  async findOrFail(
    id: string,
    manager: EntityManager = this.dataSource.manager
  ): Promise<TaskList> {
    return this.access.list(id, manager);
  }

  async listByProject(projectId: string, includeArchived = false): Promise<ListResponse[]> {
    await this.projectService.findOrFail(projectId);
    const lists = await this.lists.find({
      where: includeArchived ? { projectId } : { projectId, archivedAt: IsNull() },
      order: { position: 'ASC', id: 'ASC' },
    });
    return this.withDetails(lists);
  }

  async get(id: string): Promise<ListResponse> {
    const [list] = await this.withDetails([await this.findOrFail(id)]);
    return list;
  }

  private async withDetails(lists: TaskList[]): Promise<ListResponse[]> {
    if (!lists.length) return [];
    const ids = lists.map((list) => list.id);
    const [statuses, columns] = await Promise.all([
      this.statuses
        .createQueryBuilder('s')
        .where('s.listId IN (:...ids)', { ids })
        .orderBy('s.position', 'ASC')
        .addOrderBy('s.id', 'ASC')
        .getMany(),
      this.columns
        .createQueryBuilder('c')
        .where('c.listId IN (:...ids)', { ids })
        .orderBy('c.position', 'ASC')
        .addOrderBy('c.id', 'ASC')
        .getMany(),
    ]);
    return lists.map((list) => ({
      id: list.id,
      projectId: list.projectId,
      name: list.name,
      description: list.description,
      position: list.position,
      viewConfig: list.viewConfig,
      archivedAt: list.archivedAt?.toISOString() ?? null,
      statuses: statuses.filter((s) => s.listId === list.id).map(toStatusResponse),
      columns: columns.filter((c) => c.listId === list.id).map(toColumnResponse),
      createdAt: list.createdAt.toISOString(),
      updatedAt: list.updatedAt.toISOString(),
    }));
  }

  async create(
    input: {
      projectId: string;
      name: string;
      description?: string;
    },
    identity?: { id: string }
  ): Promise<ListResponse> {
    await this.projectService.findOrFail(input.projectId);
    const listId = await this.dataSource.transaction(async (manager) => {
      const list = await manager.save(
        manager.create(TaskList, {
          id: identity?.id,
          projectId: input.projectId,
          name: input.name.trim(),
          description: sanitizeRichText(input.description ?? ''),
          position: await positionAtEnd(manager, TaskList, { projectId: input.projectId }),
          viewConfig: { groupByStatus: true },
        })
      );
      const statusPositions = positionsAfter(null, DEFAULT_STATUSES.length);
      await manager.insert(
        ListStatus,
        DEFAULT_STATUSES.map((status, index) => ({
          ...status,
          listId: list.id,
          position: statusPositions[index],
        }))
      );
      const fields = await manager.find(CustomFieldDefinition, {
        where: { projectId: input.projectId, archivedAt: IsNull() },
        order: { position: 'ASC' },
      });
      const columnPositions = positionsAfter(null, DEFAULT_BUILTIN_COLUMNS.length + fields.length);
      await manager.insert(ListColumn, [
        ...DEFAULT_BUILTIN_COLUMNS.map((column, index) => ({
          listId: list.id,
          builtin: column.builtin,
          isVisible: column.isVisible,
          position: columnPositions[index],
        })),
        ...fields.map((field, index) => ({
          listId: list.id,
          fieldId: field.id,
          isVisible: false,
          position: columnPositions[DEFAULT_BUILTIN_COLUMNS.length + index],
        })),
      ]);
      return list.id;
    });
    return this.get(listId);
  }

  async update(
    id: string,
    changes: { name?: string; description?: string; viewConfig?: ListViewConfig }
  ): Promise<ListResponse> {
    const list = await this.findOrFail(id);
    if (changes.name !== undefined) list.name = changes.name.trim();
    if (changes.description !== undefined) list.description = sanitizeRichText(changes.description);
    if (changes.viewConfig !== undefined) list.viewConfig = changes.viewConfig;
    await this.lists.save(list);
    return this.get(id);
  }

  async setArchived(id: string, isArchived: boolean): Promise<ListResponse> {
    const list = await this.findOrFail(id);
    list.archivedAt = isArchived ? (list.archivedAt ?? new Date()) : null;
    await this.lists.save(list);
    return this.get(id);
  }

  async move(
    id: string,
    anchor: MoveAnchor,
    projectId?: string,
    actor?: Actor
  ): Promise<ListResponse> {
    await this.dataSource.transaction(async (manager) => {
      await lockContainerMoves(manager);
      let list = await this.findOrFail(id, manager);
      await manager.query(
        "SELECT pg_advisory_xact_lock(hashtext('panda-tasker:task-hierarchy'), hashtext($1))",
        [list.projectId]
      );
      list = await this.findOrFail(id, manager);
      const targetProjectId = projectId ?? list.projectId;
      await this.access.project(targetProjectId, manager);
      if (targetProjectId !== list.projectId) {
        const tasks = await manager.find(Task, {
          where: { listId: id },
          order: { createdAt: 'ASC', id: 'ASC' },
        });
        const references = await transferProjectMetadata(
          manager,
          list.projectId,
          targetProjectId,
          tasks.map((task) => task.id)
        );
        await assignTaskCodes(
          manager,
          targetProjectId,
          tasks.map((task) => task.id)
        );
        for (const column of await manager.findBy(ListColumn, { listId: id })) {
          if (column.fieldId)
            await manager.update(
              ListColumn,
              { id: column.id },
              { fieldId: references.get(column.fieldId) }
            );
        }
        const columns = await manager.findBy(ListColumn, { listId: id });
        for (const field of await manager.findBy(CustomFieldDefinition, {
          projectId: targetProjectId,
        })) {
          if (!columns.some((column) => column.fieldId === field.id))
            await manager.insert(ListColumn, {
              listId: id,
              fieldId: field.id,
              isVisible: false,
              position: await positionAtEnd(manager, ListColumn, { listId: id }),
            });
        }
        list.viewConfig = remapReferences(list.viewConfig, references);
        if (actor)
          await this.activityService.record(
            manager,
            actor,
            tasks.map((task) => ({
              taskId: task.id,
              type: ActivityType.MOVED,
              payload: { project: { from: list.projectId, to: targetProjectId }, listId: id },
            }))
          );
        list.projectId = targetProjectId;
      }
      list.position = await positionForMove(
        manager,
        TaskList,
        { projectId: targetProjectId },
        anchor,
        id
      );
      await manager.save(list);
    });
    return this.get(id);
  }

  // Statuses

  async findStatusOrFail(
    id: string,
    manager: EntityManager = this.dataSource.manager
  ): Promise<ListStatus> {
    const status = await manager.findOneBy(ListStatus, { id });
    if (!status) throw new AppNotFoundException(ErrorCode.STATUS_NOT_FOUND, 'Status not found');
    await this.access.conceal(ErrorCode.STATUS_NOT_FOUND, 'Status not found', () =>
      this.access.list(status.listId, manager)
    );
    return status;
  }

  async statusInList(
    listId: string,
    statusId: string,
    manager: EntityManager
  ): Promise<ListStatus> {
    const status = await manager.findOneBy(ListStatus, { id: statusId, listId });
    if (!status) {
      throw new AppBadRequestException(
        ErrorCode.STATUS_NOT_IN_LIST,
        'Status does not belong to the task list',
        {
          listId,
          statusId,
        }
      );
    }
    await this.access.conceal(ErrorCode.STATUS_NOT_FOUND, 'Status not found', () =>
      this.access.list(status.listId, manager)
    );
    return status;
  }

  private async assertStatusNameFree(
    listId: string,
    name: string,
    exceptId?: string
  ): Promise<void> {
    const qb = this.statuses
      .createQueryBuilder('s')
      .where('s.listId = :listId', { listId })
      .andWhere('LOWER(s.name) = LOWER(:name)', { name });
    if (exceptId) qb.andWhere('s.id <> :exceptId', { exceptId });
    if (await qb.getExists()) {
      throw new AppConflictException(
        ErrorCode.STATUS_NAME_TAKEN,
        'A status with this name already exists'
      );
    }
  }

  async createStatus(
    listId: string,
    input: { name: string; color?: string; category?: StatusCategory; anchor?: MoveAnchor }
  ): Promise<StatusResponse> {
    await this.findOrFail(listId);
    const name = input.name.trim();
    await this.assertStatusNameFree(listId, name);
    const position = await positionForMove(
      this.dataSource.manager,
      ListStatus,
      { listId },
      input.anchor ?? {}
    );
    const status = await this.statuses.save(
      this.statuses.create({
        listId,
        name,
        color: input.color ?? 'slate',
        category: input.category ?? StatusCategory.ACTIVE,
        position,
      })
    );
    return toStatusResponse(status);
  }

  async updateStatus(
    id: string,
    changes: { name?: string; color?: string; category?: StatusCategory; anchor?: MoveAnchor }
  ): Promise<StatusResponse> {
    const status = await this.findStatusOrFail(id);
    if (changes.name !== undefined) {
      const name = changes.name.trim();
      await this.assertStatusNameFree(status.listId, name, id);
      status.name = name;
    }
    if (changes.color !== undefined) status.color = changes.color;
    if (changes.anchor) {
      status.position = await positionForMove(
        this.dataSource.manager,
        ListStatus,
        { listId: status.listId },
        changes.anchor,
        id
      );
    }
    const isCategoryChanged =
      changes.category !== undefined && changes.category !== status.category;
    if (changes.category !== undefined) status.category = changes.category;
    await this.dataSource.transaction(async (manager) => {
      await manager.save(status);
      if (!isCategoryChanged) return;
      // Completion is derived from the status category; keep completed_at consistent.
      await manager
        .createQueryBuilder()
        .update(Task)
        .set({
          completedAt: () =>
            status.category === StatusCategory.COMPLETED ? 'COALESCE(completed_at, now())' : 'NULL',
        })
        .where('status_id = :id', { id })
        .execute();
    });
    return toStatusResponse(status);
  }

  async deleteStatus(
    id: string,
    replacementStatusId: string | undefined,
    actor: Actor
  ): Promise<void> {
    const status = await this.findStatusOrFail(id);
    await this.dataSource.transaction(async (manager) => {
      const remaining = await manager.countBy(ListStatus, { listId: status.listId });
      if (remaining <= 1) {
        throw new AppBadRequestException(
          ErrorCode.STATUS_LAST_IN_LIST,
          'A list needs at least one status'
        );
      }
      const tasks = await manager.find(Task, {
        where: { statusId: id },
        select: { id: true, completedAt: true },
      });
      if (tasks.length) {
        if (!replacementStatusId || replacementStatusId === id) {
          throw new AppBadRequestException(
            ErrorCode.STATUS_REPLACEMENT_REQUIRED,
            'Tasks use this status: choose a replacement status',
            { taskCount: tasks.length }
          );
        }
        const replacement = await this.statusInList(status.listId, replacementStatusId, manager);
        const isCompleted = replacement.category === StatusCategory.COMPLETED;
        await manager
          .createQueryBuilder()
          .update(Task)
          .set({
            statusId: replacement.id,
            completedAt: () => (isCompleted ? 'COALESCE(completed_at, now())' : 'NULL'),
          })
          .where('status_id = :id', { id })
          .execute();
        await this.activityService.record(
          manager,
          actor,
          tasks.map((task) => ({
            taskId: task.id,
            type: ActivityType.STATUS_CHANGED,
            payload: {
              from: { id, name: status.name },
              to: { id: replacement.id, name: replacement.name },
            },
          }))
        );
      }
      await manager.delete(ListStatus, { id });
    });
  }

  // Columns

  async updateColumn(
    listId: string,
    columnId: string,
    changes: {
      isVisible?: boolean;
      width?: number | null;
      aggregation?: AggregationType;
      anchor?: MoveAnchor;
    }
  ): Promise<ColumnResponse> {
    await this.findOrFail(listId);
    const column = await this.columns.findOneBy({ id: columnId, listId });
    if (!column)
      throw new AppNotFoundException(ErrorCode.LIST_COLUMN_NOT_FOUND, 'Column not found');
    if (changes.isVisible !== undefined) column.isVisible = changes.isVisible;
    if (changes.width !== undefined) column.width = changes.width;
    if (changes.aggregation !== undefined) {
      await this.assertAggregationAllowed(column, changes.aggregation);
      column.aggregation = changes.aggregation;
    }
    if (changes.anchor) {
      column.position = await positionForMove(
        this.dataSource.manager,
        ListColumn,
        { listId },
        changes.anchor,
        columnId
      );
    }
    return toColumnResponse(await this.columns.save(column));
  }

  private async assertAggregationAllowed(
    column: ListColumn,
    aggregation: AggregationType
  ): Promise<void> {
    if (aggregation === AggregationType.NONE || aggregation === AggregationType.COUNT) return;
    const field = column.fieldId
      ? await this.dataSource.manager.findOneBy(CustomFieldDefinition, { id: column.fieldId })
      : null;
    if (field && NUMERIC_FIELD_TYPES.includes(field.type)) return;
    throw new AppBadRequestException(
      ErrorCode.QUERY_COLUMN_INVALID,
      'Only numeric columns support sum, average, minimum and maximum'
    );
  }
}
