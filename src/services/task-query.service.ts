import { taskDescriptionPreview } from '../utils/rich-text.js';
import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, type EntityManager } from 'typeorm';
import {
  CustomFieldType,
  NUMERIC_FIELD_TYPES,
  type CustomFieldDefinition,
} from '../models/custom-field-definition.entity.js';
import { AggregationType, BuiltinColumn, ListColumn } from '../models/list-column.entity.js';
import { AppBadRequestException } from '../utils/app-exception.js';
import { parseDecimal } from '../utils/decimal.js';
import { ErrorCode } from '../utils/error-codes.js';
import { CustomFieldService, isValidDate, type FieldValue } from './custom-field.service.js';
import { ListService } from './list.service.js';
import { findTaskIdByCode } from './task-codes.js';

export type TagMode = 'any' | 'all' | 'none';
export type FieldFilterOperator =
  'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_empty' | 'is_not_empty';
export type FieldFilter = {
  fieldId: string;
  op: FieldFilterOperator;
  value?: string | boolean | null;
};
export type SortSpec = { column: string; direction: 'asc' | 'desc' };

export type TaskQuery = {
  assigneeIds?: string[];
  assignedToMe?: boolean;
  search?: string;
  statusIds?: string[];
  statusCategory?: 'active' | 'completed';
  tagIds?: string[];
  tagMode?: TagMode;
  dueFrom?: string;
  dueTo?: string;
  hasDueDate?: boolean;
  fieldFilters?: FieldFilter[];
  archived?: 'exclude' | 'only' | 'include';
  sort?: SortSpec[];
  groupByStatus?: boolean;
  limit?: number;
  offset?: number;
};

export type TaskRow = {
  id: string;
  code: string;
  listId: string;
  parentId: string | null;
  parentTitle: string | null;
  subtaskCount: number;
  groupStatusId: string;
  statusId: string;
  title: string;
  hasDescription: boolean;
  descriptionPreview: string;
  position: string;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tagIds: string[];
  assigneeIds: string[];
  values: Record<string, FieldValue>;
  commentCount: number;
  attachmentCount: number;
};

export type AggregateValues = Record<string, string | null>;

export type TaskQueryResult = {
  tasks: TaskRow[];
  total: number;
  limit: number;
  offset: number;
  aggregates: {
    // Keyed by list column id.
    total: AggregateValues;
    byStatus: Record<string, { count: number; values: AggregateValues }>;
  };
};

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 1000;

const BUILTIN_SORT: Record<string, string> = {
  [BuiltinColumn.TITLE]: 'LOWER(t.title)',
  [BuiltinColumn.STATUS]: 's.position',
  [BuiltinColumn.TAGS]: `(SELECT array_agg(pt.normalized_name ORDER BY pt.normalized_name)
    FROM task_tags tt JOIN project_tags pt ON pt.id = tt.tag_id WHERE tt.task_id = t.id)`,
  [BuiltinColumn.START_DATE]: 't.start_date',
  [BuiltinColumn.DUE_DATE]: 't.due_date',
  [BuiltinColumn.CREATED_AT]: 't.created_at',
  [BuiltinColumn.UPDATED_AT]: 't.updated_at',
};

// Collects positional parameters while SQL is assembled.
class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

type RawRow = Record<string, unknown>;

type QueryParts = {
  from: string;
  where: string[];
  fieldSql: Map<string, string>;
  fields: CustomFieldDefinition[];
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function iso(value: unknown): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

@Injectable()
export class TaskQueryService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly listService: ListService,
    private readonly fieldService: CustomFieldService
  ) {}

  async query(listId: string, query: TaskQuery): Promise<TaskQueryResult> {
    const list = await this.listService.findOrFail(listId);
    const params = new Params();
    const parts = await this.baseParts(list.projectId, params, this.dataSource.manager);
    parts.where.push(`t.list_id = ${params.add(listId)}`);
    if (query.assignedToMe) {
      const user = await this.access.user();
      parts.where.push(
        `EXISTS (SELECT 1 FROM task_assignees mine WHERE mine.task_id = t.id AND mine.user_id = ${params.add(user.id || '00000000-0000-4000-a000-000000000000')}::uuid)`
      );
    }
    const codeMatch = query.search
      ? await findTaskIdByCode(this.dataSource.manager, query.search)
      : undefined;
    this.applyFilters(parts, params, query, codeMatch);

    const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const offset = Math.max(query.offset ?? 0, 0);
    const order = this.orderBy(parts, { ...query, groupByStatus: false });
    const whereSql = parts.where.join(' AND ');
    // Without an explicit sort, completed groups list the most recently completed tasks first.
    const isCompletionOrder = query.groupByStatus && !query.sort?.length;

    const rowsSql = `WITH matching AS (
      SELECT ${this.selectList(parts)}, ROW_NUMBER() OVER (ORDER BY ${order}) AS sibling_rank
      FROM ${parts.from} WHERE ${whereSql}
    ) SELECT t.*, COALESCE(p.status_id, t.status_id) AS group_status_id
      FROM matching t LEFT JOIN matching p ON p.id = t.parent_task_id
      JOIN list_statuses gs ON gs.id = COALESCE(p.status_id, t.status_id)
      ORDER BY ${query.groupByStatus ? 'gs.position ASC, gs.id ASC,' : ''}
        ${isCompletionOrder ? "CASE WHEN gs.category = 'completed' THEN CASE WHEN p.id IS NULL THEN t.completed_at ELSE p.completed_at END END DESC NULLS LAST," : ''}
        COALESCE(p.sibling_rank, t.sibling_rank),
        CASE WHEN p.id IS NULL THEN 0 ELSE 1 END, t.sibling_rank
      LIMIT ${limit} OFFSET ${offset}`;
    const columns = await this.dataSource.manager.find(ListColumn, { where: { listId } });

    const [rows, aggregates] = await Promise.all([
      this.dataSource.query<RawRow[]>(rowsSql, params.values),
      this.aggregates(parts, whereSql, params, columns),
    ]);
    return {
      tasks: rows.map((row) => this.toRow(row, parts.fields)),
      total: aggregates.count,
      limit,
      offset,
      aggregates: { total: aggregates.total, byStatus: aggregates.byStatus },
    };
  }

  // Loads rows by id within one project (used to return mutation results).
  async rowsByIds(
    projectId: string,
    taskIds: string[],
    manager?: EntityManager
  ): Promise<TaskRow[]> {
    if (!taskIds.length) return [];
    const runner = manager ?? this.dataSource.manager;
    await this.access.project(projectId, runner);
    const params = new Params();
    const parts = await this.baseParts(projectId, params, runner);
    parts.where.push(`t.id = ANY(${params.add(taskIds)}::uuid[])`);
    const rows = await runner.query<RawRow[]>(
      `SELECT ${this.selectList(parts)} FROM ${parts.from} WHERE ${parts.where.join(' AND ')}`,
      params.values
    );
    const byId = new Map(rows.map((row) => [String(row.id), this.toRow(row, parts.fields)]));
    return taskIds.flatMap((id) => byId.get(id) ?? []);
  }

  private async baseParts(
    projectId: string,
    params: Params,
    manager: EntityManager
  ): Promise<QueryParts> {
    const fields = await this.fieldService.projectFields(projectId, manager);
    const aliases = new Map<string, string>();
    const joins: string[] = [];
    fields.forEach((field, index) => {
      if (field.type === CustomFieldType.FORMULA) return;
      const alias = `v${index}`;
      aliases.set(field.id, alias);
      joins.push(
        `LEFT JOIN custom_field_values ${alias} ON ${alias}.task_id = t.id AND ${alias}.field_id = ${params.add(field.id)}::uuid`
      );
    });
    const fieldSql = this.fieldService.buildFieldSql(
      fields,
      (field) => aliases.get(field.id) ?? 'NULL'
    );
    return {
      from: [
        'tasks t',
        'JOIN list_statuses s ON s.id = t.status_id',
        'JOIN task_codes tc ON tc.task_id = t.id AND tc.is_current',
        'JOIN project_codes pc ON pc.project_id = tc.project_id AND pc.is_current',
        ...joins,
      ].join(' '),
      where: [
        `EXISTS (SELECT 1 FROM task_lists scope_list WHERE scope_list.id = t.list_id AND scope_list.project_id = ${params.add(projectId)}::uuid)`,
      ],
      fieldSql,
      fields,
    };
  }

  private selectList(parts: QueryParts): string {
    const fieldColumns = parts.fields.map((field, index) => {
      const sql = parts.fieldSql.get(field.id) ?? 'NULL';
      // Dates are returned as text to avoid timezone conversion by the driver.
      const output = field.type === CustomFieldType.DATE ? `(${sql})::text` : sql;
      return `${output} AS "f${index}"`;
    });
    return [
      't.id',
      "pc.code || '-' || tc.number AS code",
      'ARRAY(SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id = t.id ORDER BY ta.user_id) AS assignee_ids',
      't.list_id',
      't.parent_task_id',
      '(SELECT p.title FROM tasks p WHERE p.id = t.parent_task_id) AS parent_title',
      '(SELECT COUNT(*)::int FROM tasks child WHERE child.parent_task_id = t.id) AS subtask_count',
      't.status_id',
      't.title',
      't.description',
      't.position',
      't.start_date::text AS start_date',
      't.due_date::text AS due_date',
      't.completed_at',
      't.archived_at',
      't.created_at',
      't.updated_at',
      `ARRAY(SELECT tt.tag_id FROM task_tags tt JOIN project_tags pt ON pt.id = tt.tag_id
        WHERE tt.task_id = t.id ORDER BY pt.normalized_name) AS tag_ids`,
      '(SELECT COUNT(*)::int FROM task_comments c WHERE c.task_id = t.id AND c.deleted_at IS NULL) AS comment_count',
      '(SELECT COUNT(*)::int FROM task_attachments a WHERE a.task_id = t.id) AS attachment_count',
      ...fieldColumns,
    ].join(', ');
  }

  private toRow(row: RawRow, fields: CustomFieldDefinition[]): TaskRow {
    const values: Record<string, FieldValue> = {};
    fields.forEach((field, index) => {
      const raw = row[`f${index}`];
      if (raw === null || raw === undefined) {
        values[field.id] = null;
        return;
      }
      if (field.type === CustomFieldType.CHECKBOX) {
        values[field.id] = Boolean(raw);
        return;
      }
      if (NUMERIC_FIELD_TYPES.includes(field.type)) {
        values[field.id] = new Decimal(String(raw)).toFixed();
        return;
      }
      values[field.id] = String(raw);
    });
    const descriptionPreview = taskDescriptionPreview(String(row.description ?? ''));
    return {
      hasDescription: descriptionPreview.length > 0,
      descriptionPreview,
      id: String(row.id),
      code: String(row.code),
      listId: String(row.list_id),
      parentId: (row.parent_task_id as string | null) ?? null,
      parentTitle: (row.parent_title as string | null) ?? null,
      subtaskCount: Number(row.subtask_count ?? 0),
      groupStatusId: String(row.group_status_id ?? row.status_id),
      statusId: String(row.status_id),
      title: String(row.title),
      position: String(row.position),
      startDate: (row.start_date as string | null) ?? null,
      dueDate: (row.due_date as string | null) ?? null,
      completedAt: iso(row.completed_at),
      archivedAt: iso(row.archived_at),
      createdAt: iso(row.created_at) ?? '',
      updatedAt: iso(row.updated_at) ?? '',
      tagIds: (row.tag_ids as string[] | null) ?? [],
      assigneeIds: (row.assignee_ids as string[] | null) ?? [],
      values,
      commentCount: Number(row.comment_count ?? 0),
      attachmentCount: Number(row.attachment_count ?? 0),
    };
  }

  private applyFilters(
    parts: QueryParts,
    params: Params,
    query: TaskQuery,
    codeMatch?: string
  ): void {
    const where = parts.where;
    if (query.assigneeIds?.length)
      where.push(
        `EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ANY(${params.add(query.assigneeIds)}::uuid[]))`
      );
    const archived = query.archived ?? 'exclude';
    if (archived === 'exclude') where.push('t.archived_at IS NULL');
    if (archived === 'only') where.push('t.archived_at IS NOT NULL');

    const search = query.search?.trim();
    if (search) {
      const pattern = params.add(`%${escapeLike(search)}%`);
      const codeCondition = codeMatch ? ` OR t.id = ${params.add(codeMatch)}::uuid` : '';
      where.push(`(t.title ILIKE ${pattern} OR t.description ILIKE ${pattern}${codeCondition})`);
    }
    if (query.statusIds?.length)
      where.push(`t.status_id = ANY(${params.add(query.statusIds)}::uuid[])`);
    if (query.statusCategory) where.push(`s.category = ${params.add(query.statusCategory)}`);

    if (query.tagIds?.length) {
      const tags = params.add(query.tagIds);
      const mode = query.tagMode ?? 'any';
      if (mode === 'any') {
        where.push(
          `EXISTS (SELECT 1 FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = ANY(${tags}::uuid[]))`
        );
      } else if (mode === 'none') {
        where.push(
          `NOT EXISTS (SELECT 1 FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = ANY(${tags}::uuid[]))`
        );
      } else {
        where.push(
          `(SELECT COUNT(DISTINCT tt.tag_id) FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = ANY(${tags}::uuid[])) = ${params.add(new Set(query.tagIds).size)}`
        );
      }
    }

    if (query.dueFrom) where.push(`t.due_date >= ${params.add(this.date(query.dueFrom))}::date`);
    if (query.dueTo) where.push(`t.due_date <= ${params.add(this.date(query.dueTo))}::date`);
    if (query.hasDueDate !== undefined)
      where.push(query.hasDueDate ? 't.due_date IS NOT NULL' : 't.due_date IS NULL');

    for (const filter of query.fieldFilters ?? [])
      where.push(this.fieldFilter(parts, params, filter));
  }

  private date(value: string): string {
    if (!isValidDate(value))
      throw new AppBadRequestException(ErrorCode.VALIDATION_FAILED, `Invalid date: ${value}`);
    return value;
  }

  private fieldFilter(parts: QueryParts, params: Params, filter: FieldFilter): string {
    const field = parts.fields.find((candidate) => candidate.id === filter.fieldId);
    const sql = field ? parts.fieldSql.get(field.id) : undefined;
    if (!field || !sql) {
      throw new AppBadRequestException(
        ErrorCode.FIELD_NOT_IN_PROJECT,
        'Filter field does not belong to the project'
      );
    }
    if (filter.op === 'is_empty') return `(${sql}) IS NULL`;
    if (filter.op === 'is_not_empty') return `(${sql}) IS NOT NULL`;
    const invalid = (): never => {
      throw new AppBadRequestException(
        ErrorCode.VALIDATION_FAILED,
        `Unsupported filter on ${field.name}`
      );
    };
    const value = filter.value;
    if (value === null || value === undefined) return invalid();

    const comparison: Partial<Record<FieldFilterOperator, string>> = {
      eq: '=',
      neq: 'IS DISTINCT FROM',
      gt: '>',
      gte: '>=',
      lt: '<',
      lte: '<=',
    };
    if (field.type === CustomFieldType.TEXT) {
      if (filter.op === 'contains')
        return `(${sql}) ILIKE ${params.add(`%${escapeLike(String(value))}%`)}`;
      if (filter.op === 'eq') return `LOWER(${sql}) = LOWER(${params.add(String(value))})`;
      if (filter.op === 'neq')
        return `LOWER(${sql}) IS DISTINCT FROM LOWER(${params.add(String(value))})`;
      return invalid();
    }
    const operator = comparison[filter.op];
    if (!operator) return invalid();
    if (NUMERIC_FIELD_TYPES.includes(field.type)) {
      const parsed = parseDecimal(value);
      if (!parsed) return invalid();
      return `(${sql}) ${operator} ${params.add(parsed.toFixed())}::numeric`;
    }
    if (field.type === CustomFieldType.DATE) {
      return `(${sql}) ${operator} ${params.add(this.date(String(value)))}::date`;
    }
    if (filter.op !== 'eq' && filter.op !== 'neq') return invalid();
    if (field.type === CustomFieldType.CHECKBOX) {
      if (typeof value !== 'boolean') return invalid();
      // An unset checkbox counts as false.
      return `COALESCE(${sql}, false) ${operator} ${params.add(value)}::boolean`;
    }
    return `(${sql}) ${operator} ${params.add(String(value))}`;
  }

  private orderBy(parts: QueryParts, query: TaskQuery): string {
    const terms: string[] = [];
    if (query.groupByStatus) terms.push('s.position ASC', 's.id ASC');
    for (const sort of query.sort ?? []) {
      const direction = sort.direction === 'desc' ? 'DESC' : 'ASC';
      const expression = Object.hasOwn(BUILTIN_SORT, sort.column)
        ? BUILTIN_SORT[sort.column]
        : parts.fieldSql.get(sort.column);
      if (!expression) {
        throw new AppBadRequestException(
          ErrorCode.QUERY_COLUMN_INVALID,
          `Cannot sort by ${sort.column}`
        );
      }
      terms.push(`${expression} ${direction} NULLS LAST`);
    }
    // Manual order is always the final tie-breaker, so column sorting never loses it.
    terms.push('t.position ASC', 't.id ASC');
    return terms.join(', ');
  }

  private async aggregates(
    parts: QueryParts,
    whereSql: string,
    params: Params,
    columns: ListColumn[]
  ): Promise<{
    count: number;
    total: AggregateValues;
    byStatus: TaskQueryResult['aggregates']['byStatus'];
  }> {
    const selects: string[] = [];
    const keys: string[] = [];
    for (const column of columns) {
      if (column.aggregation === AggregationType.NONE) continue;
      const fieldSql = column.fieldId ? parts.fieldSql.get(column.fieldId) : undefined;
      const field = parts.fields.find((candidate) => candidate.id === column.fieldId);
      let sql: string | null = null;
      if (column.aggregation === AggregationType.COUNT) {
        sql = fieldSql ? `COUNT(${fieldSql})` : 'COUNT(*)';
      } else if (fieldSql && field && NUMERIC_FIELD_TYPES.includes(field.type)) {
        const fn = column.aggregation.toUpperCase();
        sql =
          column.aggregation === AggregationType.AVG
            ? `ROUND(AVG(${fieldSql}), 6)`
            : `${fn}(${fieldSql})`;
      }
      if (!sql) continue;
      keys.push(column.id);
      selects.push(`(${sql})::text AS "a${keys.length - 1}"`);
    }
    const rows = await this.dataSource.query<RawRow[]>(
      `WITH matching AS (SELECT t.id, t.status_id FROM ${parts.from} WHERE ${whereSql})
       SELECT COALESCE(gp.status_id, t.status_id) AS status_id,
        GROUPING(COALESCE(gp.status_id, t.status_id)) AS is_total, COUNT(*)::int AS count
        ${selects.length ? `, ${selects.join(', ')}` : ''}
       FROM ${parts.from} LEFT JOIN matching gp ON gp.id = t.parent_task_id WHERE ${whereSql}
       GROUP BY GROUPING SETS ((COALESCE(gp.status_id, t.status_id)), ())`,
      params.values
    );
    const read = (row: RawRow): AggregateValues =>
      Object.fromEntries(
        keys.map((key, index) => [key, (row[`a${index}`] as string | null) ?? null])
      );
    let total: AggregateValues = Object.fromEntries(keys.map((key) => [key, null]));
    let count = 0;
    const byStatus: TaskQueryResult['aggregates']['byStatus'] = {};
    for (const row of rows) {
      if (Number(row.is_total) === 1) {
        total = read(row);
        count = Number(row.count);
        continue;
      }
      byStatus[String(row.status_id)] = { count: Number(row.count), values: read(row) };
    }
    return { count, total, byStatus };
  }
}
