import { Decimal } from 'decimal.js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  collectFieldKeys,
  compileFormulaToSql,
  evaluateFormula,
  parseFormula,
} from '../../src/services/formula/index.js';

const cases: Array<[string, Record<string, string | null>]> = [
  ['(1 / 3) * 100000000000000000000', {}],
  ['1.0000000000000000000000000 / 3', {}],
  ['0.1 + 0.2', {}],
  ['0.3 - 0.2', {}],
  ['8 * 35', {}],
  ['35 * 8.25', {}],
  ['999999999999999999999999999999 + 0.1', {}],
  ['12345678901234567890 * 12345678901234567890', {}],
  ['{a} + {b} * 2', { a: '0.1', b: '0.2' }],
  ['({a} + {b}) * -2', { a: '0.1', b: '0.2' }],
  ['{a} + 2', { a: null }],
  ['2 - {a}', { a: null }],
  ['{a} * 0', { a: null }],
  ['{a} / {b}', { a: '1', b: '3' }],
  ['{a} / {b}', { a: '0.1', b: '0.2' }],
  ['{a} / {b}', { a: '3', b: '0' }],
  ['{a} / {b}', { a: null, b: '0' }],
  ['{a} / {b}', { a: '1', b: null }],
  ['0 / 0', {}],
  ['20 / 2 / 5', {}],
  ['round(-2.5)', {}],
  ['round(2.5)', {}],
  ['round(-1.235, 2)', {}],
  ['round(1.2345, 3)', {}],
  ['round(1 / 7, 10)', {}],
  ['round({a}, 10)', { a: null }],
  ['abs({a})', { a: '-1.25' }],
  ['abs({a})', { a: null }],
  ['coalesce({a}, {b}, 3)', { a: null, b: '0' }],
  ['coalesce({a}, {b})', { a: null, b: null }],
  ['coalesce(1 / 0, 2)', {}],
  ['min({a}, {b}, -3)', { a: null, b: '2' }],
  ['max({a}, {b}, -3)', { a: null, b: '2' }],
  ['min({a}, {b})', { a: null, b: null }],
  ['max({a}, {b})', { a: null, b: null }],
  ['round(max(abs({a}), coalesce({b}, 1)) * 8.25, 2)', { a: '-35', b: null }],
];

describe('formula SQL matches PostgreSQL numeric', () => {
  const client = new pg.Client({
    host: process.env.POSTGRES_HOST ?? 'localhost',
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_USER ?? 'postgres',
    password: process.env.POSTGRES_PASSWORD ?? 'postgres',
    // Only evaluates SELECT expressions: use the maintenance DB, which exists in CI as well.
    database: 'postgres',
    connectionTimeoutMillis: 5000,
  });
  beforeAll(async () => {
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
  });
  it.each(cases)('%s with %j', async (source, values) => {
    const node = parseFormula(source);
    const keys = collectFieldKeys(node);
    const sql = compileFormulaToSql(node, (key) => `$${keys.indexOf(key) + 1}::numeric`);
    const result = await client.query(
      `SELECT ${sql} AS v`,
      keys.map((key) => values[key])
    );
    const actual: string | null = result.rows[0].v;
    const expected = evaluateFormula(node, (key) =>
      values[key] === null ? null : new Decimal(values[key])
    );
    if (expected === null) {
      expect(actual).toBeNull();
      return;
    }
    expect(actual).not.toBeNull();
    const databaseValue = new Decimal(actual!);
    if (source.includes('/')) {
      expect(databaseValue.toDecimalPlaces(6).eq(expected.toDecimalPlaces(6))).toBe(true);
      return;
    }
    expect(databaseValue.eq(expected)).toBe(true);
  });
  it('emits parenthesized typed literals and trusted field expressions', () => {
    expect(compileFormulaToSql(parseFormula('0.1 + {x}'), () => '$1::numeric')).toBe(
      "(('0.1'::numeric) + ($1::numeric))"
    );
  });
});
