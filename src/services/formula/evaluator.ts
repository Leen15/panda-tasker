import { Decimal } from 'decimal.js';
import type { FormulaNode } from './types.js';

// PostgreSQL numeric uses base-10000 digits to select division's result scale.
function leadingGroup(value: Decimal): number {
  const length = (((value.e % 4) + 4) % 4) + 1;
  const digits = value.abs().toExponential().split('e')[0].replace('.', '');
  return Number(digits.padEnd(length, '0').slice(0, length));
}

export function evaluateFormula(
  node: FormulaNode,
  resolveField: (key: string) => Decimal | null
): Decimal | null {
  const scales = new WeakMap<Decimal, number>();
  const scaleOf = (value: Decimal) => scales.get(value) ?? value.decimalPlaces();
  const withScale = (value: Decimal, scale: number): Decimal => {
    scales.set(value, scale);
    return value;
  };

  function evaluate(current: FormulaNode): Decimal | null {
    switch (current.kind) {
      case 'number':
        return withScale(new Decimal(current.value), current.value.split('.')[1]?.length ?? 0);
      case 'field':
        return resolveField(current.key);
      case 'unary': {
        const value = evaluate(current.operand);
        return value === null ? null : withScale(value.negated(), scaleOf(value));
      }
      case 'binary': {
        const left = evaluate(current.left);
        const right = evaluate(current.right);
        if (left === null || right === null || (current.op === '/' && right.isZero())) return null;
        // Preserve all digits for exact operations without changing global Decimal settings.
        const precision = Math.max(40, left.sd() + right.sd() + Math.abs(left.e - right.e) + 20);
        const Arithmetic = Decimal.clone({ precision, rounding: Decimal.ROUND_HALF_UP });
        const value = new Arithmetic(left);
        const scale = Math.max(scaleOf(left), scaleOf(right));
        switch (current.op) {
          case '+':
            return withScale(value.plus(right), scale);
          case '-':
            return withScale(value.minus(right), scale);
          case '*':
            return withScale(value.times(right), scaleOf(left) + scaleOf(right));
          case '/': {
            let weight = Math.floor(left.e / 4) - Math.floor(right.e / 4);
            if (leadingGroup(left) <= leadingGroup(right)) weight--;
            const divisionScale = Math.min(1000, Math.max(0, 16 - weight * 4, scale));
            const Division = Decimal.clone({
              precision: Math.max(
                precision,
                divisionScale + Math.max(0, left.e - right.e + 1) + 10
              ),
              rounding: Decimal.ROUND_HALF_UP,
            });
            return withScale(
              new Division(left)
                .dividedBy(right)
                .toDecimalPlaces(divisionScale, Decimal.ROUND_HALF_UP),
              divisionScale
            );
          }
        }
        break;
      }
      case 'call': {
        if (current.name === 'coalesce') {
          for (const arg of current.args) {
            const value = evaluate(arg);
            if (value !== null) return value;
          }
          return null;
        }
        if (current.name === 'round') {
          const first = evaluate(current.args[0]);
          if (first === null) return null;
          const scaleArg = current.args[1];
          const scale = scaleArg?.kind === 'number' ? Number(scaleArg.value) : 0;
          return withScale(first.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP), scale);
        }
        if (current.name === 'abs') {
          const first = evaluate(current.args[0]);
          return first === null ? null : withScale(first.abs(), scaleOf(first));
        }
        const values = current.args
          .map(evaluate)
          .filter((value): value is Decimal => value !== null);
        if (values.length === 0) return null;
        return values.reduce((best, value) =>
          (current.name === 'min' ? value.lt(best) : value.gt(best)) ? value : best
        );
      }
    }
    return null;
  }
  return evaluate(node);
}
