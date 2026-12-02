import { FormulaError, type FormulaNode, type FormulaFieldType } from './types.js';

export function collectFieldKeys(node: FormulaNode): string[] {
  const keys = new Set<string>();
  function visit(value: FormulaNode): void {
    switch (value.kind) {
      case 'field':
        keys.add(value.key);
        break;
      case 'unary':
        visit(value.operand);
        break;
      case 'binary':
        visit(value.left);
        visit(value.right);
        break;
      case 'call':
        value.args.forEach(visit);
        break;
    }
  }
  visit(node);
  return [...keys];
}

export function validateFormula(
  node: FormulaNode,
  fields: ReadonlyMap<string, { type: FormulaFieldType }>
): void {
  for (const key of collectFieldKeys(node)) {
    const field = fields.get(key);
    if (!field)
      throw new FormulaError('FORMULA_UNKNOWN_FIELD', `Unknown field: ${key}`, undefined, { key });
    if (!['number', 'currency', 'formula'].includes(field.type))
      throw new FormulaError('FORMULA_INVALID_FIELD_TYPE', `Non-numeric field: ${key}`, undefined, {
        key,
        type: field.type,
      });
  }
}

export function findFormulaCycle(
  definitions: ReadonlyArray<{ key: string; formula: FormulaNode | null }>
): string[] | null {
  const graph = new Map(
    definitions.map(({ key, formula }) => [key, formula ? collectFieldKeys(formula) : []])
  );
  const completed = new Set<string>();
  const active = new Map<string, number>();
  const path: string[] = [];
  function visit(key: string): string[] | null {
    const index = active.get(key);
    if (index !== undefined) return [...path.slice(index), key];
    if (completed.has(key) || !graph.has(key)) return null;
    active.set(key, path.length);
    path.push(key);
    for (const dependency of graph.get(key) ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    active.delete(key);
    completed.add(key);
    return null;
  }
  for (const { key } of definitions) {
    const cycle = visit(key);
    if (cycle) return cycle;
  }
  return null;
}
