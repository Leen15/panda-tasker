import { tokenize } from './tokenizer.js';
import { FormulaError, type FormulaNode } from './types.js';

export function parseFormula(source: string): FormulaNode {
  const tokens = tokenize(source);
  let cursor = 0;
  const depths = new WeakMap<FormulaNode, number>();
  const current = () => tokens[cursor];
  const fail = (message: string): never => {
    throw new FormulaError('FORMULA_SYNTAX', message, current().position);
  };
  const expect = (value: string) => {
    if (current().value !== value) fail(`Expected ${value}`);
    cursor++;
  };
  const make = (node: FormulaNode, children: FormulaNode[] = []): FormulaNode => {
    const depth = 1 + Math.max(0, ...children.map((child) => depths.get(child) ?? 1));
    if (depth > 50)
      throw new FormulaError('FORMULA_TOO_COMPLEX', 'AST depth exceeds 50', current().position);
    depths.set(node, depth);
    return node;
  };
  function primary(): FormulaNode {
    const token = current();
    if (token.value === '-') {
      cursor++;
      const operand = primary();
      return make({ kind: 'unary', op: '-', operand }, [operand]);
    }
    if (token.value === '(') {
      cursor++;
      const node = expression(0);
      expect(')');
      return node;
    }
    if (token.kind === 'number') {
      cursor++;
      return make({ kind: 'number', value: token.value });
    }
    if (token.kind === 'field') {
      cursor++;
      return make({ kind: 'field', key: token.value });
    }
    if (token.kind !== 'name') return fail('Expected a number, field or function');
    cursor++;
    const name = token.value.toLowerCase();
    if (
      name !== 'round' &&
      name !== 'coalesce' &&
      name !== 'abs' &&
      name !== 'min' &&
      name !== 'max'
    ) {
      throw new FormulaError('FORMULA_SYNTAX', 'Unknown function', token.position);
    }
    expect('(');
    const args: FormulaNode[] = [];
    if (current().value !== ')') {
      args.push(expression(0));
      while (current().value === ',') {
        cursor++;
        args.push(expression(0));
      }
    }
    expect(')');
    const scale = args[1];
    const validScale =
      scale?.kind === 'number' && /^\d+$/.test(scale.value) && Number(scale.value) <= 10;
    const valid =
      name === 'round'
        ? args.length === 1 || (args.length === 2 && validScale)
        : name === 'abs'
          ? args.length === 1
          : args.length >= 2;
    if (!valid)
      throw new FormulaError(
        'FORMULA_INVALID_ARGUMENTS',
        `Invalid arguments for ${name}`,
        token.position
      );
    return make({ kind: 'call', name, args }, args);
  }
  function expression(minPrecedence: number): FormulaNode {
    let left = primary();
    while (true) {
      const op = current().value;
      if (op !== '+' && op !== '-' && op !== '*' && op !== '/') break;
      const precedence = op === '+' || op === '-' ? 1 : 2;
      if (precedence < minPrecedence) break;
      cursor++;
      const right = expression(precedence + 1);
      left = make({ kind: 'binary', op, left, right }, [left, right]);
    }
    return left;
  }
  const node = expression(0);
  if (current().kind !== 'end') fail('Unexpected token');
  return node;
}
