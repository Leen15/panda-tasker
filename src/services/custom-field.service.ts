import { AccessService } from './access.service.js';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, In, IsNull, type EntityManager, type Repository } from 'typeorm';
import {
  CustomFieldDefinition,
  CustomFieldType,
  type CustomFieldConfig,
  type SelectOption,
} from '../models/custom-field-definition.entity.js';
import { CustomFieldValue } from '../models/custom-field-value.entity.js';
import { ListColumn } from '../models/list-column.entity.js';
import { TaskList } from '../models/task-list.entity.js';
import {
  AppBadRequestException,
  AppConflictException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { parseDecimal } from '../utils/decimal.js';
import { ErrorCode } from '../utils/error-codes.js';
import { positionAtEnd } from './ordering.js';
import { ProjectService } from './project.service.js';
import {
  collectFieldKeys,
  compileFormulaToSql,
  findFormulaCycle,
  FormulaError,
  parseFormula,
  validateFormula,
  type FormulaNode,
} from './formula/index.js';

export type FieldResponse = {
  id: string;
  projectId: string;
  key: string;
  name: string;
  type: CustomFieldType;
  config: CustomFieldConfig;
  formula: string | null;
  position: string;
  archivedAt: string | null;
};

export type FieldValue = string | boolean | null;

type ValueColumns = Pick<
  CustomFieldValue,
  'valueText' | 'valueNumber' | 'valueDate' | 'valueBool' | 'valueOption'
>;

const MAX_TEXT_LENGTH = 10_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function toFieldResponse(field: CustomFieldDefinition): FieldResponse {
  return {
    id: field.id,
    projectId: field.projectId,
    key: field.key,
    name: field.name,
    type: field.type,
    config: field.config,
    formula: field.formula,
    position: field.position,
    archivedAt: field.archivedAt?.toISOString() ?? null,
  };
}

export function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function slugKey(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  if (!slug) return 'field';
  return /^[a-z]/.test(slug) ? slug : `f_${slug}`;
}

function formulaError(error: unknown): never {
  if (error instanceof FormulaError) {
    throw new AppBadRequestException(ErrorCode.FORMULA_INVALID, error.message, {
      formulaErrorCode: error.code,
      position: error.position,
      ...error.details,
    });
  }
  throw error;
}

@Injectable()
export class CustomFieldService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(CustomFieldDefinition)
    private readonly fields: Repository<CustomFieldDefinition>,
    private readonly projectService: ProjectService
  ) {}

  async list(projectId: string, includeArchived = true): Promise<FieldResponse[]> {
    await this.projectService.findOrFail(projectId);
    return (await this.projectFields(projectId, this.dataSource.manager, includeArchived)).map(
      toFieldResponse
    );
  }

  async projectFields(
    projectId: string,
    manager: EntityManager = this.dataSource.manager,
    includeArchived = true
  ): Promise<CustomFieldDefinition[]> {
    await this.access.project(projectId, manager);
    return manager.find(CustomFieldDefinition, {
      where: includeArchived ? { projectId } : { projectId, archivedAt: IsNull() },
      order: { position: 'ASC', id: 'ASC' },
    });
  }

  async findOrFail(id: string): Promise<CustomFieldDefinition> {
    const field = await this.fields.findOneBy({ id });
    if (!field) throw new AppNotFoundException(ErrorCode.FIELD_NOT_FOUND, 'Field not found');
    await this.access.conceal(ErrorCode.FIELD_NOT_FOUND, 'Field not found', () =>
      this.access.project(field.projectId)
    );
    return field;
  }

  async create(
    projectId: string,
    input: {
      name: string;
      type: CustomFieldType;
      config?: CustomFieldConfig;
      formula?: string | null;
      key?: string;
      visibleInListId?: string;
    },
    identity?: { id: string }
  ): Promise<FieldResponse> {
    await this.projectService.findOrFail(projectId);
    const existing = await this.projectFields(projectId);
    const key = input.key ?? this.uniqueKey(slugKey(input.name), existing);
    if (existing.some((field) => field.key === key)) {
      throw new AppConflictException(
        ErrorCode.FIELD_KEY_TAKEN,
        'A field with this key already exists'
      );
    }
    const config = this.normalizeConfig(input.type, input.config ?? {});
    const formula = input.type === CustomFieldType.FORMULA ? (input.formula ?? '').trim() : null;
    if (formula !== null)
      this.validateFormulaSet([...existing, { key, type: input.type, formula }], key);

    const fieldId = await this.dataSource.transaction(async (manager) => {
      const field = await manager.save(
        manager.create(CustomFieldDefinition, {
          id: identity?.id,
          projectId,
          key,
          name: input.name.trim(),
          type: input.type,
          config,
          formula,
          position: await positionAtEnd(manager, CustomFieldDefinition, { projectId }),
        })
      );
      const lists = await manager.find(TaskList, { where: { projectId }, select: { id: true } });
      for (const list of lists) {
        await manager.insert(ListColumn, {
          listId: list.id,
          fieldId: field.id,
          isVisible: list.id === input.visibleInListId,
          position: await positionAtEnd(manager, ListColumn, { listId: list.id }),
        });
      }
      return field.id;
    });
    return toFieldResponse(await this.findOrFail(fieldId));
  }

  async update(
    id: string,
    changes: { name?: string; config?: CustomFieldConfig; formula?: string | null }
  ): Promise<FieldResponse> {
    const field = await this.findOrFail(id);
    if (changes.name !== undefined) field.name = changes.name.trim();
    if (changes.config !== undefined)
      field.config = this.normalizeConfig(field.type, changes.config);
    if (changes.formula !== undefined) {
      if (field.type !== CustomFieldType.FORMULA) {
        throw new AppBadRequestException(
          ErrorCode.FIELD_CONFIG_INVALID,
          'Only formula fields have a formula'
        );
      }
      field.formula = (changes.formula ?? '').trim();
      const others = (await this.projectFields(field.projectId)).filter((other) => other.id !== id);
      this.validateFormulaSet([...others, field], field.key);
    }
    return toFieldResponse(await this.fields.save(field));
  }

  async setArchived(id: string, isArchived: boolean): Promise<FieldResponse> {
    const field = await this.findOrFail(id);
    field.archivedAt = isArchived ? (field.archivedAt ?? new Date()) : null;
    return toFieldResponse(await this.fields.save(field));
  }

  async delete(id: string): Promise<void> {
    const field = await this.findOrFail(id);
    const dependents = (await this.projectFields(field.projectId)).filter(
      (other) =>
        other.id !== id && other.formula && this.safeKeys(other.formula).includes(field.key)
    );
    if (dependents.length) {
      throw new AppConflictException(
        ErrorCode.FIELD_IN_USE_BY_FORMULA,
        'Formulas reference this field',
        {
          fields: dependents.map((other) => other.name),
        }
      );
    }
    await this.fields.delete({ id });
  }

  private uniqueKey(base: string, existing: CustomFieldDefinition[]): string {
    const taken = new Set(existing.map((field) => field.key));
    if (!taken.has(base)) return base;
    for (let suffix = 2; ; suffix++) {
      const candidate = `${base}_${suffix}`;
      if (!taken.has(candidate)) return candidate;
    }
  }

  private safeKeys(formula: string): string[] {
    try {
      return collectFieldKeys(parseFormula(formula));
    } catch {
      return [];
    }
  }

  private normalizeConfig(type: CustomFieldType, config: CustomFieldConfig): CustomFieldConfig {
    const precision = config.precision;
    if (
      precision !== undefined &&
      (!Number.isInteger(precision) || precision < 0 || precision > 6)
    ) {
      throw new AppBadRequestException(
        ErrorCode.FIELD_CONFIG_INVALID,
        'Precision must be between 0 and 6'
      );
    }
    switch (type) {
      case CustomFieldType.NUMBER:
        return { precision: precision ?? 2 };
      case CustomFieldType.CURRENCY:
      case CustomFieldType.FORMULA: {
        const currency = config.currency?.toUpperCase();
        if (currency !== undefined && !/^[A-Z]{3}$/.test(currency)) {
          throw new AppBadRequestException(
            ErrorCode.FIELD_CONFIG_INVALID,
            'Currency must be an ISO 4217 code'
          );
        }
        if (type === CustomFieldType.CURRENCY)
          return { precision: precision ?? 2, currency: currency ?? 'EUR' };
        return { precision: precision ?? 2, ...(currency ? { currency } : {}) };
      }
      case CustomFieldType.SELECT:
        return { options: this.normalizeOptions(config.options ?? []) };
      default:
        return {};
    }
  }

  private normalizeOptions(options: SelectOption[]): SelectOption[] {
    const names = new Set<string>();
    return options.map((option) => {
      const name = option.name?.trim();
      if (!name)
        throw new AppBadRequestException(
          ErrorCode.FIELD_CONFIG_INVALID,
          'Option names are required'
        );
      if (names.has(name.toLowerCase())) {
        throw new AppBadRequestException(
          ErrorCode.FIELD_CONFIG_INVALID,
          `Duplicate option: ${name}`
        );
      }
      names.add(name.toLowerCase());
      return { id: option.id || randomUUID(), name, color: option.color || 'slate' };
    });
  }

  private validateFormulaSet(
    fields: Pick<CustomFieldDefinition, 'key' | 'type' | 'formula'>[],
    changedKey: string
  ): void {
    try {
      const types = new Map(fields.map((field) => [field.key, { type: field.type }]));
      const parsed = fields.map((field) => ({
        key: field.key,
        formula:
          field.type === CustomFieldType.FORMULA && field.formula
            ? field.key === changedKey
              ? parseFormula(field.formula)
              : this.tryParse(field.formula)
            : null,
      }));
      const changed = parsed.find((field) => field.key === changedKey)?.formula;
      if (!changed) throw new FormulaError('FORMULA_SYNTAX', 'Formula is required', 0);
      validateFormula(changed, types);
      const cycle = findFormulaCycle(parsed);
      if (cycle)
        throw new FormulaError(
          'FORMULA_CYCLE',
          `Circular reference: ${cycle.join(' → ')}`,
          undefined,
          { cycle }
        );
    } catch (error) {
      formulaError(error);
    }
  }

  private tryParse(formula: string): FormulaNode | null {
    try {
      return parseFormula(formula);
    } catch {
      return null;
    }
  }

  // Values

  // Validates and writes values for one task; null clears the value.
  async writeValues(
    manager: EntityManager,
    projectId: string,
    taskId: string,
    values: Record<string, unknown>
  ): Promise<{ field: CustomFieldDefinition; from: FieldValue; to: FieldValue }[]> {
    await this.access.project(projectId, manager);
    const task = await this.access.task(taskId, manager);
    const list = await this.access.list(task.listId, manager);
    if (list.projectId !== projectId)
      throw new AppBadRequestException(
        ErrorCode.FIELD_NOT_IN_PROJECT,
        'Task belongs to another project'
      );
    const ids = Object.keys(values);
    if (!ids.length) return [];
    const fields = await manager.findBy(CustomFieldDefinition, { id: In(ids), projectId });
    if (fields.length !== ids.length) {
      throw new AppBadRequestException(
        ErrorCode.FIELD_NOT_IN_PROJECT,
        'One or more fields do not belong to the project'
      );
    }
    const current = await manager.findBy(CustomFieldValue, { taskId, fieldId: In(ids) });
    const changes: { field: CustomFieldDefinition; from: FieldValue; to: FieldValue }[] = [];
    for (const field of fields) {
      const next = this.coerceValue(field, values[field.id]);
      const existing = current.find((value) => value.fieldId === field.id);
      const from = existing ? this.readValue(field, existing) : null;
      const to = next === null ? null : this.readValue(field, next);
      if (from === to) continue;
      if (next === null) {
        await manager.delete(CustomFieldValue, { taskId, fieldId: field.id });
      } else {
        await manager.upsert(CustomFieldValue, { ...next, taskId, fieldId: field.id }, [
          'taskId',
          'fieldId',
        ]);
      }
      changes.push({ field, from, to });
    }
    return changes;
  }

  private coerceValue(field: CustomFieldDefinition, raw: unknown): ValueColumns | null {
    if (raw === null || raw === undefined || raw === '') return null;
    const invalid = (reason: string): never => {
      throw new AppBadRequestException(ErrorCode.FIELD_VALUE_INVALID, `${field.name}: ${reason}`, {
        fieldId: field.id,
      });
    };
    const empty: ValueColumns = {
      valueText: null,
      valueNumber: null,
      valueDate: null,
      valueBool: null,
      valueOption: null,
    };
    switch (field.type) {
      case CustomFieldType.FORMULA:
        throw new AppBadRequestException(ErrorCode.FIELD_READ_ONLY, `${field.name} is calculated`, {
          fieldId: field.id,
        });
      case CustomFieldType.TEXT:
        if (typeof raw !== 'string') return invalid('expected text');
        if (raw.length > MAX_TEXT_LENGTH) return invalid('text too long');
        return { ...empty, valueText: raw };
      case CustomFieldType.NUMBER:
      case CustomFieldType.CURRENCY: {
        const parsed = parseDecimal(raw);
        if (!parsed) return invalid('expected a number');
        if (parsed.abs().gte(new Decimal('1e15'))) return invalid('number too large');
        return { ...empty, valueNumber: parsed.toFixed() };
      }
      case CustomFieldType.DATE:
        if (typeof raw !== 'string' || !isValidDate(raw))
          return invalid('expected a date (YYYY-MM-DD)');
        return { ...empty, valueDate: raw };
      case CustomFieldType.CHECKBOX:
        if (typeof raw !== 'boolean') return invalid('expected true or false');
        return { ...empty, valueBool: raw };
      case CustomFieldType.SELECT:
        if (typeof raw !== 'string' || !field.config.options?.some((option) => option.id === raw)) {
          return invalid('unknown option');
        }
        return { ...empty, valueOption: raw };
    }
  }

  readValue(field: CustomFieldDefinition, value: ValueColumns): FieldValue {
    switch (field.type) {
      case CustomFieldType.TEXT:
        return value.valueText ?? null;
      case CustomFieldType.NUMBER:
      case CustomFieldType.CURRENCY:
        return value.valueNumber === null || value.valueNumber === undefined
          ? null
          : new Decimal(value.valueNumber).toFixed();
      case CustomFieldType.DATE:
        return value.valueDate ?? null;
      case CustomFieldType.CHECKBOX:
        return value.valueBool ?? null;
      case CustomFieldType.SELECT:
        return value.valueOption ?? null;
      default:
        return null;
    }
  }

  // SQL

  // Builds one SQL expression per field. Plain fields read from a joined value alias; formulas are
  // compiled recursively on top of the referenced fields. Cycles are rejected when formulas are saved.
  buildFieldSql(
    fields: CustomFieldDefinition[],
    valueAlias: (field: CustomFieldDefinition) => string
  ): Map<string, string> {
    const byKey = new Map(fields.map((field) => [field.key, field]));
    const cache = new Map<string, string>();
    const resolve = (field: CustomFieldDefinition, depth: number): string => {
      const cached = cache.get(field.id);
      if (cached) return cached;
      let sql: string;
      const alias = valueAlias(field);
      switch (field.type) {
        case CustomFieldType.TEXT:
          sql = `${alias}.value_text`;
          break;
        case CustomFieldType.NUMBER:
        case CustomFieldType.CURRENCY:
          sql = `${alias}.value_number`;
          break;
        case CustomFieldType.DATE:
          sql = `${alias}.value_date`;
          break;
        case CustomFieldType.CHECKBOX:
          sql = `${alias}.value_bool`;
          break;
        case CustomFieldType.SELECT:
          sql = `${alias}.value_option`;
          break;
        case CustomFieldType.FORMULA: {
          const ast = field.formula && depth < 20 ? this.tryParse(field.formula) : null;
          sql = ast
            ? compileFormulaToSql(ast, (key) => {
                const referenced = byKey.get(key);
                return referenced ? resolve(referenced, depth + 1) : 'NULL::numeric';
              })
            : 'NULL::numeric';
          break;
        }
      }
      cache.set(field.id, sql);
      return sql;
    };
    for (const field of fields) resolve(field, 0);
    return cache;
  }
}
