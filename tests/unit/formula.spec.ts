import { Decimal } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  collectFieldKeys,
  evaluateFormula,
  findFormulaCycle,
  FormulaError,
  parseFormula,
  validateFormula,
  type FormulaFieldType,
} from '../../src/services/formula/index.js';

const calculate = (source: string, fields: Record<string, string | null> = {}) =>
  evaluateFormula(parseFormula(source), (key) =>
    fields[key] == null ? null : new Decimal(fields[key])
  );

function expectError(source: string, code: string, position?: number) {
  try {
    parseFormula(source);
    throw new Error('Expected parsing to fail');
  } catch (error) {
    expect(error).toBeInstanceOf(FormulaError);
    expect(error).toMatchObject({ code });
    expect((error as FormulaError).position).toEqual(position ?? expect.any(Number));
  }
}

describe('formula parser', () => {
  it('builds precedence and left-associative ASTs', () => {
    expect(parseFormula('1 + 2 * 3')).toEqual({
      kind: 'binary',
      op: '+',
      left: { kind: 'number', value: '1' },
      right: {
        kind: 'binary',
        op: '*',
        left: { kind: 'number', value: '2' },
        right: { kind: 'number', value: '3' },
      },
    });
    expect(calculate('20 / 2 / 5')?.toString()).toBe('2');
    expect(calculate('10 - 3 - 2')?.toString()).toBe('5');
    expect(calculate('-(2 + 3) * --2')?.toString()).toBe('-10');
  });
  it('supports whitespace, stable keys and case-insensitive functions', () => {
    expect(parseFormula(' \n RoUnD ( {hourly_rate} , 2 ) ')).toEqual({
      kind: 'call',
      name: 'round',
      args: [
        { kind: 'field', key: 'hourly_rate' },
        { kind: 'number', value: '2' },
      ],
    });
    expect(parseFormula(`{a${'b'.repeat(63)}}`).kind).toBe('field');
    expect(calculate('MAX(abs(-2), min(3, 4), coalesce({x}, 5))')?.toString()).toBe('5');
  });
  it.each([
    ['', 0],
    ['1 +', 3],
    ['.25', 0],
    ['1.', 1],
    ['1e2', 1],
    ['+1', 0],
    ['2 ** 3', 3],
    ['1 2', 2],
    ['{A}', 0],
    ['{a-b}', 0],
    ['{ a }', 0],
    [`{a${'b'.repeat(64)}}`, 0],
    ['(1', 2],
    ['1)', 1],
    ['pow(2,3)', 0],
    ['round(1,)', 8],
    ['1; SELECT 1', 1],
    ["'1'", 0],
    ['Math.abs(1)', 4],
  ])('rejects invalid syntax %s at its position', (source, position) =>
    expectError(source, 'FORMULA_SYNTAX', position)
  );
  it.each([
    'round()',
    'round(1,2,3)',
    'round(1,-1)',
    'round(1,11)',
    'round(1,1.0)',
    'round(1,{scale})',
    'round(1,1+1)',
    'abs()',
    'abs(1,2)',
    'coalesce(1)',
    'min()',
    'max(1)',
  ])('rejects invalid arguments: %s', (source) =>
    expectError(source, 'FORMULA_INVALID_ARGUMENTS', 0)
  );
  it('enforces source length and depth with controlled errors', () => {
    expect(parseFormula('1' + ' '.repeat(999)).kind).toBe('number');
    expectError('1' + ' '.repeat(1000), 'FORMULA_TOO_COMPLEX', 1000);
    expect(parseFormula('-'.repeat(49) + '1').kind).toBe('unary');
    expectError('-'.repeat(50) + '1', 'FORMULA_TOO_COMPLEX');
    expect(parseFormula(Array(50).fill('1').join('+')).kind).toBe('binary');
    expectError(Array(51).fill('1').join('+'), 'FORMULA_TOO_COMPLEX');
    expect(parseFormula('('.repeat(400) + '1' + ')'.repeat(400))).toEqual({
      kind: 'number',
      value: '1',
    });
    expectError('abs('.repeat(51) + '1' + ')'.repeat(51), 'FORMULA_TOO_COMPLEX');
  });
});

describe('formula validation and dependencies', () => {
  it('collects unique references in source order through all node kinds', () => {
    expect(collectFieldKeys(parseFormula('-{b} + max({a}, {b} * {c})'))).toEqual(['b', 'a', 'c']);
    expect(collectFieldKeys(parseFormula('1'))).toEqual([]);
  });
  it.each<FormulaFieldType>(['number', 'currency', 'formula'])(
    'accepts numeric type %s',
    (type) => {
      expect(() => validateFormula(parseFormula('{x}'), new Map([['x', { type }]]))).not.toThrow();
    }
  );
  it.each<FormulaFieldType>(['text', 'date', 'checkbox', 'select'])('rejects type %s', (type) => {
    expect(() => validateFormula(parseFormula('{x}'), new Map([['x', { type }]]))).toThrowError(
      expect.objectContaining({ code: 'FORMULA_INVALID_FIELD_TYPE', details: { key: 'x', type } })
    );
  });
  it('reports unknown fields', () => {
    expect(() => validateFormula(parseFormula('{missing}'), new Map())).toThrowError(
      expect.objectContaining({ code: 'FORMULA_UNKNOWN_FIELD', details: { key: 'missing' } })
    );
  });
  it.each([
    [['a', '{a}']],
    [
      ['a', '{b}'],
      ['b', '{a}'],
    ],
    [
      ['a', '{b}'],
      ['b', '{c}'],
      ['c', '{a}'],
    ],
  ])('finds cycles %j', (...entries) => {
    const definitions = entries.map(([key, source]) => ({ key, formula: parseFormula(source) }));
    expect(findFormulaCycle(definitions)).toEqual([...definitions.map((value) => value.key), 'a']);
  });
  it('ignores acyclic, shared, null and external dependencies', () => {
    expect(
      findFormulaCycle([
        { key: 'a', formula: parseFormula('{b}+{c}') },
        { key: 'b', formula: parseFormula('{c}+{external}') },
        { key: 'c', formula: null },
      ])
    ).toBeNull();
    expect(findFormulaCycle([])).toBeNull();
  });
  it('returns only the cycle when entered from an acyclic root', () => {
    expect(
      findFormulaCycle([
        { key: 'root', formula: parseFormula('{a}') },
        { key: 'a', formula: parseFormula('{b}') },
        { key: 'b', formula: parseFormula('{a}') },
      ])
    ).toEqual(['a', 'b', 'a']);
  });
});

describe('formula decimal semantics', () => {
  it.each([
    ['0.1 + 0.2', '0.3'],
    ['8 * 35', '280'],
    ['35 * 8.25', '288.75'],
    ['0.3 - 0.2', '0.1'],
    ['999999999999999999999999999999 + 0.1', '999999999999999999999999999999.1'],
    ['12345678901234567890 * 12345678901234567890', '152415787532388367501905199875019052100'],
    ['round(2.5)', '3'],
    ['round(-2.5)', '-3'],
    ['round(-1.235, 2)', '-1.24'],
    ['round(1.234, 2)', '1.23'],
    ['round(1 / 3, 6)', '0.333333'],
    ['round(2, 10)', '2'],
    ['abs(-5)', '5'],
    ['coalesce({x}, 0, 2)', '0'],
    ['min({x}, 3, 2)', '2'],
    ['max({x}, -3, -2)', '-2'],
  ])('%s = %s exactly', (source, expected) => expect(calculate(source)?.eq(expected)).toBe(true));
  it.each([
    '{x} + 1',
    '1 - {x}',
    '{x} * 0',
    '1 / {x}',
    '0 / 0',
    '1 / (2-2)',
    '-{x}',
    'round({x})',
    'abs({x})',
    'min({x},{y})',
    'max({x},{y})',
    'coalesce({x},{y})',
  ])('propagates null: %s', (source) => expect(calculate(source)).toBeNull());
  it('resolves field values and short-circuits coalesce', () => {
    expect(calculate('{hours} * {rate}', { hours: '8', rate: '35' })?.eq(280)).toBe(true);
    expect(
      evaluateFormula(parseFormula('coalesce(1, {unused})'), () => {
        throw new Error('Must not resolve');
      })?.eq(1)
    ).toBe(true);
  });
  it('does not mutate Decimal global configuration', () => {
    const precision = Decimal.precision;
    calculate('1 / 3');
    expect(Decimal.precision).toBe(precision);
  });
});
