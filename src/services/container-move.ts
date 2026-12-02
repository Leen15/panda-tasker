import { In, type EntityManager } from 'typeorm';
import { CustomFieldDefinition } from '../models/custom-field-definition.entity.js';
import { CustomFieldValue } from '../models/custom-field-value.entity.js';
import { ListColumn } from '../models/list-column.entity.js';
import { ProjectTag } from '../models/project-tag.entity.js';
import { TaskTag } from '../models/task-tag.entity.js';
import { TaskList } from '../models/task-list.entity.js';
import { AppConflictException } from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionAtEnd } from './ordering.js';

export async function lockContainerMoves(manager: EntityManager): Promise<void> {
  await manager.query("SELECT pg_advisory_xact_lock(hashtext('panda-tasker:container-moves'))");
}

// Preserve project-owned metadata instead of leaving foreign project references or
// silently discarding values. Incompatible schemas/assignments abort the transaction.
export async function transferProjectMetadata(
  manager: EntityManager,
  sourceProjectId: string,
  targetProjectId: string,
  taskIds: string[]
): Promise<Map<string, string>> {
  await manager.query('SELECT pg_advisory_xact_lock(62106002)');
  const invalidAssignees: { id: string }[] = taskIds.length
    ? await manager.query(
        `SELECT a.user_id AS id FROM task_assignees a JOIN users u ON u.id = a.user_id
     WHERE a.task_id = ANY($1::uuid[]) AND (NOT u.is_active OR
       (NOT u.is_admin AND NOT EXISTS (SELECT 1 FROM project_members pm WHERE pm.user_id = u.id AND pm.project_id = $2)))`,
        [taskIds, targetProjectId]
      )
    : [];
  if (invalidAssignees.length)
    throw new AppConflictException(
      ErrorCode.ASSIGNEE_NOT_IN_PROJECT,
      'All assignees must have access to the destination project'
    );
  const references = new Map<string, string>();
  const sourceFields = await manager.find(CustomFieldDefinition, {
    where: { projectId: sourceProjectId },
    order: { position: 'ASC', id: 'ASC' },
  });
  const targetFields = await manager.findBy(CustomFieldDefinition, { projectId: targetProjectId });
  const targetLists = await manager.findBy(TaskList, { projectId: targetProjectId });
  for (const source of sourceFields) {
    let target = targetFields.find((field) => field.key === source.key);
    if (
      target &&
      (target.type !== source.type ||
        target.formula !== source.formula ||
        JSON.stringify(target.config) !== JSON.stringify(source.config) ||
        Boolean(target.archivedAt) !== Boolean(source.archivedAt))
    ) {
      throw new AppConflictException(
        ErrorCode.FIELD_CONFIG_INVALID,
        'Destination field with the same key has incompatible settings',
        { fieldKey: source.key }
      );
    }
    if (!target) {
      target = await manager.save(
        manager.create(CustomFieldDefinition, {
          projectId: targetProjectId,
          key: source.key,
          name: source.name,
          type: source.type,
          config: source.config,
          formula: source.formula,
          archivedAt: source.archivedAt,
          position: await positionAtEnd(manager, CustomFieldDefinition, {
            projectId: targetProjectId,
          }),
        })
      );
      targetFields.push(target);
      for (const list of targetLists)
        await manager.insert(ListColumn, {
          listId: list.id,
          fieldId: target.id,
          isVisible: false,
          position: await positionAtEnd(manager, ListColumn, { listId: list.id }),
        });
    }
    references.set(source.id, target.id);
    if (taskIds.length)
      await manager.update(
        CustomFieldValue,
        {
          taskId: In(taskIds),
          fieldId: source.id,
        },
        { fieldId: target.id }
      );
  }
  const sourceTags = taskIds.length
    ? await manager
        .createQueryBuilder(ProjectTag, 'tag')
        .where('tag.projectId = :sourceProjectId', { sourceProjectId })
        .andWhere(
          'EXISTS (SELECT 1 FROM task_tags tt WHERE tt.tag_id = tag.id AND tt.task_id = ANY(:taskIds::uuid[]))',
          { taskIds }
        )
        .getMany()
    : [];
  const targetTags = sourceTags.length
    ? await manager.findBy(ProjectTag, {
        projectId: targetProjectId,
        normalizedName: In(sourceTags.map((tag) => tag.normalizedName)),
      })
    : [];
  const targetTagsByName = new Map(targetTags.map((tag) => [tag.normalizedName, tag]));
  for (const source of sourceTags) {
    let target = targetTagsByName.get(source.normalizedName);
    if (!target)
      target = await manager.save(
        manager.create(ProjectTag, {
          projectId: targetProjectId,
          name: source.name,
          normalizedName: source.normalizedName,
          color: source.color,
        })
      );
    references.set(source.id, target.id);
    if (taskIds.length)
      await manager.update(
        TaskTag,
        { taskId: In(taskIds), tagId: source.id },
        { tagId: target.id }
      );
  }
  return references;
}

export function remapReferences<T>(value: T, references: Map<string, string>): T {
  if (typeof value === 'string') return (references.get(value) ?? value) as T;
  if (Array.isArray(value))
    return value.map((item: unknown) => remapReferences(item, references)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]: [string, unknown]) => [
        key,
        remapReferences(item, references),
      ])
    ) as T;
  return value;
}
