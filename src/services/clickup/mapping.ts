import { subtaskParents } from './subtasks.js';
import { evaluateFormula, parseFormula } from '../formula/index.js';
import { formulaReferences, formulaWarning, translateFormula } from './formulas.js';
import { mappedStatus, orderStatuses, sourceStatuses } from './statuses.js';
import { StatusCategory } from '../../models/list-status.entity.js';
import { AggregationType, BuiltinColumn } from '../../models/list-column.entity.js';
import {
  destinationKey,
  orderedSources,
  resolveLayout,
  sourceFields,
  type LayoutColumn,
} from './layout.js';
import { createHash } from 'node:crypto';
import { Decimal as BaseDecimal } from 'decimal.js';
import {
  CustomFieldType,
  type CustomFieldConfig,
} from '../../models/custom-field-definition.entity.js';
import { AppBadRequestException } from '../../utils/app-exception.js';
import { ErrorCode } from '../../utils/error-codes.js';
import { sanitizeRichText } from '../../utils/rich-text.js';
import type {
  ClickupField,
  ClickupTask,
  FieldMapping,
  ImportConfig,
  ImportReport,
  ImportSnapshot,
  SnapshotList,
} from './types.js';

// Keep report sums exact beyond the precision of a single numeric(20,6) value.
const Decimal = BaseDecimal.clone({ precision: 50 });

export function sourceUuid(kind: string, key: string): string {
  const hash = createHash('sha256').update(`panda-tasker:clickup:${kind}:${key}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
export function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
export function plainHtml(text: string): string {
  return `<p>${escapeHtml(text).replaceAll('\n', '<br>')}</p>`;
}

// Deliberately small Markdown renderer: unsupported constructs remain readable text.
// HTML from ClickUp and generated markup are always sanitized before persistence.
export function markdownHtml(markdown: string): string {
  const inline = (text: string) =>
    escapeHtml(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  let inCode = false;
  const html = markdown
    .split('\n')
    .map((line) => {
      if (line.startsWith('```')) {
        inCode = !inCode;
        return inCode ? '<pre><code>' : '</code></pre>';
      }
      if (inCode) return `${escapeHtml(line)}\n`;
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      if (heading) return `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`;
      if (/^\s*[-*]\s+/.test(line))
        return `<ul><li>${inline(line.replace(/^\s*[-*]\s+/, ''))}</li></ul>`;
      if (/^\d+\.\s+/.test(line))
        return `<ol><li>${inline(line.replace(/^\d+\.\s+/, ''))}</li></ol>`;
      if (line.startsWith('> ')) return `<blockquote><p>${inline(line.slice(2))}</p></blockquote>`;
      return `<p>${inline(line)}</p>`;
    })
    .join('');
  return sanitizeRichText(html + (inCode ? '</code></pre>' : ''));
}
export function descriptionHtml(task: ClickupTask): string {
  if (task.html_description) return sanitizeRichText(task.html_description);
  if (task.markdown_description) return markdownHtml(task.markdown_description);
  return plainHtml(task.text_content ?? task.description ?? '');
}
export function clickupDate(
  value: unknown,
  warning: (message: string) => void,
  label: string,
  hasTime = false
): string | null {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(Number(value));
  if (!Number.isFinite(date.getTime()))
    throw new AppBadRequestException(
      ErrorCode.IMPORT_SOURCE_INVALID,
      `Invalid ClickUp date: ${label}`
    );
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  if (hasTime)
    warning(
      `${label}: converted to Europe/Rome date; original timestamp retained in source metadata`
    );
  return parts;
}
export function fieldDefinition(
  field: ClickupField,
  mapping: FieldMapping = {}
): { name: string; type: CustomFieldType; config: CustomFieldConfig } {
  const types: Record<string, CustomFieldType> = {
    currency: CustomFieldType.CURRENCY,
    number: CustomFieldType.NUMBER,
    formula: CustomFieldType.NUMBER,
    drop_down: CustomFieldType.SELECT,
    date: CustomFieldType.DATE,
    checkbox: CustomFieldType.CHECKBOX,
    short_text: CustomFieldType.TEXT,
    text: CustomFieldType.TEXT,
    labels: CustomFieldType.TEXT,
    email: CustomFieldType.TEXT,
    url: CustomFieldType.TEXT,
    phone: CustomFieldType.TEXT,
  };
  const type = mapping.type
    ? (mapping.type as CustomFieldType)
    : Object.hasOwn(types, field.type)
      ? types[field.type]
      : CustomFieldType.TEXT;
  const config: CustomFieldConfig = {};
  if ([CustomFieldType.CURRENCY, CustomFieldType.NUMBER].includes(type))
    config.precision = field.type_config?.precision ?? 2;
  if (type === CustomFieldType.CURRENCY)
    config.currency = field.type_config?.currency_type ?? 'EUR';
  if (type === CustomFieldType.SELECT)
    config.options = (field.type_config?.options ?? []).map((option) => ({
      id: option.id,
      name: option.name ?? option.label ?? option.id,
      color: option.color ?? 'slate',
    }));
  return { name: mapping.name ?? field.name, type, config };
}
export function fieldValue(
  field: ClickupField,
  target: { type: CustomFieldType; config: CustomFieldConfig },
  warn: (message: string) => void
): string | boolean | null {
  const raw = field.value;
  if (raw === undefined || raw === null || raw === '') return null;
  if (target.type === CustomFieldType.DATE) return clickupDate(raw, warn, `field ${field.id}`);
  if (field.type === 'drop_down') {
    const option = field.type_config?.options?.find(
      (option) =>
        option.id === raw || option.orderindex === raw || String(option.orderindex) === String(raw)
    );
    if (!option)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_SOURCE_INVALID,
        `Unknown dropdown option in field ${field.id}`
      );
    return target.type === CustomFieldType.SELECT
      ? option.id
      : (option.name ?? option.label ?? option.id);
  }
  if (target.type === CustomFieldType.NUMBER || target.type === CustomFieldType.CURRENCY) {
    const value = typeof raw === 'object' && raw !== null && 'value' in raw ? raw.value : raw;
    if (typeof value !== 'string' && typeof value !== 'number')
      throw new AppBadRequestException(
        ErrorCode.IMPORT_SOURCE_INVALID,
        `Invalid numeric value in field ${field.id}`
      );
    if (typeof value === 'number')
      warn(
        `field ${field.id}: ClickUp returned a JSON number; source precision is limited to the API representation`
      );
    const decimal = new Decimal(String(value));
    if (!decimal.isFinite() || decimal.abs().gte('1e14') || decimal.decimalPlaces() > 6)
      throw new AppBadRequestException(
        ErrorCode.IMPORT_SOURCE_INVALID,
        `Numeric value exceeds numeric(20,6) in field ${field.id}; configure text mapping to preserve it`
      );
    return decimal.toFixed();
  }
  if (target.type === CustomFieldType.CHECKBOX) {
    if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true;
    if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false;
    throw new AppBadRequestException(
      ErrorCode.IMPORT_SOURCE_INVALID,
      `Invalid checkbox in field ${field.id}`
    );
  }
  if (field.type === 'labels' && Array.isArray(raw))
    return raw
      .map((id) => {
        const option = field.type_config?.options?.find((option) => option.id === id);
        if (!option) {
          warn(`field ${field.id}: unknown label ${String(id)} retained as source ID`);
          return String(id);
        }
        return option.label ?? option.name ?? option.id;
      })
      .join(', ');
  return typeof raw === 'string' ? raw : JSON.stringify(raw);
}
type PreviewField = ReturnType<typeof fieldDefinition> & { key: string; formula: string | null };

// Offline keys mirror domain-generated keys for a new project. Existing UUIDs/keys require DB validation.
function previewFields(
  config: ImportConfig,
  snapshot: ImportSnapshot,
  warn: (message: string) => void
) {
  const selectedLists = orderedSources(config, snapshot.lists);
  const definitions = new Map(selectedLists.map((entry) => [entry.source.id, sourceFields(entry)]));
  const resolved = new Map(
    selectedLists.map((entry) => [entry.source.id, new Map<string, PreviewField | null>()])
  );
  const formulas: ImportReport['formulas'] = [];
  const projectKey = (entry: SnapshotList) => entry.mapping.project.id ?? entry.mapping.project.key;
  const keys = new Map<string, Set<string>>();
  const destinations = new Map<string, PreviewField>();
  const visiting = new Set<string>();
  const cyclic = new Set<string>();
  const resolve = (selected: SnapshotList, source: ClickupField): PreviewField | null => {
    const cache = resolved.get(selected.source.id)!;
    if (cache.has(source.id)) return cache.get(source.id)!;
    const identity = `${selected.source.id}:${source.id}`;
    if (visiting.has(identity)) {
      for (const id of visiting) cyclic.add(id);
      return null;
    }
    visiting.add(identity);
    const override = selected.mapping.fieldMapping?.[source.id] ?? {};
    let field: PreviewField | null = null;
    let expression: string | null = null;
    let reason: string | null = null;
    if (!override.skip) {
      if (source.type === 'formula') {
        let translation = translateFormula(source, () => ({
          key: 'placeholder',
          type: CustomFieldType.NUMBER,
        }));
        if (translation.expression) {
          const references = new Map<string, PreviewField | null>();
          for (const sourceId of formulaReferences(source)) {
            const owner = definitions.get(selected.source.id)!.has(sourceId)
              ? selected
              : selectedLists.find(
                  (entry) =>
                    projectKey(entry) === projectKey(selected) &&
                    definitions.get(entry.source.id)!.has(sourceId)
                );
            references.set(
              sourceId,
              owner ? resolve(owner, definitions.get(owner.source.id)!.get(sourceId)!) : null
            );
          }
          translation = cyclic.has(identity)
            ? { expression: null, reason: 'cyclic formula dependency' }
            : translateFormula(source, (id) => references.get(id) ?? null);
        }
        expression = override.id ? null : translation.expression;
        reason = override.id
          ? 'explicit destination type and formula require database validation'
          : translation.reason;
      }
      const definition = fieldDefinition(source, override);
      const target = `${projectKey(selected)}:${override.id ?? source.id}`;
      field = destinations.get(target) ?? null;
      if (!field) {
        const taken = keys.get(projectKey(selected)) ?? new Set<string>();
        let base =
          definition.name
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 56) || 'field';
        if (!/^[a-z]/.test(base)) base = `f_${base}`;
        let key = base;
        for (let suffix = 2; taken.has(key); suffix++) key = `${base}_${suffix}`;
        taken.add(key);
        keys.set(projectKey(selected), taken);
        field = { ...definition, key, formula: expression };
        if (expression) {
          field.type = CustomFieldType.FORMULA;
          field.config = {
            precision: source.type_config?.precision ?? 2,
            ...(override.type === 'currency'
              ? { currency: source.type_config?.currency_type ?? 'EUR' }
              : {}),
          };
        }
        destinations.set(target, field);
      }
      if (expression && override.type && !['currency', 'number'].includes(override.type))
        warn(`field ${source.id}: mapping type ${override.type} ignored for executable formula`);
    }
    if (source.type === 'formula') {
      formulas.push({
        sourceId: source.id,
        target: destinationKey(selected.mapping),
        name: override.name ?? source.name,
        expression,
        fallbackReason: override.skip ? 'explicitly skipped' : reason,
      });
      if (reason) warn(formulaWarning(source.id, reason));
    }
    visiting.delete(identity);
    cache.set(source.id, field);
    return field;
  };
  for (const selected of selectedLists)
    for (const source of definitions.get(selected.source.id)!.values()) resolve(selected, source);
  return { resolved, formulas };
}

function previewStatuses(
  config: ImportConfig,
  entries: SnapshotList[],
  target: string
): ImportReport['statuses'][number] {
  const current = [
    { id: 'default-active', name: 'To do', category: StatusCategory.ACTIVE },
    { id: 'default-completed', name: 'Done', category: StatusCategory.COMPLETED },
  ];
  const mappedIds: string[] = [];
  const taskIds = new Set<string>();
  for (const entry of entries) {
    for (const source of sourceStatuses(entry, config.subtasks === 'exclude')) {
      const mapped = mappedStatus(source, entry.mapping);
      let status = mapped.override.id
        ? current.find((item) => item.id === mapped.override.id)
        : current.find((item) => item.name.toLowerCase() === mapped.name.toLowerCase());
      if (!status) {
        status = {
          id: mapped.override.id ?? `source-${current.length}`,
          name: mapped.name,
          category: mapped.category,
        };
        current.push(status);
      } else if (!mapped.override.id) status.category = mapped.category;
      mappedIds.push(status.id);
      if (
        entry.tasks.some(
          ({ task }) =>
            (!task.parent || config.subtasks !== 'exclude') &&
            (task.status.id ?? task.status.status) === (source.id ?? source.status)
        )
      )
        taskIds.add(status.id);
    }
  }
  const removable = current.filter(
    (status) =>
      status.id === 'default-completed' &&
      status.category === StatusCategory.COMPLETED &&
      !taskIds.has(status.id) &&
      current.some((other) => other.id !== status.id && other.category === StatusCategory.COMPLETED)
  );
  return {
    target,
    order: orderStatuses(current, mappedIds).map(({ name, category }) => ({ name, category })),
    removableDefaults: removable.map((status) => status.name),
  };
}

export function createReport(
  config: ImportConfig,
  snapshot: ImportSnapshot,
  dryRun: boolean,
  resolution?: {
    resolved: Map<string, Map<string, PreviewField | null>>;
    formulas: ImportReport['formulas'];
  }
): ImportReport {
  const warnings = new Set<string>();
  const warn = (message: string) => {
    warnings.add(message);
  };
  const parents = subtaskParents(config, snapshot, warn);
  const preview = resolution ?? previewFields(config, snapshot, warn);
  const lists = orderedSources(config, snapshot.lists).map((selected) => {
    const { source, mapping, tasks } = selected;
    const fields = [...sourceFields(selected).values()];
    const planned = preview.resolved.get(source.id)!;
    const included = tasks.filter(({ task }) => !task.parent || config.subtasks !== 'exclude');
    const numericTotals: Record<string, string> = {};
    for (const field of fields) {
      if (mapping.fieldMapping?.[field.id]?.skip) warn(`field ${field.id}: explicitly skipped`);
      if (field.type === 'labels') warn(`field ${field.id}: multiple labels represented as text`);
      if (
        ![
          'currency',
          'number',
          'formula',
          'drop_down',
          'labels',
          'date',
          'text',
          'short_text',
          'checkbox',
          'email',
          'url',
          'phone',
        ].includes(field.type)
      )
        warn(`field ${field.id}: unsupported type ${field.type} preserved as text/JSON`);
    }
    for (const { task } of included) {
      clickupDate(task.start_date, warn, `task ${task.id} start`, task.start_date_time);
      clickupDate(task.due_date, warn, `task ${task.id} due`, task.due_date_time);
      if (!task.date_created)
        warn(`task ${task.id}: creation timestamp unavailable; import time will be used`);
      if (!task.creator?.email && !task.creator?.username)
        warn(`task ${task.id}: original author unavailable`);
      if (task.parent && config.subtasks === 'flatten')
        warn(`task ${task.id}: flattened subtask; parent ${task.parent} retained in metadata`);
      const values = new Map<string, BaseDecimal | null>();
      for (const field of task.custom_fields ?? []) {
        const definition = planned.get(field.id);
        if (!definition || definition.type === CustomFieldType.FORMULA) continue;
        const value = fieldValue(
          { ...fields.find((item) => item.id === field.id), ...field },
          definition,
          warn
        );
        if (
          [CustomFieldType.CURRENCY, CustomFieldType.NUMBER].includes(definition.type) &&
          typeof value === 'string'
        ) {
          numericTotals[field.id] = new Decimal(numericTotals[field.id] ?? '0')
            .plus(value)
            .toFixed();
          values.set(definition.key, new Decimal(value));
        }
      }
      const projectKey = mapping.project.id ?? mapping.project.key;
      const byKey = new Map(
        orderedSources(config, snapshot.lists)
          .filter((entry) => (entry.mapping.project.id ?? entry.mapping.project.key) === projectKey)
          .map((entry) => preview.resolved.get(entry.source.id)!)
          .flatMap((fields) => [...fields.values()])
          .filter((field) => field !== null)
          .map((field) => [field.key, field])
      );
      const evaluate = (key: string): BaseDecimal | null => {
        if (values.has(key)) return values.get(key)!;
        const field = byKey.get(key);
        const value = field?.formula
          ? evaluateFormula(parseFormula(field.formula), evaluate)
          : null;
        values.set(key, value);
        return value;
      };
      for (const [sourceId, field] of planned) {
        if (field?.type !== CustomFieldType.FORMULA) continue;
        const value = evaluate(field.key);
        if (value !== null)
          numericTotals[sourceId] = new Decimal(numericTotals[sourceId] ?? '0')
            .plus(value)
            .toFixed();
      }
    }
    const excluded = tasks.length - included.length;
    if (excluded) warn(`list ${source.id}: ${excluded} subtasks explicitly excluded`);
    return {
      sourceId: source.id,
      target: `${mapping.project.key}/${mapping.list.key}`,
      tasks: included.length,
      archived: included.filter(({ task }) => task.archived).length,
      completed: included.filter(({ task }) => ['closed', 'done'].includes(task.status.type ?? ''))
        .length,
      subtasks: included.filter(({ task }) => task.parent).length,
      comments: included.reduce((sum, entry) => sum + entry.comments.length, 0),
      attachments: included.reduce((sum, entry) => sum + (entry.task.attachments?.length ?? 0), 0),
      numericTotals,
    };
  });
  if (snapshot.hierarchy.lists.length > snapshot.lists.length)
    warn(
      `${snapshot.hierarchy.lists.length - snapshot.lists.length} discovered lists are not mapped and will not be imported`
    );
  warn(
    'Relationships, dependencies, checklists, time entries and unsupported rich text constructs are retained in source metadata when returned by API v2; no dedicated UI is created'
  );
  const destinations = new Map<string, typeof snapshot.lists>();
  for (const selected of orderedSources(config, snapshot.lists)) {
    const key = destinationKey(selected.mapping);
    const entries = destinations.get(key) ?? [];
    entries.push(selected);
    destinations.set(key, entries);
  }
  const layouts = [...destinations].map(([target, entries]) => {
    const selected = entries.find((entry) => entry.view !== null);
    const columns: LayoutColumn[] = [
      BuiltinColumn.TITLE,
      BuiltinColumn.STATUS,
      BuiltinColumn.TAGS,
      BuiltinColumn.DUE_DATE,
      BuiltinColumn.START_DATE,
      BuiltinColumn.CREATED_AT,
      BuiltinColumn.UPDATED_AT,
    ].map((builtin, index) => ({
      id: builtin,
      builtin,
      fieldId: null,
      name: builtin,
      width: null,
      isVisible: index < 4,
      aggregation: AggregationType.NONE,
    }));
    const resolvedFields = new Map<string, string | null>();
    for (const entry of entries) {
      const projectId =
        entry.mapping.project.id ??
        sourceUuid('project', `${config.workspaceId}:${entry.mapping.project.key}`);
      for (const field of sourceFields(entry).values()) {
        const override = entry.mapping.fieldMapping?.[field.id];
        if (override?.skip) continue;
        const id = override?.id ?? sourceUuid('field', `${projectId}:${field.id}`);
        if (!columns.some((column) => column.fieldId === id))
          columns.push({
            id,
            builtin: null,
            fieldId: id,
            ...preview.resolved.get(entry.source.id)!.get(field.id)!,
            width: null,
            isVisible: false,
            aggregation: AggregationType.NONE,
          });
        if (entry === selected) resolvedFields.set(field.id, id);
      }
    }
    const mapping = entries[0].mapping;
    const projectId =
      mapping.project.id ?? sourceUuid('project', `${config.workspaceId}:${mapping.project.key}`);
    const assigneeId = sourceUuid('field', `${projectId}:assignees`);
    columns.push({
      id: assigneeId,
      builtin: null,
      fieldId: assigneeId,
      name: 'ClickUp assignees',
      type: CustomFieldType.TEXT,
      width: null,
      isVisible: false,
      aggregation: AggregationType.NONE,
    });
    return {
      target,
      sourceId: selected?.source.id ?? null,
      visibleColumns: resolveLayout(
        columns,
        selected?.view ?? null,
        resolvedFields,
        assigneeId,
        target,
        warn
      )
        .filter((column) => column.isVisible)
        .map(({ builtin, fieldId, name, width, aggregation }) => ({
          builtin,
          fieldId,
          name,
          width,
          aggregation,
        })),
    };
  });
  return {
    subtasksByDestination: [...destinations.entries()].map(([target, entries]) => {
      const children = entries.flatMap((entry) => entry.tasks).filter(({ task }) => task.parent);
      const isNested = (config.subtasks ?? 'nest') === 'nest';
      return {
        target,
        nested: isNested ? children.filter(({ task }) => parents.get(task.id)).length : 0,
        fallbacks: isNested ? children.filter(({ task }) => !parents.get(task.id)).length : 0,
      };
    }),
    dryRun,
    workspaceId: config.workspaceId,
    spaces: snapshot.hierarchy.spaces.length,
    folders: snapshot.hierarchy.folders.length,
    discoveredLists: snapshot.hierarchy.lists.length,
    lists,
    layouts,
    formulas: preview.formulas,
    statuses: [...destinations].map(([target, entries]) =>
      previewStatuses(config, entries, target)
    ),
    imported: 0,
    skipped: 0,
    warnings: [...warnings],
  };
}
