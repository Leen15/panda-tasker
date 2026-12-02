import {
  NUMERIC_FIELD_TYPES,
  type CustomFieldType,
} from '../../models/custom-field-definition.entity.js';
import { Decimal } from 'decimal.js';
import { parseFormula } from '../formula/index.js';
import type { ClickupField } from './types.js';

const REFERENCE = /CUSTOM_FIELD_([a-f0-9]{8}_[a-f0-9]{4}_[a-f0-9]{4}_[a-f0-9]{4}_[a-f0-9]{12})/gi;
export type FormulaTranslation = { expression: string | null; reason: string | null };
export type FormulaTarget = { key: string; type: CustomFieldType };

export function formulaReferences(field: ClickupField): string[] {
  return [
    ...new Set(
      [...(field.type_config?.formula ?? '').matchAll(REFERENCE)].map((match) =>
        match[1].replaceAll('_', '-').toLowerCase()
      )
    ),
  ];
}

// Restrict ClickUp syntax before using Panda's parser; no source functions are executed.
export function translateFormula(
  field: ClickupField,
  resolve: (sourceId: string) => FormulaTarget | null
): FormulaTranslation {
  const source = field.type_config?.formula;
  if (!source?.trim()) return { expression: null, reason: 'source expression unavailable' };
  const number = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g;
  if (/[^\d.\s+*/()-]/.test(source.replace(REFERENCE, '0').replace(number, '0')))
    return { expression: null, reason: 'unsupported function, operator or reference syntax' };
  let reason: string | null = null;
  let expression = source.replace(REFERENCE, (_, encoded: string) => {
    const id = encoded.replaceAll('_', '-').toLowerCase();
    const target = resolve(id);
    if (!target) reason ??= `unmapped or skipped reference ${id}`;
    else if (!NUMERIC_FIELD_TYPES.includes(target.type))
      reason ??= `non-numeric reference ${id} (${target.type})`;
    return `{${target?.key ?? 'missing'}}`;
  });
  if (reason) return { expression: null, reason };
  try {
    // Panda uses ordinary decimal literals and unary minus. Normalize equivalent ClickUp syntax.
    expression = expression.replace(
      /(\{[a-z][a-z0-9_]*\})|((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/g,
      (token, fieldKey: string | undefined) => {
        if (fieldKey || /^\d+(?:\.\d+)?$/.test(token)) return token;
        const value = new Decimal(token);
        if (!value.isFinite() || Math.abs(value.e) > 1000)
          throw new Error('numeric literal is too large');
        return token === value.toFixed() ? token : `(${value.toFixed()})`;
      }
    );
    let previous: string;
    do {
      previous = expression;
      expression = expression.replace(/(^|[+*/(-])(\s*)\+/g, '$1$2');
    } while (expression !== previous);
    parseFormula(expression);
    return { expression, reason: null };
  } catch (error) {
    return {
      expression: null,
      reason: `invalid or overly complex expression: ${(error as Error).message}`,
    };
  }
}

export function formulaWarning(sourceId: string, reason: string): string {
  return `field ${sourceId}: formula imported as its current value: ${reason}`;
}
