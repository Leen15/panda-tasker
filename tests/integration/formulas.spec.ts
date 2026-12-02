import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { FieldResponse } from '../../src/services/custom-field.service.js';
import { useApp } from './helpers/app.js';

describe('Formulas', () => {
  const { api, workspace, field, task, query } = useApp();

  it('computes Hours Cost and formula dependencies with exact decimals on reads and queries', async () => {
    const { project: p, list: l } = await workspace();
    const hours = await field(p.id, 'executed_hours');
    const rate = await field(p.id, 'hourly_rate', 'currency');
    const cost = await field(p.id, 'hours_cost', 'formula', {
      formula: '{executed_hours} * {hourly_rate}',
    });
    const total = await field(p.id, 'total_cost', 'formula', { formula: '{hours_cost} + 10' });
    const t = await task(l.id, 'Consulting', { values: { [hours.id]: '8.1', [rate.id]: '35.33' } });
    expect(t.values).toMatchObject({ [cost.id]: '286.173', [total.id]: '296.173' });
    expect((await query(l.id)).tasks[0].values).toMatchObject({
      [cost.id]: '286.173',
      [total.id]: '296.173',
    });
    await api.patch(`/tasks/${t.id}`, { values: { [hours.id]: '2' } });
    expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).values).toMatchObject({
      [cost.id]: '70.66',
      [total.id]: '80.66',
    });
  });

  it('returns null for division by zero', async () => {
    const { project: p, list: l } = await workspace();
    const denominator = await field(p.id, 'denominator');
    const result = await field(p.id, 'result', 'formula', { formula: '10 / {denominator}' });
    const t = await task(l.id, 'Zero', { values: { [denominator.id]: '0' } });
    expect(t.values[result.id]).toBeNull();
    expect((await query(l.id)).tasks[0].values[result.id]).toBeNull();
  });

  it('rejects a cycle on update and preserves the original formula', async () => {
    const { project: p, list: l } = await workspace();
    const a = await field(p.id, 'a', 'formula', { formula: '1' });
    const b = await field(p.id, 'b', 'formula', { formula: '{a} + 1' });
    const error = await api.error(
      'patch',
      `/fields/${a.id}`,
      { formula: '{b} + 1' },
      'FORMULA_INVALID'
    );
    expect(error.details).toMatchObject({ formulaErrorCode: 'FORMULA_CYCLE' });
    expect(
      (await api.get<FieldResponse[]>(`/projects/${p.id}/fields`)).find((f) => f.id === a.id)
        ?.formula
    ).toBe('1');
    expect((await task(l.id)).values).toMatchObject({ [a.id]: '1', [b.id]: '2' });
  });

  it('rejects references to an unknown field', async () => {
    const { project: p } = await workspace();
    await api.error(
      'post',
      `/projects/${p.id}/fields`,
      { name: 'Invalid', type: 'formula', formula: '{missing} * 2' },
      'FORMULA_INVALID'
    );
    expect(await api.get(`/projects/${p.id}/fields`)).toEqual([]);
  });

  it('rejects references to text fields', async () => {
    const { project: p } = await workspace();
    await field(p.id, 'notes', 'text');
    await api.error(
      'post',
      `/projects/${p.id}/fields`,
      { name: 'Invalid', type: 'formula', formula: '{notes} + 2' },
      'FORMULA_INVALID'
    );
    expect(await api.get<FieldResponse[]>(`/projects/${p.id}/fields`)).toHaveLength(1);
  });

  it('rejects writing calculated values on create/update and rolls back other edits', async () => {
    const { project: p, list: l } = await workspace();
    const f = await field(p.id, 'calculated', 'formula', { formula: '42' });
    await api.error(
      'post',
      '/tasks',
      { listId: l.id, title: 'Invalid', values: { [f.id]: '1' } },
      'FIELD_READ_ONLY'
    );
    expect((await query(l.id)).total).toBe(0);
    const t = await task(l.id, 'Original');
    await api.error(
      'patch',
      `/tasks/${t.id}`,
      { title: 'Invalid', values: { [f.id]: '2' } },
      'FIELD_READ_ONLY'
    );
    expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
      title: 'Original',
      values: { [f.id]: '42' },
    });
  });

  it('prevents deletion of fields referenced by formulas', async () => {
    const { project: p } = await workspace();
    const source = await field(p.id, 'source');
    await field(p.id, 'dependent', 'formula', { formula: '{source} * 2' });
    await api.error('delete', `/fields/${source.id}`, {}, 'FIELD_IN_USE_BY_FORMULA', 409);
    expect(await api.get<FieldResponse[]>(`/projects/${p.id}/fields`)).toHaveLength(2);
  });
});
