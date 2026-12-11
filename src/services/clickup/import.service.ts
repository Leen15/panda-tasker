import { subtaskParents } from './subtasks.js';
import { AccessService } from '../access.service.js';
import { ActivityService } from '../activity.service.js';
import { ListColumn } from '../../models/list-column.entity.js';
import { ListStatus } from '../../models/list-status.entity.js';
import { UpdateColumnDto } from '../../dto/list.dto.js';
import { destinationKey, orderedSources, resolveLayout, sourceFields } from './layout.js';
import { User } from '../../models/user.entity.js';
import { ProjectMember } from '../../models/project-member.entity.js';
import { Injectable, ValidationPipe } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { ImportReference } from '../../models/import-reference.entity.js';
import { Project } from '../../models/project.entity.js';
import { TaskList } from '../../models/task-list.entity.js';
import { Task } from '../../models/task.entity.js';
import { TaskComment } from '../../models/task-comment.entity.js';
import { TaskAttachment } from '../../models/task-attachment.entity.js';
import {
  CustomFieldDefinition,
  CustomFieldType,
  type CustomFieldConfig,
} from '../../models/custom-field-definition.entity.js';
import { zonedClock } from '../notifications/reminder-calendar.js';
import { richTextSearchText, sanitizeRichText } from '../../utils/rich-text.js';
import { ActivityOrigin, ActivityType, TaskActivity } from '../../models/task-activity.entity.js';
import { StatusCategory } from '../../models/list-status.entity.js';
import type { Actor } from '../../utils/actor.js';
import { ProjectService } from '../project.service.js';
import { ListService } from '../list.service.js';
import {
  CustomFieldService,
  toFieldResponse,
  type FieldResponse,
} from '../custom-field.service.js';
import { TaskService } from '../task.service.js';
import { TagService } from '../tag.service.js';
import { CommentService } from '../comment.service.js';
import { AttachmentService } from '../attachment.service.js';
import { ClickupClient } from './client.js';
import {
  clickupDate,
  createReport,
  descriptionHtml,
  fieldDefinition,
  fieldValue,
  fingerprint,
  plainHtml,
  sourceUuid,
} from './mapping.js';
import type {
  ClickupField,
  ClickupStatus,
  ClickupUser,
  ImportConfig,
  ImportReport,
  ImportSnapshot,
  ListMapping,
  SnapshotList,
} from './types.js';
import { Decimal } from 'decimal.js';
import {
  formulaReferences,
  formulaWarning,
  translateFormula,
  type FormulaTranslation,
} from './formulas.js';
import { mappedStatus, orderStatuses, sourceStatuses } from './statuses.js';
import { AppBadRequestException, AppConflictException } from '../../utils/app-exception.js';
import { ErrorCode } from '../../utils/error-codes.js';
import { CreateTaskDto, CommentDto } from '../../dto/task.dto.js';
import { UploadAttachmentDto } from '../../dto/attachment.dto.js';
import { CreateStatusDto } from '../../dto/list.dto.js';
import { CreateFieldDto } from '../../dto/custom-field.dto.js';

const IMPORT_ACTOR: Actor = { name: 'ClickUp import', origin: ActivityOrigin.IMPORT };
const sourceAuthor = (user?: ClickupUser) => ({ name: user?.username, email: user?.email });
const author = (user?: ClickupUser) =>
  (user?.email ?? user?.username ?? 'Unknown ClickUp author').slice(0, 160);
function timestamp(value?: string | null): Date | null {
  if (!value) return null;
  const result = new Date(Number(value));
  if (!Number.isFinite(result.getTime()))
    throw new AppBadRequestException(ErrorCode.IMPORT_SOURCE_INVALID, 'Invalid ClickUp timestamp');
  return result;
}

@Injectable()
export class ClickupImportService {
  private readonly validation = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly projects: ProjectService,
    private readonly lists: ListService,
    private readonly fields: CustomFieldService,
    private readonly tasks: TaskService,
    private readonly tags: TagService,
    private readonly comments: CommentService,
    private readonly attachments: AttachmentService
  ) {}

  private async reference(
    kind: string,
    sourceId: string,
    targetId: string | null,
    metadata: Record<string, unknown>
  ): Promise<void> {
    const previous = await this.previous(kind, sourceId);
    await this.db.manager.save(ImportReference, {
      id: previous?.id,
      sourceSystem: 'clickup',
      kind,
      sourceId,
      targetId,
      metadata,
    });
  }
  private async previous(kind: string, sourceId: string): Promise<ImportReference | null> {
    return this.db.manager.findOneBy(ImportReference, { sourceSystem: 'clickup', kind, sourceId });
  }
  private async project(config: ImportConfig, mapping: ListMapping): Promise<string> {
    const key = `${config.workspaceId}:${mapping.project.key}`;
    const saved = await this.previous('project', key);
    const id = mapping.project.id ?? saved?.targetId ?? sourceUuid('project', key);
    if (saved?.targetId && saved.targetId !== id)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_MAPPING_INVALID,
        `Project mapping changed for ${key}`
      );
    if (mapping.project.id) await this.projects.findOrFail(id);
    else if (!(await this.db.manager.existsBy(Project, { id })))
      await this.projects.create({ name: mapping.project.name }, { id });
    await this.projects.findOrFail(id);
    await this.reference('project', key, id, { destination: mapping.project });
    return id;
  }
  private async list(
    config: ImportConfig,
    selected: SnapshotList,
    projectId: string
  ): Promise<string> {
    const { mapping, source } = selected;
    const key = `${config.workspaceId}:${mapping.project.key}:${mapping.list.key}`;
    const saved = await this.previous('list_destination', key);
    const id = mapping.list.id ?? saved?.targetId ?? sourceUuid('list', key);
    if (saved?.targetId && saved.targetId !== id)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_MAPPING_INVALID,
        `List mapping changed for ${key}`
      );
    let isCreated = false;
    let defaultCompletedIds = saved?.metadata.defaultCompletedIds;
    if (mapping.list.id || (await this.db.manager.existsBy(TaskList, { id }))) {
      if ((await this.lists.findOrFail(id)).projectId !== projectId)
        throw new AppBadRequestException(
          ErrorCode.IMPORT_MAPPING_INVALID,
          'Destination list belongs to another project'
        );
    } else {
      await this.lists.create(
        { projectId, name: mapping.list.name, description: plainHtml(source.content ?? '') },
        { id }
      );
      isCreated = true;
      defaultCompletedIds = (await this.lists.get(id)).statuses
        .filter((status) => status.category === StatusCategory.COMPLETED)
        .map((status) => status.id);
    }
    await this.reference('list_destination', key, id, {
      destination: mapping.list,
      defaultCompletedIds,
      createdByImporter: isCreated || saved?.metadata.createdByImporter === true,
    });
    await this.reference('list', `${config.workspaceId}:${source.id}`, id, { source });
    return id;
  }
  private async status(
    listId: string,
    status: ClickupStatus,
    mapping: ListMapping
  ): Promise<string> {
    const { override, name, category, color } = mappedStatus(status, mapping);
    const statuses = (await this.lists.get(listId)).statuses;
    const saved = await this.previous('status', `${listId}:${status.id ?? status.status}`);
    const isFinalized = Boolean(await this.previous('list_statuses', listId));
    const savedTarget =
      isFinalized && !override.id
        ? statuses.find((item) => item.id === saved?.targetId)
        : undefined;
    let target =
      savedTarget ??
      (override.id
        ? statuses.find((item) => item.id === override.id)
        : statuses.find((item) => item.name.toLowerCase() === name.toLowerCase()));
    if (override.id && !target)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_MAPPING_INVALID,
        `Mapped status is outside destination list: ${override.id}`
      );
    if (!target)
      target = await this.lists.createStatus(
        listId,
        await this.validation.transform(
          { name, color, category },
          { type: 'body', metatype: CreateStatusDto }
        )
      );
    else if (
      !override.id &&
      !isFinalized &&
      (target.color !== color || target.category !== category)
    )
      target = await this.lists.updateStatus(target.id, { color, category });
    await this.reference('status', `${listId}:${status.id ?? status.status}`, target.id, {
      source: status,
      mapping: override,
    });
    return target.id;
  }
  private async field(
    projectId: string,
    source: ClickupField,
    mapping: ListMapping,
    formula?: FormulaTranslation
  ): Promise<FieldResponse | null> {
    const override = mapping.fieldMapping?.[source.id] ?? {};
    const key = `${projectId}:${source.id}`;
    if (override.skip) {
      await this.reference('field', key, null, { source, skipped: true });
      return null;
    }
    const definition: {
      name: string;
      type: CustomFieldType;
      config: CustomFieldConfig;
      formula?: string;
    } = fieldDefinition(source, override);
    if (formula?.expression) {
      definition.type = CustomFieldType.FORMULA;
      definition.formula = formula.expression;
      definition.config = {
        precision: source.type_config?.precision ?? 2,
        ...(override.type === 'currency'
          ? { currency: source.type_config?.currency_type ?? 'EUR' }
          : {}),
      };
    }
    const previous = await this.previous('field', key);
    const id = override.id ?? previous?.targetId ?? sourceUuid('field', key);
    if (previous?.targetId && previous.targetId !== id)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_MAPPING_INVALID,
        `Field mapping changed for ${source.id}`
      );
    let field: FieldResponse;
    if (override.id || (await this.db.manager.existsBy(CustomFieldDefinition, { id }))) {
      const existing = await this.fields.findOrFail(id);
      if (existing.projectId !== projectId || existing.type !== definition.type)
        throw new AppBadRequestException(
          ErrorCode.IMPORT_MAPPING_INVALID,
          `Mapped field ${id} has a different project or type`
        );
      if (
        existing.type === CustomFieldType.CURRENCY &&
        existing.config.currency !== definition.config.currency
      )
        throw new AppBadRequestException(
          ErrorCode.IMPORT_MAPPING_INVALID,
          `Currency mismatch for field ${source.id}; automatic conversion is not supported`
        );
      // Keep existing options and add newly discovered source options without erasing local choices.
      const config =
        definition.type === CustomFieldType.SELECT
          ? {
              options: [
                ...(existing.config.options ?? []),
                ...(definition.config.options ?? []).filter(
                  (option) => !existing.config.options?.some((item) => item.id === option.id)
                ),
              ],
            }
          : existing.config;
      field = await this.fields.update(id, { config });
    } else
      field = await this.fields.create(
        projectId,
        await this.validation.transform(definition, { type: 'body', metatype: CreateFieldDto }),
        { id }
      );
    await this.reference('field', key, field.id, { source, mapping: override });
    return field;
  }

  private async resolveFields(
    selectedLists: SnapshotList[],
    projectIds: Map<string, string>,
    report: ImportReport,
    warn: (message: string) => void
  ): Promise<Map<string, Map<string, FieldResponse | null>>> {
    const definitions = new Map(
      selectedLists.map((selected) => [selected.source.id, sourceFields(selected)])
    );
    const resolved = new Map(
      selectedLists.map((selected) => [selected.source.id, new Map<string, FieldResponse | null>()])
    );
    const visiting = new Set<string>();
    const cyclic = new Set<string>();
    const resolve = async (
      selected: SnapshotList,
      source: ClickupField
    ): Promise<FieldResponse | null> => {
      const cache = resolved.get(selected.source.id)!;
      if (cache.has(source.id)) return cache.get(source.id)!;
      const projectId = projectIds.get(selected.source.id)!;
      const key = `${selected.source.id}:${source.id}`;
      if (visiting.has(key)) {
        for (const id of visiting) cyclic.add(id);
        return null;
      }
      visiting.add(key);
      const override = selected.mapping.fieldMapping?.[source.id] ?? {};
      let translation: FormulaTranslation | undefined;
      let field: FieldResponse | null;
      if (source.type === 'formula' && !override.skip) {
        const previous = await this.previous('field', `${projectId}:${source.id}`);
        const id =
          override.id ?? previous?.targetId ?? sourceUuid('field', `${projectId}:${source.id}`);
        const existing = await this.db.manager.findOneBy(CustomFieldDefinition, { id });
        if (previous?.targetId && previous.targetId !== id)
          throw new AppBadRequestException(
            ErrorCode.IMPORT_MAPPING_INVALID,
            `Field mapping changed for ${source.id}`
          );
        if (existing?.projectId !== undefined && existing.projectId !== projectId)
          throw new AppBadRequestException(
            ErrorCode.IMPORT_MAPPING_INVALID,
            `Mapped field ${id} has a different project`
          );
        if (existing?.type === CustomFieldType.FORMULA) {
          await this.fields.findOrFail(id);
          field = toFieldResponse(existing);
          await this.reference('field', `${projectId}:${source.id}`, id, {
            source,
            mapping: override,
          });
          translation = { expression: existing.formula, reason: null };
        } else {
          if (existing || override.id) {
            translation = {
              expression: null,
              reason: override.id
                ? 'explicit destination is a static field'
                : 'previous import created a static field; implicit conversion is disabled',
            };
          } else {
            // Validate syntax before resolving dependencies, then translate with real destination keys.
            translation = translateFormula(source, () => ({
              key: 'placeholder',
              type: CustomFieldType.NUMBER,
            }));
            if (translation.expression) {
              const references = new Map<string, FieldResponse | null>();
              for (const sourceId of formulaReferences(source)) {
                const owner = definitions.get(selected.source.id)!.has(sourceId)
                  ? selected
                  : selectedLists.find(
                      (entry) =>
                        projectIds.get(entry.source.id) === projectId &&
                        definitions.get(entry.source.id)!.has(sourceId)
                    );
                references.set(
                  sourceId,
                  owner
                    ? await resolve(owner, definitions.get(owner.source.id)!.get(sourceId)!)
                    : null
                );
              }
              translation = cyclic.has(key)
                ? { expression: null, reason: 'cyclic formula dependency' }
                : translateFormula(source, (sourceId) => references.get(sourceId) ?? null);
            }
          }
          if (
            translation.expression &&
            override.type &&
            !['number', 'currency'].includes(override.type)
          )
            warn(
              `field ${source.id}: mapping type ${override.type} ignored for executable formula`
            );
          field = await this.field(projectId, source, selected.mapping, translation);
        }
        report.formulas.push({
          sourceId: source.id,
          target: destinationKey(selected.mapping),
          name: field!.name,
          expression: translation.expression,
          fallbackReason: translation.reason,
        });
        if (translation.reason) warn(formulaWarning(source.id, translation.reason));
      } else {
        field = await this.field(projectId, source, selected.mapping);
        if (source.type === 'formula')
          report.formulas.push({
            sourceId: source.id,
            target: destinationKey(selected.mapping),
            name: override.name ?? source.name,
            expression: null,
            fallbackReason: 'explicitly skipped',
          });
      }
      cache.set(source.id, field);
      visiting.delete(key);
      return field;
    };
    for (const selected of selectedLists)
      for (const source of definitions.get(selected.source.id)!.values())
        await resolve(selected, source);
    return resolved;
  }

  private transactionalLists(manager: EntityManager): ListService {
    // Bind the existing domain service to this transaction without opening another connection.
    const scopedDb = new Proxy(this.db, {
      get: (target, property, receiver) =>
        property === 'manager' ? manager : Reflect.get(target, property, receiver),
    });
    const access = new AccessService(scopedDb);
    return new ListService(
      access,
      scopedDb,
      manager.getRepository(TaskList),
      manager.getRepository(ListStatus),
      manager.getRepository(ListColumn),
      this.projects,
      new ActivityService(access, manager.getRepository(TaskActivity))
    );
  }

  private async applyStatuses(
    listId: string,
    mappedIds: string[],
    report: ImportReport,
    target: string,
    warn: (message: string) => void
  ): Promise<void> {
    const provenance = await this.db.manager.find(ImportReference, {
      where: { sourceSystem: 'clickup', kind: 'list_destination', targetId: listId },
    });
    const created = provenance.find((entry) => entry.metadata.createdByImporter === true);
    if (!created || (await this.previous('list_statuses', listId))) return;
    const defaultIds = Array.isArray(created.metadata.defaultCompletedIds)
      ? created.metadata.defaultCompletedIds.filter((id): id is string => typeof id === 'string')
      : [];
    const removed: string[] = [];
    await this.db.transaction(async (manager) => {
      const lists = this.transactionalLists(manager);
      let statuses = (await lists.get(listId)).statuses;
      for (const status of statuses) {
        if (!defaultIds.includes(status.id) || status.category !== StatusCategory.COMPLETED)
          continue;
        if (
          !statuses.some(
            (other) => other.id !== status.id && other.category === StatusCategory.COMPLETED
          )
        )
          continue;
        if (await manager.existsBy(Task, { statusId: status.id })) continue;
        await lists.deleteStatus(status.id, undefined, IMPORT_ACTOR);
        removed.push(status.name);
        statuses = statuses.filter((other) => other.id !== status.id);
      }
      const ordered = orderStatuses(statuses, mappedIds);
      let previousId: string | null = null;
      for (const status of ordered) {
        await lists.updateStatus(status.id, { anchor: { previousId } });
        previousId = status.id;
      }
      await manager.save(ImportReference, {
        sourceSystem: 'clickup',
        kind: 'list_statuses',
        sourceId: listId,
        targetId: listId,
        metadata: { removed, order: ordered.map((status) => status.id) },
      });
    });
    const actual = (await this.lists.get(listId)).statuses;
    const preview = report.statuses.find((entry) => entry.target === target);
    if (preview) {
      preview.order = actual.map(({ name, category }) => ({ name, category }));
      preview.removableDefaults = [];
    }
    for (const name of removed)
      warn(`List ${target}: removed empty default completed status "${name}"`);
  }

  private async applyLayout(
    listId: string,
    selected: SnapshotList,
    fields: Map<string, FieldResponse | null>,
    warn: (message: string) => void
  ): Promise<void> {
    const provenance = await this.db.manager.find(ImportReference, {
      where: { sourceSystem: 'clickup', kind: 'list_destination', targetId: listId },
    });
    if (!provenance.some((entry) => entry.metadata.createdByImporter === true)) return;
    if (await this.previous('list_layout', listId)) return;
    const list = await this.lists.get(listId);
    const definitions = await this.db.manager.findBy(CustomFieldDefinition, {
      projectId: list.projectId,
    });
    const assigneeId = sourceUuid('field', `${list.projectId}:assignees`);
    const columns = list.columns.map((column) => {
      const field = definitions.find((field) => field.id === column.fieldId);
      return { ...column, name: field?.name ?? column.builtin ?? '', type: field?.type };
    });
    const resolved = resolveLayout(
      columns,
      selected.view,
      new Map([...fields].map(([sourceId, field]) => [sourceId, field?.id ?? null])),
      assigneeId,
      destinationKey(selected.mapping),
      warn
    );
    await this.db.transaction(async (manager) => {
      const lists = this.transactionalLists(manager);
      let previousId: string | null = null;
      for (const column of resolved) {
        const changes = await this.validation.transform(
          {
            isVisible: column.isVisible,
            width: column.width,
            aggregation: column.aggregation,
            anchor: { previousId },
          },
          { type: 'body', metatype: UpdateColumnDto }
        );
        await lists.updateColumn(listId, column.id, changes);
        previousId = column.id;
      }
      await manager.save(ImportReference, {
        sourceSystem: 'clickup',
        kind: 'list_layout',
        sourceId: listId,
        targetId: listId,
        metadata: { sourceListId: selected.source.id, view: selected.view },
      });
    });
  }

  async apply(
    config: ImportConfig,
    snapshot: ImportSnapshot,
    client: ClickupClient
  ): Promise<ImportReport> {
    const report: ImportReport = {
      dryRun: false,
      workspaceId: config.workspaceId,
      spaces: snapshot.hierarchy.spaces.length,
      folders: snapshot.hierarchy.folders.length,
      discoveredLists: snapshot.hierarchy.lists.length,
      lists: [],
      subtasksByDestination: [],
      layouts: [],
      statuses: [],
      formulas: [],
      imported: 0,
      skipped: 0,
      warnings: [],
    };
    const importDate = zonedClock(
      new Date(),
      process.env.NOTIFICATIONS_TIMEZONE ?? 'Europe/Rome'
    ).date;
    const sourceDates = new Map<string, { createdAt: Date; updatedAt: Date }>();
    const warn = (message: string) => {
      if (!report.warnings.includes(message)) report.warnings.push(message);
    };
    // A session advisory lock serializes import processes, including crashes and resumed runs.
    const runner = this.db.createQueryRunner();
    let hasLock = false;
    try {
      await runner.connect();
      const [lock]: { locked: boolean }[] = await runner.query(
        "SELECT pg_try_advisory_lock(hashtext('panda-tasker:clickup-import')) AS locked"
      );
      hasLock = lock.locked;
      if (!hasLock)
        throw new AppConflictException(
          ErrorCode.IMPORT_IN_PROGRESS,
          'Another ClickUp import is running'
        );
      for (const kind of ['spaces', 'folders', 'lists'] as const) {
        for (const source of snapshot.hierarchy[kind])
          await this.reference(
            `source_${kind}`,
            `${config.workspaceId}:${String(source.id)}`,
            null,
            { source }
          );
      }
      const ordered = new Map<string, { listId: string; parentId: string | null; ids: string[] }>();
      const parents = subtaskParents(config, snapshot, warn);
      const layouts = new Map<
        string,
        { selected: SnapshotList; fields: Map<string, FieldResponse | null> }
      >();
      const selectedLists = orderedSources(config, snapshot.lists);
      const projectIds = new Map<string, string>();
      const listIds = new Map<string, string>();
      const statusIds = new Map<string, string[]>();
      for (const selected of selectedLists) {
        const projectId = await this.project(config, selected.mapping);
        const listId = await this.list(config, selected, projectId);
        projectIds.set(selected.source.id, projectId);
        listIds.set(selected.source.id, listId);
        const ids = statusIds.get(listId) ?? [];
        for (const status of sourceStatuses(selected, config.subtasks === 'exclude')) {
          const saved = await this.previous('status', `${listId}:${status.id ?? status.status}`);
          // A removed empty default must not be recreated by a declaration on a rerun.
          if (
            saved?.targetId &&
            (await this.previous('list_statuses', listId)) &&
            !(await this.db.manager.existsBy(ListStatus, { id: saved.targetId }))
          )
            continue;
          ids.push(await this.status(listId, status, selected.mapping));
        }
        statusIds.set(listId, ids);
      }
      const resolvedFields = await this.resolveFields(selectedLists, projectIds, report, warn);
      const resolvedReport = createReport(config, snapshot, false, {
        resolved: resolvedFields,
        formulas: report.formulas,
      });
      Object.assign(report, resolvedReport, {
        warnings: [...new Set([...report.warnings, ...resolvedReport.warnings])],
      });
      for (const isChildPhase of [false, true])
        for (const selected of selectedLists) {
          const projectId = projectIds.get(selected.source.id)!;
          const listId = listIds.get(selected.source.id)!;
          const definitions = sourceFields(selected);
          const fields = resolvedFields.get(selected.source.id)!;
          const assigneeId = sourceUuid('field', `${projectId}:assignees`);
          if (!(await this.db.manager.existsBy(CustomFieldDefinition, { id: assigneeId })))
            await this.fields.create(
              projectId,
              { name: 'ClickUp assignees', type: CustomFieldType.TEXT },
              { id: assigneeId }
            );
          await this.reference('field', `${projectId}:assignees`, assigneeId, {
            source: 'ClickUp assignees as text',
          });
          if (selected.view && !layouts.has(listId)) layouts.set(listId, { selected, fields });
          const entries = [...selected.tasks].sort(
            (a, b) =>
              new Decimal(String(a.task.orderindex ?? '0')).comparedTo(
                String(b.task.orderindex ?? '0')
              ) || a.task.id.localeCompare(b.task.id)
          );
          for (const entry of entries) {
            const { task, comments } = entry;
            if (task.parent && config.subtasks === 'exclude') continue;
            if (Boolean(parents.get(task.id)) !== isChildPhase) continue;
            const parentId = parents.get(task.id)
              ? sourceUuid('task', parents.get(task.id)!)
              : null;
            const previous = await this.previous('task', task.id);
            const existing = await this.db.manager.findOneBy(Task, {
              sourceSystem: 'clickup',
              sourceId: task.id,
            });
            const id = existing?.id ?? sourceUuid('task', task.id);
            const groupKey = `${listId}:${parentId ?? ''}`;
            const group = ordered.get(groupKey) ?? { listId, parentId, ids: [] };
            if (!group.ids.includes(id)) group.ids.push(id);
            ordered.set(groupKey, group);
            const hash = fingerprint({
              timestampVersion: 2,
              entry,
              mapping: selected.mapping,
              fields: [...definitions.values()],
              subtasks: config.subtasks ?? 'nest',
              hierarchyVersion: 1,
              parentId,
              assigneeMapping: config.assigneeMapping,
            });
            const createdAt = timestamp(task.date_created) ?? existing?.createdAt ?? new Date();
            const updatedAt = timestamp(task.date_updated) ?? existing?.updatedAt ?? createdAt;
            if (!task.date_created) warn(`Task ${task.id}: source creation timestamp unavailable`);
            if (!task.date_updated) warn(`Task ${task.id}: source update timestamp unavailable`);
            sourceDates.set(id, { createdAt, updatedAt });
            if (existing && existing.listId !== listId)
              throw new AppBadRequestException(
                ErrorCode.IMPORT_MAPPING_INVALID,
                `Task ${task.id} has a different destination; move explicitly before resuming`
              );
            if (
              previous?.metadata.fingerprint === hash &&
              previous.metadata.complete === true &&
              existing
            ) {
              report.skipped++;
              continue;
            }
            const statusId = await this.status(listId, task.status, selected.mapping);
            statusIds.get(listId)!.push(statusId);
            const tagIds: string[] = [];
            for (const tag of task.tags ?? []) {
              const target = await this.tags.findOrCreate(projectId, {
                name: tag.name,
                color: tag.tag_bg ?? tag.tag_fg,
              });
              tagIds.push(target.id);
              await this.reference('tag', `${projectId}:${tag.name}`, target.id, { source: tag });
            }
            const values: Record<string, unknown> = {
              // A field omitted by ClickUp has been cleared. Replace imported values only;
              // unrelated local fields are left to the domain service's patch semantics.
              ...Object.fromEntries(
                [...fields.values()]
                  .filter(
                    (field): field is FieldResponse =>
                      field !== null && field.type !== CustomFieldType.FORMULA
                  )
                  .map((field) => [field.id, null])
              ),
              [assigneeId]: (task.assignees ?? []).map(author).join(', '),
            };
            const assignedFields = new Set([assigneeId]);
            for (const field of task.custom_fields ?? []) {
              const target = fields.get(field.id);
              if (target && target.type !== CustomFieldType.FORMULA) {
                if (assignedFields.has(target.id))
                  throw new AppBadRequestException(
                    ErrorCode.IMPORT_MAPPING_INVALID,
                    `Multiple source fields map to ${target.id} on task ${task.id}`
                  );
                assignedFields.add(target.id);
                values[target.id] = fieldValue(
                  { ...definitions.get(field.id), ...field },
                  target,
                  warn
                );
              }
            }
            const assigneeIds: string[] = [];
            const unmapped: string[] = [];
            for (const assignee of task.assignees ?? []) {
              const email = assignee.email?.trim().toLowerCase() ?? '';
              const mapped = Object.hasOwn(config.assigneeMapping ?? {}, email)
                ? config.assigneeMapping![email]
                : email;
              const user = mapped
                ? await this.db.manager.findOneBy(User, {
                    email: mapped.toLowerCase(),
                    isActive: true,
                  })
                : null;
              if (
                user &&
                (user.isAdmin ||
                  (await this.db.manager.existsBy(ProjectMember, { projectId, userId: user.id })))
              )
                assigneeIds.push(user.id);
              else {
                unmapped.push(author(assignee));
                warn(
                  `Task ${task.id}: unmapped assignee ${author(assignee)} (existing active project member or admin required)`
                );
              }
            }
            const note = unmapped.length
              ? `<p>ClickUp — assegnatari non mappati: ${unmapped.map((name) => name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')).join(', ')}</p>`
              : '';
            const input = {
              parentId,
              listId,
              title: task.name,
              description: descriptionHtml(task) + note,
              assigneeIds,
              statusId,
              values,
              tagIds,
              startDate: clickupDate(
                task.start_date,
                warn,
                `task ${task.id} start`,
                task.start_date_time
              ),
              dueDate: clickupDate(task.due_date, warn, `task ${task.id} due`, task.due_date_time),
            };
            await this.validation.transform(input, { type: 'body', metatype: CreateTaskDto });
            if (!existing)
              await this.tasks.create(
                input,
                { name: author(task.creator), origin: ActivityOrigin.IMPORT },
                { id, sourceId: task.id }
              );
            else {
              await this.tasks.update(id, input, IMPORT_ACTOR);
              const current = await this.tasks.get(id);
              await this.tasks.changeTags(
                id,
                { add: tagIds, remove: current.tagIds.filter((tagId) => !tagIds.includes(tagId)) },
                IMPORT_ACTOR
              );
            }
            if (Boolean(task.archived) !== Boolean(existing?.archivedAt))
              await this.tasks.setArchived(id, Boolean(task.archived), IMPORT_ACTOR);
            await this.db.manager.update(
              Task,
              { id },
              {
                createdAt,
                updatedAt,
                sourceAuthor: sourceAuthor(task.creator),
                createdBy: author(task.creator),
                importPastDueDate:
                  existing?.importPastDueDate ??
                  (input.dueDate && input.dueDate < importDate ? input.dueDate : null),
                archivedAt: task.archived ? (timestamp(task.date_archived) ?? updatedAt) : null,
                completedAt:
                  (await this.lists.statusInList(listId, statusId, this.db.manager)).category ===
                  StatusCategory.COMPLETED
                    ? (timestamp(task.date_closed) ??
                      timestamp(task.date_done) ??
                      existing?.completedAt ??
                      updatedAt)
                    : null,
              }
            );
            if (task.archived && !task.date_archived)
              warn(
                `Task ${task.id}: archive timestamp unavailable; original updated date retained as archive marker`
              );
            await this.db.transaction(async (manager) => {
              await manager.delete(TaskActivity, { taskId: id, origin: ActivityOrigin.IMPORT });
              await manager.insert(TaskActivity, {
                id: sourceUuid('activity', task.id),
                taskId: id,
                type: ActivityType.TASK_CREATED,
                actor: (task.creator?.username ?? author(task.creator)).slice(0, 160),
                origin: ActivityOrigin.IMPORT,
                createdAt,
                payload: {
                  message: 'Imported from ClickUp',
                  sourceAuthor: sourceAuthor(task.creator),
                  historyAvailable: false,
                },
              });
            });
            await this.reference('task', task.id, id, {
              source: task,
              fingerprint: hash,
              complete: false,
            });
            for (const comment of comments) {
              const commentId = sourceUuid('comment', `${task.id}:${comment.id}`);
              if (
                !(await this.db.manager.exists(TaskComment, {
                  where: { id: commentId },
                  withDeleted: true,
                }))
              ) {
                const body =
                  comment.comment_text ??
                  comment.comment?.map((part) => part.text ?? '').join('') ??
                  '';
                if (!body.trim()) {
                  warn(
                    `comment ${comment.id}: no textual content; original object retained in journal`
                  );
                } else
                  await this.comments.create(
                    id,
                    (
                      (await this.validation.transform(
                        { body: plainHtml(body) },
                        { type: 'body', metatype: CommentDto }
                      )) as CommentDto
                    ).body,
                    { name: author(comment.user), origin: ActivityOrigin.IMPORT },
                    {
                      id: commentId,
                      sourceId: comment.id,
                      createdAt: timestamp(comment.date) ?? new Date(),
                    }
                  );
              }
              if (
                await this.db.manager.exists(TaskComment, {
                  where: { id: commentId },
                  withDeleted: true,
                })
              ) {
                const editedAt = timestamp(comment.date_edited ?? comment.date_updated);
                const body = sanitizeRichText(
                  plainHtml(
                    comment.comment_text ??
                      comment.comment?.map((part) => part.text ?? '').join('') ??
                      ''
                  )
                );
                await this.db.manager.update(
                  TaskComment,
                  { id: commentId },
                  {
                    createdAt: timestamp(comment.date) ?? createdAt,
                    updatedAt: editedAt ?? timestamp(comment.date) ?? createdAt,
                    editedAt,
                    author: author(comment.user),
                    sourceAuthor: sourceAuthor(comment.user),
                    body,
                    bodySearchText: richTextSearchText(body),
                  }
                );
              }
              await this.reference(
                'comment',
                `${task.id}:${comment.id}`,
                (await this.db.manager.exists(TaskComment, {
                  where: { id: commentId },
                  withDeleted: true,
                }))
                  ? commentId
                  : null,
                { source: comment }
              );
            }
            for (const attachment of task.attachments ?? []) {
              const attachmentId = sourceUuid('attachment', `${task.id}:${attachment.id}`);
              if (!(await this.db.manager.existsBy(TaskAttachment, { id: attachmentId })))
                await this.attachments.upload(
                  id,
                  await this.validation.transform(
                    {
                      name: attachment.title,
                      mimeType: attachment.mimetype ?? 'application/octet-stream',
                    },
                    { type: 'body', metatype: UploadAttachmentDto }
                  ),
                  await client.download(attachment.url),
                  { name: author(attachment.user), origin: ActivityOrigin.IMPORT },
                  {
                    id: attachmentId,
                    sourceId: attachment.id,
                    createdAt: timestamp(attachment.date) ?? undefined,
                  }
                );
              await this.db.manager.update(
                TaskAttachment,
                { id: attachmentId },
                {
                  createdAt: timestamp(attachment.date) ?? createdAt,
                  uploadedBy: author(attachment.user),
                  sourceAuthor: sourceAuthor(attachment.user),
                }
              );
              await this.reference('attachment', `${task.id}:${attachment.id}`, attachmentId, {
                source: attachment,
              });
            }
            await this.reference('task', task.id, id, {
              source: task,
              fingerprint: hash,
              complete: true,
            });
            report.imported++;
          }
        }
      for (const [listId, ids] of statusIds) {
        const selected = selectedLists.find((entry) => listIds.get(entry.source.id) === listId)!;
        await this.applyStatuses(listId, ids, report, destinationKey(selected.mapping), warn);
        const preview = report.statuses.find(
          (entry) => entry.target === destinationKey(selected.mapping)
        );
        if (preview) {
          preview.order = (await this.lists.get(listId)).statuses.map(({ name, category }) => ({
            name,
            category,
          }));
          preview.removableDefaults = [];
        }
      }
      for (const [listId, { selected, fields }] of layouts)
        await this.applyLayout(listId, selected, fields, warn);
      for (const { listId, parentId, ids } of ordered.values()) {
        const current = (
          await this.db.manager.find(Task, {
            where: { listId, parentTaskId: parentId ?? IsNull() },
            order: { position: 'ASC', id: 'ASC' },
          })
        )
          .filter((task) => ids.includes(task.id))
          .map((task) => task.id);
        if (current.join() === ids.join()) continue;
        let previousId: string | null = null;
        for (const id of ids) {
          const first: string | undefined = previousId
            ? undefined
            : (
                await this.db.manager.find(Task, {
                  where: { listId, parentTaskId: parentId ?? IsNull() },
                  order: { position: 'ASC' },
                  take: 1,
                })
              )[0]?.id;
          if (first !== id)
            await this.tasks.move(id, { anchor: { previousId, nextId: first } }, IMPORT_ACTOR);
          previousId = id;
        }
      }
      // Reordering uses normal domain services, which touch UpdateDateColumn. Restore source dates last.
      for (const [id, dates] of sourceDates) await this.db.manager.update(Task, { id }, dates);
      return report;
    } finally {
      try {
        if (hasLock)
          await runner.query("SELECT pg_advisory_unlock(hashtext('panda-tasker:clickup-import'))");
      } finally {
        await runner.release();
      }
    }
  }
}
