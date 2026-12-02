import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { ListResponse } from '../../src/services/list.service.js';
import type { ActivityResponse } from '../../src/services/activity.service.js';
import { useApp } from './helpers/app.js';

describe('List statuses', () => {
  const { api, workspace, list, task, query } = useApp();

  it('keeps statuses independent and rejects a foreign status on create/update', async () => {
    const { project: p, list: a } = await workspace();
    const b = await list(p.id, 'B');
    expect(a.statuses.map((s) => s.id)).not.toEqual(b.statuses.map((s) => s.id));
    await api.error(
      'post',
      '/tasks',
      { listId: a.id, title: 'Invalid', statusId: b.statuses[0].id },
      'STATUS_NOT_IN_LIST'
    );
    expect((await query(a.id)).total).toBe(0);
    const t = await task(a.id);
    await api.error(
      'patch',
      `/tasks/${t.id}`,
      { statusId: b.statuses[0].id },
      'STATUS_NOT_IN_LIST'
    );
    expect(await api.get(`/tasks/${t.id}`)).toMatchObject({ statusId: a.statuses[0].id });
    await api.patch(`/statuses/${a.statuses[0].id}`, { name: 'Working' });
    expect((await api.get<ListResponse>(`/lists/${b.id}`)).statuses[0].name).toBe('To do');
  });

  it('renames a status and rejects case-insensitive name conflicts within its list', async () => {
    const { list: l } = await workspace();
    await api.patch(`/statuses/${l.statuses[0].id}`, { name: 'Working' });
    await api.error(
      'patch',
      `/statuses/${l.statuses[1].id}`,
      { name: 'working' },
      'STATUS_NAME_TAKEN',
      409
    );
    expect((await api.get<ListResponse>(`/lists/${l.id}`)).statuses.map((s) => s.name)).toEqual([
      'Working',
      'Done',
    ]);
  });

  it('sets and clears completedAt for every task when the category changes', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    const completed = await task(l.id, 'Already completed', { statusId: l.statuses[1].id });
    await api.patch(`/statuses/${l.statuses[0].id}`, { category: 'completed' });
    for (const t of [a, b])
      expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).completedAt).toEqual(expect.any(String));
    await api.patch(`/statuses/${l.statuses[0].id}`, { category: 'active' });
    for (const t of [a, b])
      expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).completedAt).toBeNull();
    expect((await api.get<TaskDetail>(`/tasks/${completed.id}`)).completedAt).toBe(
      completed.completedAt
    );
  });

  it('requires replacement for a used status, reassigns tasks and records activity', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    const [from, to] = l.statuses;
    await api.error('delete', `/statuses/${from.id}`, {}, 'STATUS_REPLACEMENT_REQUIRED');
    expect((await api.get<ListResponse>(`/lists/${l.id}`)).statuses).toHaveLength(2);
    await api.post(`/statuses/${from.id}/delete`, { replacementStatusId: to.id }, 204);
    for (const t of [a, b]) {
      expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
        statusId: to.id,
        completedAt: expect.any(String),
      });
      expect(await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'status_changed',
            payload: { from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name } },
          }),
        ])
      );
    }
  });

  it('cannot delete the last status even when it is unused', async () => {
    const { list: l } = await workspace();
    await api.delete(`/statuses/${l.statuses[1].id}`);
    await api.error('delete', `/statuses/${l.statuses[0].id}`, {}, 'STATUS_LAST_IN_LIST');
    expect((await api.get<ListResponse>(`/lists/${l.id}`)).statuses).toHaveLength(1);
  });
});
