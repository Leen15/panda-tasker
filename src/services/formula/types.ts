export type FormulaNode =
  | { kind: 'number'; value: string }
  | { kind: 'field'; key: string }
  | { kind: 'unary'; op: '-'; operand: FormulaNode }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/'; left: FormulaNode; right: FormulaNode }
  | { kind: 'call'; name: 'round' | 'coalesce' | 'abs' | 'min' | 'max'; args: FormulaNode[] };

export type FormulaErrorCode =
  | 'FORMULA_SYNTAX'
  | 'FORMULA_TOO_COMPLEX'
  | 'FORMULA_UNKNOWN_FIELD'
  | 'FORMULA_INVALID_FIELD_TYPE'
  | 'FORMULA_INVALID_ARGUMENTS'
  | 'FORMULA_CYCLE';

export class FormulaError extends Error {
  constructor(
    public code: FormulaErrorCode,
    message: string,
    public position?: number,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'FormulaError';
  }
}

export type FormulaFieldType =
  'text' | 'number' | 'currency' | 'date' | 'checkbox' | 'select' | 'formula';
