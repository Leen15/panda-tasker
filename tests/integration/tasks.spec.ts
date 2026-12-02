import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { ActivityResponse } from '../../src/services/activity.service.js';
import { useApp } from './helpers/app.js';

describe('Tasks', () => {
  const { api, workspace, project, list, field, task, tag, query } = useApp();

  it('uses the first status by default and persists edits with activity payloads', async () => {
    const { project: p, list: l } = await workspace();
    const hours = await field(p.id, 'hours');
    const t = await task(l.id, 'Original');
    expect(t.statusId).toBe(l.statuses[0].id);
    await api.patch(`/tasks/${t.id}`, {
      title: 'Updated',
      statusId: l.statuses[1].id,
      startDate: '2026-01-01',
      dueDate: '2026-12-31',
      values: { [hours.id]: '8.1' },
    });
    expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
      title: 'Updated',
      statusId: l.statuses[1].id,
      completedAt: expect.any(String),
      startDate: '2026-01-01',
      dueDate: '2026-12-31',
      values: { [hours.id]: '8.1' },
    });
    const activity = await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`);
    expect(activity.map((a) => a.type)).toEqual(
      expect.arrayContaining([
        'task_created',
        'title_changed',
        'status_changed',
        'dates_changed',
        'field_changed',
      ])
    );
    expect(activity.find((a) => a.type === 'title_changed')?.payload).toEqual({
      from: 'Original',
      to: 'Updated',
    });
    expect(activity.find((a) => a.type === 'field_changed')?.payload).toMatchObject({
      fieldId: hours.id,
      from: null,
      to: '8.1',
    });
    expect(activity.find((a) => a.type === 'dates_changed')?.payload).toMatchObject({
      dueDate: { from: null, to: '2026-12-31' },
    });
    await api.patch(`/tasks/${t.id}`, { statusId: l.statuses[0].id });
    expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).completedAt).toBeNull();
  });

  it.each(['2026-02-30', '2026-13-01', 'not-a-date'])(
    'rejects invalid date %s without partial writes',
    async (date) => {
      const { list: l } = await workspace();
      await api.error(
        'post',
        '/tasks',
        { listId: l.id, title: 'Invalid', dueDate: date },
        'VALIDATION_FAILED'
      );
      expect((await query(l.id)).total).toBe(0);
      const t = await task(l.id, 'Original');
      await api.error(
        'patch',
        `/tasks/${t.id}`,
        { title: 'Should roll back', startDate: date },
        'VALIDATION_FAILED'
      );
      expect(await api.get(`/tasks/${t.id}`)).toMatchObject({ title: 'Original', startDate: null });
      expect(await api.get<ActivityResponse[]>(`/tasks/${t.id}/activity`)).toHaveLength(2);
    }
  );

  it('persists a reorder between anchors across repeated queries', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    const c = await task(l.id, 'C');
    await api.post(`/tasks/${c.id}/move`, { anchor: { previousId: a.id, nextId: b.id } });
    for (let i = 0; i < 2; i++)
      expect((await query(l.id)).tasks.map((t) => t.id)).toEqual([a.id, c.id, b.id]);
  });

  it('bulk ordered moves persist input order, record activity and reject invalid scopes atomically', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    const c = await task(l.id, 'C');
    const d = await task(l.id, 'D');
    const action = {
      type: 'move',
      listId: l.id,
      statusId: l.statuses[1].id,
      anchor: { previousId: d.id },
    };
    await api.post('/tasks/bulk', { taskIds: [c.id, a.id], action }, 200);
    for (let i = 0; i < 2; i++) {
      const rows = (await query(l.id)).tasks;
      expect(rows.map((row) => row.id)).toEqual([b.id, d.id, c.id, a.id]);
      expect(rows.filter((row) => row.statusId === l.statuses[1].id).map((row) => row.id)).toEqual([
        c.id,
        a.id,
      ]);
    }
    for (const id of [a.id, c.id]) {
      const activity = await api.get<ActivityResponse[]>(`/tasks/${id}/activity`);
      expect(activity).toContainEqual(
        expect.objectContaining({
          type: 'moved',
          payload: { position: { from: expect.any(String), to: expect.any(String) } },
        })
      );
    }
    const before = (await query(l.id)).tasks;
    await api.error(
      'post',
      '/tasks/bulk',
      { taskIds: [a.id, c.id], action: { ...action, anchor: { previousId: a.id } } },
      'POSITION_ANCHOR_INVALID'
    );
    const foreign = await task((await workspace()).list.id);
    await api.error(
      'post',
      '/tasks/bulk',
      { taskIds: [a.id, c.id], action: { ...action, anchor: { previousId: foreign.id } } },
      'POSITION_ANCHOR_INVALID'
    );
    expect((await query(l.id)).tasks).toEqual(before);
  });

  it('treats a null bulk move anchor as omitted, matching optional DTO validation', async () => {
    const { project: p, list: source } = await workspace();
    const destination = await list(p.id, 'Destination');
    const a = await task(source.id, 'A');
    const b = await task(source.id, 'B');
    await api.post(
      '/tasks/bulk',
      {
        taskIds: [a.id, b.id],
        action: {
          type: 'move',
          listId: destination.id,
          statusId: destination.statuses[0].id,
          anchor: null,
        },
      },
      200
    );
    expect((await query(source.id)).tasks).toHaveLength(0);
    expect((await query(destination.id)).tasks.map((row) => row.id)).toEqual([a.id, b.id]);
  });

  it('bulk ordered subtasks remain siblings with their own statuses; mixed parents are rejected', async () => {
    const { list: l } = await workspace();
    const parent = await task(l.id, 'Parent');
    const a = await api.post<TaskDetail>('/tasks', {
      listId: l.id,
      title: 'A',
      parentId: parent.id,
    });
    const b = await api.post<TaskDetail>('/tasks', {
      listId: l.id,
      title: 'B',
      parentId: parent.id,
      statusId: l.statuses[1].id,
    });
    const c = await api.post<TaskDetail>('/tasks', {
      listId: l.id,
      title: 'C',
      parentId: parent.id,
    });
    const action = {
      type: 'move',
      listId: l.id,
      statusId: l.statuses[0].id,
      anchor: { nextId: a.id },
    };
    await api.post('/tasks/bulk', { taskIds: [b.id, c.id], action }, 200);
    const children = (await query(l.id)).tasks.filter((row) => row.parentId === parent.id);
    expect(children.map((row) => row.id)).toEqual([b.id, c.id, a.id]);
    expect(children[0].statusId).toBe(l.statuses[1].id);
    await api.error(
      'post',
      '/tasks/bulk',
      { taskIds: [parent.id, b.id, c.id], action },
      'POSITION_ANCHOR_INVALID'
    );
    const other = await task(l.id, 'Other');
    await api.error(
      'post',
      '/tasks/bulk',
      { taskIds: [other.id, b.id], action },
      'BULK_SELECTION_INVALID'
    );
  });

  it('maps destination status automatically and accepts cross-project moves', async () => {
    const { project: p, list: a } = await workspace();
    const b = await list(p.id, 'B');
    const foreign = await list((await project('Other')).id);
    const t = await task(a.id);
    await api.post(`/tasks/${t.id}/move`, { listId: b.id });
    expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
      listId: b.id,
      statusId: b.statuses[0].id,
    });
    await api.post(`/tasks/${t.id}/move`, { listId: foreign.id });
    expect(await api.get(`/tasks/${t.id}`)).toMatchObject({
      listId: foreign.id,
      statusId: foreign.statuses[0].id,
    });
    await api.post(`/tasks/${t.id}/move`, { listId: b.id, statusId: b.statuses[1].id });
    expect((await query(a.id)).total).toBe(0);
    expect((await query(b.id)).tasks[0]).toMatchObject({
      id: t.id,
      listId: b.id,
      statusId: b.statuses[1].id,
    });
  });

  it('duplicates content, tags, values and dates immediately after source, without copying conversation/history', async () => {
    const { project: p, list: l } = await workspace();
    const f = await field(p.id, 'amount', 'currency');
    const label = await tag(p.id, 'Annual');
    const source = await task(l.id, 'Original', {
      description: '<p>Contract</p>',
      tagIds: [label.id],
      values: { [f.id]: '12.35' },
      startDate: '2026-01-01',
      dueDate: '2026-12-31',
    });
    const next = await task(l.id, 'Next');
    await api.post(`/tasks/${source.id}/comments`, { body: '<p>Private history</p>' });
    await api.patch(`/tasks/${source.id}`, { title: 'Annual contract' });
    const copy = await api.post<TaskDetail>(`/tasks/${source.id}/duplicate`);
    expect(copy.id).not.toBe(source.id);
    expect(copy).toMatchObject({
      title: 'Annual contract',
      listId: l.id,
      statusId: source.statusId,
      description: source.description,
      startDate: source.startDate,
      dueDate: source.dueDate,
      tagIds: source.tagIds,
      values: source.values,
      commentCount: 0,
    });
    expect((await query(l.id)).tasks.map((t) => t.id)).toEqual([source.id, copy.id, next.id]);
    expect(await api.get(`/tasks/${copy.id}/comments`)).toEqual([]);
    expect(
      (await api.get<ActivityResponse[]>(`/tasks/${copy.id}/activity`)).map((a) => a.type)
    ).toEqual(['task_duplicated']);
    expect(await api.get<ActivityResponse[]>(`/tasks/${source.id}/activity`)).toHaveLength(3);
  });

  it('archives/unarchives and honors exclude, only and include filters', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    await api.post(`/tasks/${b.id}/archive`);
    expect((await query(l.id)).tasks.map((t) => t.id)).toEqual([a.id]);
    expect((await query(l.id, { archived: 'only' })).tasks.map((t) => t.id)).toEqual([b.id]);
    expect((await query(l.id, { archived: 'include' })).total).toBe(2);
    await api.post(`/tasks/${b.id}/unarchive`);
    expect((await query(l.id)).total).toBe(2);
    expect((await query(l.id, { archived: 'only' })).total).toBe(0);
  });
});
