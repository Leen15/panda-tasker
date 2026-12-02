import type { TaskDetail } from '../../src/services/task.service.js';
import { Decimal } from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { ListResponse } from '../../src/services/list.service.js';
import { Task } from '../../src/models/task.entity.js';
import { TaskAttachment } from '../../src/models/task-attachment.entity.js';
import { TaskActivity } from '../../src/models/task-activity.entity.js';
import { useApp } from './helpers/app.js';

describe('one-level subtasks', () => {
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'panda-subtasks-'));
    vi.stubEnv('ATTACHMENT_STORAGE', 'local');
    vi.stubEnv('ATTACHMENT_LOCAL_DIR', directory);
  });
  const app = useApp();
  const { api, workspace, task, query, list, field } = app;
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it('creates normal tasks with independent fields and records parent set/change/remove', async () => {
    const { list: l } = await workspace();
    const p = await task(l.id, 'Parent');
    const q = await task(l.id, 'Other parent');
    const child = await task(l.id, 'Child', { parentId: p.id, statusId: l.statuses[1].id });
    expect(child).toMatchObject({
      parentId: p.id,
      parentTitle: p.title,
      statusId: l.statuses[1].id,
      subtaskCount: 0,
    });
    expect(await api.get(`/tasks/${p.id}`)).toMatchObject({ subtaskCount: 1, parentId: null });
    await api.patch(`/tasks/${child.id}`, { parentId: q.id });
    await api.patch(`/tasks/${child.id}`, { parentId: null });
    const events = await api.get<
      { payload: { parent?: { from: string | null; to: string | null } } }[]
    >(`/tasks/${child.id}/activity`);
    expect(
      events.filter((event) => event.payload.parent).map((event) => event.payload.parent)
    ).toEqual([
      { from: null, to: p.id },
      { from: p.id, to: q.id },
      { from: q.id, to: null },
    ]);
  });

  it('rejects depth, self-parenting, cycles, unknown parents and different lists atomically', async () => {
    const { project, list: l } = await workspace();
    const other = await list(project.id);
    const p = await task(l.id, 'Parent');
    const c = await task(l.id, 'Child', { parentId: p.id });
    const q = await task(l.id, 'Other parent');
    await api.error(
      'post',
      '/tasks',
      { listId: l.id, title: 'Grandchild', parentId: c.id },
      'TASK_DEPTH_INVALID'
    );
    await api.error('patch', `/tasks/${p.id}`, { parentId: p.id }, 'TASK_PARENT_INVALID');
    await api.error('patch', `/tasks/${p.id}`, { parentId: c.id }, 'TASK_DEPTH_INVALID');
    await api.error(
      'patch',
      `/tasks/${p.id}`,
      { title: 'Rollback', parentId: q.id },
      'TASK_DEPTH_INVALID'
    );
    await api.error(
      'post',
      '/tasks',
      { listId: other.id, title: 'Foreign', parentId: p.id },
      'TASK_PARENT_NOT_IN_LIST'
    );
    await api.error('patch', `/tasks/${c.id}`, { parentId: randomUUID() }, 'TASK_NOT_FOUND', 404);
    expect(await api.get(`/tasks/${p.id}`)).toMatchObject({ title: 'Parent', parentId: null });
    expect((await query(l.id)).total).toBe(3);
  });

  it('serializes competing reparent operations so cycles cannot race into existence', async () => {
    const { list: l } = await workspace();
    const a = await task(l.id, 'A');
    const b = await task(l.id, 'B');
    const responses = await Promise.all([
      request(app.httpServer()).patch(`/api/tasks/${a.id}`).send({ parentId: b.id }),
      request(app.httpServer()).patch(`/api/tasks/${b.id}`).send({ parentId: a.id }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  });

  it('reorders within sibling scopes and appends after reparenting or detaching', async () => {
    const { list: l } = await workspace();
    const p = await task(l.id, 'P');
    const q = await task(l.id, 'Q');
    const a = await task(l.id, 'A', { parentId: p.id });
    const b = await task(l.id, 'B', { parentId: p.id });
    const c = await task(l.id, 'C', { parentId: q.id });
    await api.post(`/tasks/${b.id}/move`, { anchor: { nextId: a.id } });
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([p.id, b.id, a.id, q.id, c.id]);
    for (const anchorId of [p.id, c.id])
      await api.error(
        'post',
        `/tasks/${a.id}/move`,
        { anchor: { previousId: anchorId } },
        'POSITION_ANCHOR_INVALID'
      );
    await api.patch(`/tasks/${b.id}`, { parentId: q.id });
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([p.id, a.id, q.id, c.id, b.id]);
    await api.patch(`/tasks/${b.id}`, { parentId: null });
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([p.id, a.id, q.id, c.id, b.id]);
    await api.post(`/tasks/${q.id}/move`, { anchor: { nextId: p.id } });
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([q.id, c.id, p.id, a.id, b.id]);
  });

  it.each([false, true])(
    'moves a parent and children atomically, including a parent/child bulk selection (%s)',
    async (bulk) => {
      const { project, list: l } = await workspace();
      const target = await list(project.id, 'Destination');
      const p = await task(l.id, 'P');
      const c = await task(l.id, 'C', { parentId: p.id });
      const secondChild = await task(l.id, 'Second', { parentId: p.id });
      await api.post(`/tasks/${secondChild.id}/move`, { anchor: { nextId: c.id } });
      const destination = { listId: target.id, statusId: target.statuses[1].id };
      if (bulk)
        await api.post(
          '/tasks/bulk',
          { taskIds: [p.id, c.id], action: { type: 'move', ...destination } },
          200
        );
      else await api.post(`/tasks/${p.id}/move`, destination);
      expect((await query(l.id)).total).toBe(0);
      expect((await query(target.id)).tasks.map((row) => row.id)).toEqual([
        p.id,
        secondChild.id,
        c.id,
      ]);
      expect(await api.get(`/tasks/${c.id}`)).toMatchObject({ ...destination, parentId: p.id });
      const events = await api.get<{ type: string }[]>(`/tasks/${c.id}/activity`);
      expect(events.filter((event) => event.type === 'moved')).toHaveLength(2);
    }
  );

  it('serializes opposing moves between lists without violating parent/list invariants', async () => {
    const { project, list: first } = await workspace();
    const second = await list(project.id, 'Second');
    const a = await task(first.id, 'A');
    const b = await task(second.id, 'B');
    const aChild = await task(first.id, 'A child', { parentId: a.id });
    const bChild = await task(second.id, 'B child', { parentId: b.id });
    await Promise.all([
      api.post(`/tasks/${a.id}/move`, { listId: second.id, statusId: second.statuses[0].id }),
      api.post(`/tasks/${b.id}/move`, { listId: first.id, statusId: first.statuses[0].id }),
    ]);
    expect(await api.get(`/tasks/${aChild.id}`)).toMatchObject({
      listId: second.id,
      parentId: a.id,
    });
    expect(await api.get(`/tasks/${bChild.id}`)).toMatchObject({
      listId: first.id,
      parentId: b.id,
    });
  });

  it('detaches a subtask moved alone and rolls back invalid destination moves', async () => {
    const { project, list: l } = await workspace();
    const target = await list(project.id);
    const p = await task(l.id, 'P');
    const c = await task(l.id, 'C', { parentId: p.id });
    await api.error(
      'post',
      `/tasks/${p.id}/move`,
      { listId: target.id, statusId: l.statuses[0].id },
      'STATUS_NOT_IN_LIST'
    );
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([p.id, c.id]);
    await api.post(`/tasks/${c.id}/move`, { listId: target.id, statusId: target.statuses[0].id });
    expect(await api.get(`/tasks/${c.id}`)).toMatchObject({ parentId: null, listId: target.id });
    expect(await api.get(`/tasks/${p.id}`)).toMatchObject({ subtaskCount: 0 });
  });

  it.each([false, true])(
    'deletes children, history and attachment files on single/bulk delete (%s)',
    async (bulk) => {
      const { list: l } = await workspace();
      const p = await task(l.id, 'P');
      const c = await task(l.id, 'C', { parentId: p.id });
      for (const id of [p.id, c.id])
        await request(app.httpServer())
          .post(`/api/tasks/${id}/attachments`)
          .query({ name: 'test.txt', mimeType: 'text/plain' })
          .set('Content-Type', 'application/octet-stream')
          .send(Buffer.from('subtask file'))
          .expect(201);
      expect(await readdir(directory)).toHaveLength(2);
      if (bulk) {
        const result = await api.post<{ deletedIds: string[] }>(
          '/tasks/bulk',
          { taskIds: [p.id], action: { type: 'delete' } },
          200
        );
        expect(result.deletedIds.sort()).toEqual([p.id, c.id].sort());
      } else await api.delete(`/tasks/${p.id}`);
      expect(await app.dataSource().manager.count(Task)).toBe(0);
      expect(await app.dataSource().manager.count(TaskAttachment)).toBe(0);
      expect(await app.dataSource().manager.count(TaskActivity)).toBe(0);
      expect(await readdir(directory)).toHaveLength(0);
    }
  );

  it('duplicates a child within its sibling scope and applies bulk properties to children independently', async () => {
    const { list: l } = await workspace();
    const parent = await task(l.id, 'P');
    const child = await task(l.id, 'C', { parentId: parent.id });
    const copy = await api.post<TaskDetail>(`/tasks/${child.id}/duplicate`);
    expect(copy.parentId).toBe(parent.id);
    expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({ subtaskCount: 2 });
    await api.post(
      '/tasks/bulk',
      { taskIds: [child.id, copy.id], action: { type: 'set_status', statusId: l.statuses[1].id } },
      200
    );
    expect((await api.get<TaskDetail>(`/tasks/${parent.id}`)).statusId).toBe(l.statuses[0].id);
    const children = (await query(l.id)).tasks.filter((row) => row.parentId === parent.id);
    expect(children.every((row) => row.statusId === l.statuses[1].id)).toBe(true);
    const parentCopy = await api.post<TaskDetail>(`/tasks/${parent.id}/duplicate`);
    expect(parentCopy).toMatchObject({ parentId: null, subtaskCount: 0 });
  });

  it('archives individually and keeps active children visible when their parent is archived', async () => {
    const { list: l } = await workspace();
    const p = await task(l.id, 'P');
    const c = await task(l.id, 'C', { parentId: p.id });
    await api.post(`/tasks/${p.id}/archive`);
    expect((await query(l.id)).tasks).toMatchObject([
      { id: c.id, parentId: p.id, parentTitle: 'P' },
    ]);
    await api.post(`/tasks/${p.id}/unarchive`);
    expect((await query(l.id)).tasks.map((row) => row.id)).toEqual([p.id, c.id]);
  });

  it('sorts siblings, paginates the tree and sums every filtered row in the displayed group', async () => {
    const { project, list: l } = await workspace();
    const amount = await field(project.id, 'amount', 'currency');
    const updated = await api.get<ListResponse>(`/lists/${l.id}`);
    const column = updated.columns.find((entry) => entry.fieldId === amount.id)!;
    await api.patch(`/lists/${l.id}/columns/${column.id}`, { aggregation: 'sum' });
    const p = await task(l.id, 'Z parent', { values: { [amount.id]: '0.1' } });
    const b = await task(l.id, 'B match', {
      parentId: p.id,
      statusId: l.statuses[1].id,
      values: { [amount.id]: '0.2' },
    });
    const a = await task(l.id, 'A match', { parentId: p.id, values: { [amount.id]: '0.3' } });
    const q = await task(l.id, 'A root', {
      statusId: l.statuses[1].id,
      values: { [amount.id]: '0.4' },
    });
    const sorting = { sort: [{ column: 'title', direction: 'asc' }] };
    expect((await query(l.id, sorting)).tasks.map((row) => row.id)).toEqual([
      q.id,
      p.id,
      a.id,
      b.id,
    ]);
    const grouped = await query(l.id, { groupByStatus: true });
    expect(grouped.tasks.map((row) => row.id)).toEqual([p.id, b.id, a.id, q.id]);
    expect(new Decimal(grouped.aggregates.total[column.id]!).eq('1')).toBe(true);
    expect(grouped.aggregates.byStatus[l.statuses[0].id]).toMatchObject({
      count: 3,
      values: { [column.id]: '0.6' },
    });
    expect(grouped.tasks.find((row) => row.id === b.id)?.groupStatusId).toBe(p.statusId);
    const filtered = await query(l.id, { search: 'match', groupByStatus: true });
    expect(filtered.total).toBe(2);
    expect(filtered.tasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: b.id,
          parentId: p.id,
          parentTitle: p.title,
          groupStatusId: b.statusId,
        }),
      ])
    );
    expect(filtered.aggregates.total[column.id]).toBe('0.5');
    expect(filtered.aggregates.byStatus[b.statusId]).toMatchObject({
      count: 1,
      values: { [column.id]: '0.2' },
    });
    const pages = await Promise.all(
      [0, 1, 2, 3].map((offset) => query(l.id, { ...sorting, limit: 1, offset }))
    );
    expect(pages.flatMap((page) => page.tasks.map((row) => row.id))).toEqual([
      q.id,
      p.id,
      a.id,
      b.id,
    ]);
    for (const page of pages) expect(page.aggregates.total).toEqual(grouped.aggregates.total);
  });
});
