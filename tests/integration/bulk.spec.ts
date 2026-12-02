import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { TaskRow } from '../../src/services/task-query.service.js';
import type { ActivityResponse } from '../../src/services/activity.service.js';
import { useApp } from './helpers/app.js';

describe('Bulk tasks', () => {
  const { api, workspace, list, task, tag, query } = useApp();
  const bulk = (taskIds: string[], action: Record<string, unknown>) =>
    api.post<{ tasks: TaskRow[]; deletedIds: string[] }>('/tasks/bulk', { taskIds, action }, 200);

  it('sets status for a single list and records changes for every task', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    await bulk([a.id, b.id], { type: 'set_status', statusId: l.statuses[1].id });
    for (const t of [a, b]) {
      expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
        statusId: l.statuses[1].id,
        completedAt: expect.any(String),
      });
      expect(
        (await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`)).map((a) => a.type)
      ).toContain('status_changed');
    }
  });

  it('rejects ambiguous mixed lists atomically and accepts statusByList', async () => {
    const { project: p, list: a } = await workspace();
    const b = await list(p.id, 'B');
    const x = await task(a.id, 'A');
    const y = await task(b.id, 'B');
    await api.error(
      'post',
      '/tasks/bulk',
      { taskIds: [x.id, y.id], action: { type: 'set_status', statusId: a.statuses[1].id } },
      'STATUS_AMBIGUOUS_FOR_SELECTION'
    );
    for (const t of [x, y]) {
      expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
        statusId: t.statusId,
        completedAt: null,
      });
      expect(await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`)).toHaveLength(2);
    }
    await bulk([x.id, y.id], {
      type: 'set_status',
      statusByList: { [a.id]: a.statuses[1].id, [b.id]: b.statuses[1].id },
    });
    expect(await api.get(`/tasks/${x.id}`)).toMatchObject({ statusId: a.statuses[1].id });
    expect(await api.get(`/tasks/${y.id}`)).toMatchObject({ statusId: b.statuses[1].id });
  });

  it('rolls back an invalid per-list mapping without activity or task changes', async () => {
    const { project: p, list: a } = await workspace();
    const b = await list(p.id, 'B');
    const x = await task(a.id, 'A');
    const y = await task(b.id, 'B');
    await api.error(
      'post',
      '/tasks/bulk',
      {
        taskIds: [x.id, y.id],
        action: {
          type: 'set_status',
          statusByList: { [a.id]: a.statuses[1].id, [b.id]: a.statuses[1].id },
        },
      },
      'STATUS_NOT_IN_LIST'
    );
    for (const t of [x, y]) {
      expect(await api.get(`/tasks/${t.id}`)).toMatchObject({ statusId: t.statusId });
      expect(await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`)).toHaveLength(2);
    }
  });

  it('adds tags preserving existing links and removes only selected tags', async () => {
    const { project: p, list: l } = await workspace();
    const keep = await tag(p.id, 'Keep');
    const add = await tag(p.id, 'Added');
    const x = await task(l.id, 'A', { tagIds: [keep.id] });
    const y = await task(l.id, 'B', { tagIds: [add.id] });
    await bulk([x.id, y.id], { type: 'add_tags', tagIds: [add.id] });
    expect((await api.get<TaskDetail>(`/tasks/${x.id}`)).tagIds).toEqual([add.id, keep.id]);
    expect((await api.get<TaskDetail>(`/tasks/${y.id}`)).tagIds).toEqual([add.id]);
    await bulk([x.id, y.id], { type: 'remove_tags', tagIds: [add.id] });
    expect((await api.get<TaskDetail>(`/tasks/${x.id}`)).tagIds).toEqual([keep.id]);
    expect((await api.get<TaskDetail>(`/tasks/${y.id}`)).tagIds).toEqual([]);
  });

  it('moves a selection to a destination list/status', async () => {
    const { project: p, list: a } = await workspace();
    const b = await list(p.id, 'Destination');
    const x = await task(a.id, 'A');
    const y = await task(a.id, 'B');
    await bulk([x.id, y.id], { type: 'move', listId: b.id, statusId: b.statuses[1].id });
    expect((await query(a.id)).total).toBe(0);
    const result = await query(b.id);
    expect(result.tasks.map((t) => t.id)).toEqual([x.id, y.id]);
    expect(result.tasks.every((t) => t.statusId === b.statuses[1].id)).toBe(true);
  });

  it('duplicates each selected task and deletes only the selection', async () => {
    const { list: l } = await workspace();
    const x = await task(l.id, 'A');
    const y = await task(l.id, 'B');
    const result = await bulk([x.id, y.id], { type: 'duplicate' });
    const copies = result.tasks.filter((t) => ![x.id, y.id].includes(t.id));
    expect(copies).toHaveLength(2);
    expect((await query(l.id)).tasks.map((t) => t.title)).toEqual(['A', 'A', 'B', 'B']);
    const deleted = await bulk([x.id, y.id], { type: 'delete' });
    expect(deleted.deletedIds).toEqual([x.id, y.id]);
    expect(deleted.tasks).toEqual([]);
    expect((await query(l.id)).tasks.map((t) => t.id).sort()).toEqual(
      copies.map((t) => t.id).sort()
    );
  });

  it('rejects more than 500 ids before mutation', async () => {
    const { list: l } = await workspace();
    const t = await task(l.id);
    await api.error(
      'post',
      '/tasks/bulk',
      {
        taskIds: [t.id, ...Array.from({ length: 500 }, () => randomUUID())],
        action: { type: 'delete' },
      },
      'VALIDATION_FAILED'
    );
    expect((await query(l.id)).tasks.map((t) => t.id)).toEqual([t.id]);
  });
});
