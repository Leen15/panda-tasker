import {
  NUMERIC_FIELD_TYPES,
  type CustomFieldType,
} from '../../models/custom-field-definition.entity.js';
import { AggregationType, BuiltinColumn } from '../../models/list-column.entity.js';
import type { ColumnResponse } from '../list.service.js';
import type {
  ClickupField,
  ClickupListView,
  ImportConfig,
  ListMapping,
  SnapshotList,
} from './types.js';

export type LayoutColumn = Omit<ColumnResponse, 'position'> & {
  name: string;
  type?: CustomFieldType;
};

export function destinationKey(mapping: ListMapping): string {
  return mapping.list.id ?? `${mapping.project.id ?? mapping.project.key}/${mapping.list.key}`;
}

export function orderedSources(config: ImportConfig, lists: SnapshotList[]): SnapshotList[] {
  return config.lists.map((mapping) => {
    const selected = lists.find((entry) => entry.mapping.sourceListId === mapping.sourceListId);
    if (!selected) throw new Error(`Missing snapshot for list ${mapping.sourceListId}`);
    return { ...selected, mapping };
  });
}

export function sourceFields(selected: SnapshotList): Map<string, ClickupField> {
  const definitions = new Map(selected.fields.map((field) => [field.id, field]));
  for (const { task } of selected.tasks)
    for (const field of task.custom_fields ?? []) {
      const { value: _value, ...definition } = field;
      definitions.set(field.id, {
        ...definitions.get(field.id),
        ...definition,
        type_config: { ...definitions.get(field.id)?.type_config, ...definition.type_config },
      });
    }
  return definitions;
}

const BUILTINS: Record<string, BuiltinColumn> = {
  name: BuiltinColumn.TITLE,
  status: BuiltinColumn.STATUS,
  tags: BuiltinColumn.TAGS,
  dueDate: BuiltinColumn.DUE_DATE,
  startDate: BuiltinColumn.START_DATE,
  dateCreated: BuiltinColumn.CREATED_AT,
  dateUpdated: BuiltinColumn.UPDATED_AT,
};
const PINNED = new Set([BuiltinColumn.TITLE, BuiltinColumn.STATUS, BuiltinColumn.TAGS]);

// Shared by offline preview and persistence: source IDs have already been mapped to project fields.
export function resolveLayout(
  current: LayoutColumn[],
  view: ClickupListView | null,
  fields: ReadonlyMap<string, string | null>,
  assigneeId: string,
  destination: string,
  warn: (message: string) => void
): LayoutColumn[] {
  if (!view) return current.map((column) => ({ ...column }));
  const columns = current.map((column) => ({ ...column }));
  const mentioned: LayoutColumn[] = [];
  const unsupported = new Set<string>();
  const ordered = (view.columns?.fields ?? [])
    .map((column, index) => ({ column, index }))
    .sort((a, b) => (a.column.idx ?? a.index) - (b.column.idx ?? b.index) || a.index - b.index);
  for (const { column: source } of ordered) {
    const builtin = Object.hasOwn(BUILTINS, source.field) ? BUILTINS[source.field] : undefined;
    const fieldId =
      source.field === 'assignee'
        ? assigneeId
        : source.field.startsWith('cf_')
          ? fields.get(source.field.slice(3))
          : undefined;
    const column = builtin
      ? columns.find((entry) => entry.builtin === builtin)
      : fieldId
        ? columns.find((entry) => entry.fieldId === fieldId)
        : undefined;
    if (
      !builtin &&
      source.field !== 'assignee' &&
      !source.field.startsWith('cf_') &&
      source.hidden !== true
    )
      unsupported.add(source.field);
    if (!column) continue;
    const isPinned = column.builtin !== null && PINNED.has(column.builtin);
    column.isVisible = isPinned || source.hidden !== true;
    if (source.width !== undefined) {
      if (Number.isInteger(source.width) && source.width >= 40 && source.width <= 1200)
        column.width = source.width;
      else warn(`List ${destination}: invalid width for ${source.field}; keeping current width`);
    }
    const func = source.calculation?.func;
    const aggregation = func === 'average' ? AggregationType.AVG : func;
    if (
      aggregation !== undefined &&
      (!Object.values(AggregationType).includes(aggregation as AggregationType) ||
        (aggregation !== AggregationType.NONE &&
          aggregation !== AggregationType.COUNT &&
          (!column.type || !NUMERIC_FIELD_TYPES.includes(column.type))))
    ) {
      column.aggregation = AggregationType.NONE;
      warn(`List ${destination}: invalid aggregation ${func} for ${source.field}; using none`);
    } else
      column.aggregation = (aggregation as AggregationType | undefined) ?? AggregationType.NONE;
    if (!isPinned && !mentioned.includes(column)) mentioned.push(column);
  }
  for (const field of unsupported)
    warn(`List ${destination}: unsupported visible ClickUp column ${field}`);
  const pinned = columns.filter((column) => column.builtin && PINNED.has(column.builtin));
  for (const column of pinned) column.isVisible = true;
  const remaining = columns.filter((column) => !pinned.includes(column));
  return [
    ...pinned,
    ...mentioned.filter((column) => column.isVisible),
    ...remaining.filter((column) => column.isVisible && !mentioned.includes(column)),
    ...remaining.filter((column) => !column.isVisible),
  ];
}
