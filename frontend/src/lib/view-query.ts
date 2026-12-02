import { isCalendarDate } from './calendar-date';
import type { FieldFilter, TaskQuery } from './types';
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
function ids(value: unknown): string[] | undefined {
  return Array.isArray(value) ? [...new Set(value.filter(isId))] : undefined;
}
function isDate(value: unknown): value is string {
  return typeof value === 'string' && isCalendarDate(value);
}
const SORT_COLUMNS = [
  'title',
  'status',
  'tags',
  'start_date',
  'due_date',
  'created_at',
  'updated_at',
];
const OPS: FieldFilter['op'][] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'is_empty',
  'is_not_empty',
];
export function readTaskQuery(value: unknown): TaskQuery | undefined {
  if (!isRecord(value)) return undefined;
  const query: TaskQuery = {};
  if (typeof value.groupByStatus === 'boolean') query.groupByStatus = value.groupByStatus;
  if (typeof value.search === 'string') query.search = value.search.slice(0, 200);
  if (ids(value.statusIds)) query.statusIds = ids(value.statusIds);
  if (ids(value.assigneeIds)) query.assigneeIds = ids(value.assigneeIds);
  if (typeof value.assignedToMe === 'boolean') query.assignedToMe = value.assignedToMe;
  if (ids(value.tagIds)) query.tagIds = ids(value.tagIds);
  if (value.statusCategory === 'active' || value.statusCategory === 'completed')
    query.statusCategory = value.statusCategory;
  if (value.tagMode === 'any' || value.tagMode === 'all' || value.tagMode === 'none')
    query.tagMode = value.tagMode;
  if (isDate(value.dueFrom)) query.dueFrom = value.dueFrom;
  if (isDate(value.dueTo)) query.dueTo = value.dueTo;
  if (typeof value.hasDueDate === 'boolean') query.hasDueDate = value.hasDueDate;
  if (Array.isArray(value.sort))
    query.sort = value.sort.flatMap((item: unknown) =>
      isRecord(item) &&
      typeof item.column === 'string' &&
      (SORT_COLUMNS.includes(item.column) || isId(item.column)) &&
      (item.direction === 'asc' || item.direction === 'desc')
        ? [{ column: item.column, direction: item.direction }]
        : []
    );
  if (Array.isArray(value.fieldFilters))
    query.fieldFilters = value.fieldFilters.flatMap((item: unknown) => {
      if (!isRecord(item) || !isId(item.fieldId) || !OPS.includes(item.op as FieldFilter['op']))
        return [];
      if (
        item.value !== undefined &&
        item.value !== null &&
        typeof item.value !== 'string' &&
        typeof item.value !== 'boolean'
      )
        return [];
      if (item.op !== 'is_empty' && item.op !== 'is_not_empty' && item.value == null) return [];
      return [{ fieldId: item.fieldId, op: item.op as FieldFilter['op'], value: item.value }];
    });
  return query;
}
export function viewSearch(search: Record<string, unknown>): {
  task?: string;
  views?: Record<string, TaskQuery>;
} {
  const views = isRecord(search.views)
    ? Object.fromEntries(
        Object.entries(search.views).flatMap(([id, value]) => {
          const query = readTaskQuery(value);
          return isId(id) && query ? [[id, query]] : [];
        })
      )
    : undefined;
  return { task: typeof search.task === 'string' ? search.task : undefined, views };
}
