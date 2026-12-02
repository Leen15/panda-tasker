import { Decimal } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import type { ListResponse } from '../../src/services/list.service.js';
import { useApp } from './helpers/app.js';

describe('Totals and filtered queries', () => {
  const { api, workspace, field, task, tag, query } = useApp();

  async function fixture() {
    const { project: p, list: l } = await workspace();
    const hours = await field(p.id, 'executed_hours');
    const rate = await field(p.id, 'hourly_rate', 'currency');
    const cost = await field(p.id, 'hours_cost', 'formula', {
      formula: '{executed_hours} * {hourly_rate}',
    });
    const a = await tag(p.id, 'A');
    const b = await tag(p.id, 'B');
    const updated = await api.get<ListResponse>(`/lists/${l.id}`);
    const hoursColumn = updated.columns.find((c) => c.fieldId === hours.id)!;
    const costColumn = updated.columns.find((c) => c.fieldId === cost.id)!;
    for (const column of [hoursColumn, costColumn])
      await api.patch(`/lists/${l.id}/columns/${column.id}`, { aggregation: 'sum' });
    const x = await task(l.id, 'Alpha consulting', {
      tagIds: [a.id, b.id],
      values: { [hours.id]: '0.1', [rate.id]: '10' },
    });
    const y = await task(l.id, 'Alpha support', {
      statusId: l.statuses[1].id,
      tagIds: [a.id],
      values: { [hours.id]: '0.2', [rate.id]: '20' },
    });
    const z = await task(l.id, 'Beta consulting', {
      tagIds: [b.id],
      values: { [hours.id]: '8.1', [rate.id]: '35.33' },
    });
    const empty = await task(l.id, 'Empty');
    const archived = await task(l.id, 'Alpha archived', {
      tagIds: [a.id, b.id],
      values: { [hours.id]: '100', [rate.id]: '100' },
    });
    await api.post(`/tasks/${archived.id}/archive`);
    return { l, hours, cost, hoursColumn, costColumn, a, b, x, y, z, empty };
  }

  function exact(value: string | null | undefined, expected: string) {
    expect(value).toBeTypeOf('string');
    expect(new Decimal(value!).equals(expected)).toBe(true);
  }

  it('sums decimal values exactly, excludes archives and returns per-status subtotals', async () => {
    const { l, hoursColumn: h, costColumn: c, cost, z } = await fixture();
    const result = await query(l.id);
    expect(result.total).toBe(4);
    exact(result.aggregates.total[h.id], '8.4');
    exact(result.aggregates.total[c.id], '291.173');
    expect(result.tasks.find((t) => t.id === z.id)?.values[cost.id]).toBe('286.173');
    expect(result.aggregates.byStatus[l.statuses[0].id].count).toBe(3);
    exact(result.aggregates.byStatus[l.statuses[0].id].values[h.id], '8.2');
    exact(result.aggregates.byStatus[l.statuses[0].id].values[c.id], '287.173');
    expect(result.aggregates.byStatus[l.statuses[1].id].count).toBe(1);
    exact(result.aggregates.byStatus[l.statuses[1].id].values[h.id], '0.2');
  });

  it('respects search in totals and returns exact 0.1 + 0.2', async () => {
    const { l, hoursColumn: h, costColumn: c, x, y } = await fixture();
    const result = await query(l.id, { search: 'Alpha' });
    expect(result.total).toBe(2);
    expect(result.tasks.map((t) => t.id)).toEqual([x.id, y.id]);
    exact(result.aggregates.total[h.id], '0.3');
    exact(result.aggregates.total[c.id], '5');
  });

  it('respects status filters in rows, totals and groups', async () => {
    const { l, hoursColumn: h, y } = await fixture();
    const result = await query(l.id, { statusIds: [l.statuses[1].id] });
    expect(result.total).toBe(1);
    expect(result.tasks.map((t) => t.id)).toEqual([y.id]);
    exact(result.aggregates.total[h.id], '0.2');
    expect(Object.keys(result.aggregates.byStatus)).toEqual([l.statuses[1].id]);
  });

  it.each([
    ['any', ['x', 'y', 'z'], '8.4'],
    ['all', ['x'], '0.1'],
    ['none', ['empty'], null],
  ] as const)('respects tag mode %s in totals', async (tagMode, keys, expected) => {
    const f = await fixture();
    const result = await query(f.l.id, { tagIds: [f.a.id, f.b.id], tagMode });
    expect(result.total).toBe(keys.length);
    expect(result.tasks.map((t) => t.id)).toEqual(keys.map((key) => f[key].id));
    if (expected === null) expect(result.aggregates.total[f.hoursColumn.id]).toBeNull();
    else exact(result.aggregates.total[f.hoursColumn.id], expected);
  });

  it.each([
    ['gt', '0.1', ['y', 'z'], '8.3'],
    ['lte', '0.2', ['x', 'y'], '0.3'],
    ['is_empty', undefined, ['empty'], null],
  ] as const)('respects field filter %s in totals', async (op, value, keys, expected) => {
    const f = await fixture();
    const result = await query(f.l.id, { fieldFilters: [{ fieldId: f.hours.id, op, value }] });
    expect(result.total).toBe(keys.length);
    expect(result.tasks.map((t) => t.id)).toEqual(keys.map((key) => f[key].id));
    if (expected === null) expect(result.aggregates.total[f.hoursColumn.id]).toBeNull();
    else exact(result.aggregates.total[f.hoursColumn.id], expected);
  });

  it('computes totals on the entire filtered set even with limit=1 and an offset', async () => {
    const { l } = await fixture();
    const full = await query(l.id, { search: 'Alpha' });
    const page = await query(l.id, { search: 'Alpha', limit: 1 });
    const next = await query(l.id, { search: 'Alpha', limit: 1, offset: 1 });
    expect(page.tasks).toHaveLength(1);
    expect(next.tasks).toHaveLength(1);
    expect(page.tasks[0].id).not.toBe(next.tasks[0].id);
    for (const result of [page, next]) {
      expect(result.total).toBe(2);
      expect(result.aggregates).toEqual(full.aggregates);
    }
  });

  it.each(['sum', 'avg'])('rejects %s aggregation on a non-numeric column', async (aggregation) => {
    const { project: p, list: l } = await workspace();
    const text = await field(p.id, 'notes', 'text');
    const updated = await api.get<ListResponse>(`/lists/${l.id}`);
    const column = updated.columns.find((c) => c.fieldId === text.id)!;
    const title = updated.columns.find((c) => c.builtin === 'title')!;
    for (const c of [column, title])
      await api.error(
        'patch',
        `/lists/${l.id}/columns/${c.id}`,
        { aggregation },
        'QUERY_COLUMN_INVALID'
      );
    expect(
      (await api.get<ListResponse>(`/lists/${l.id}`)).columns.every((c) => c.aggregation === 'none')
    ).toBe(true);
  });

  it.each(['constructor', '__proto__', 'toString', 'tags DESC; DROP TABLE tasks; --'])(
    'rejects unknown sort expression %s before executing SQL',
    async (column) => {
      const { list } = await workspace();
      await api.error(
        'post',
        `/lists/${list.id}/tasks/query`,
        {
          sort: [{ column, direction: 'asc' }],
        },
        'QUERY_COLUMN_INVALID'
      );
      expect((await query(list.id)).total).toBe(0);
    }
  );

  it('sorts multi-value tags by normalized names, keeps empty tags last and manual ties stable', async () => {
    const { project, list } = await workspace();
    const alpha = await tag(project.id, 'alpha');
    const beta = await tag(project.id, 'Beta');
    const b = await task(list.id, 'Kept B', { tagIds: [beta.id] });
    const a1 = await task(list.id, 'Kept A first', { tagIds: [alpha.id] });
    const ab = await task(list.id, 'Kept AB', { tagIds: [beta.id, alpha.id] });
    const a2 = await task(list.id, 'Kept A second', { tagIds: [alpha.id] });
    const empty = await task(list.id, 'Kept empty');
    const excluded = await task(list.id, 'Excluded', { tagIds: [alpha.id] });
    const asc = await query(list.id, {
      search: 'Kept',
      sort: [{ column: 'tags', direction: 'asc' }],
    });
    const desc = await query(list.id, {
      search: 'Kept',
      sort: [{ column: 'tags', direction: 'desc' }],
    });
    expect(asc.tasks.map((task) => task.id)).toEqual([a1.id, a2.id, ab.id, b.id, empty.id]);
    expect(desc.tasks.map((task) => task.id)).toEqual([b.id, ab.id, a1.id, a2.id, empty.id]);
    expect(asc.total).toBe(5);
    expect(desc.aggregates).toEqual(asc.aggregates);
    const manual = await query(list.id);
    expect(manual.tasks.map((task) => task.id)).toEqual([
      b.id,
      a1.id,
      ab.id,
      a2.id,
      empty.id,
      excluded.id,
    ]);
  });
});
