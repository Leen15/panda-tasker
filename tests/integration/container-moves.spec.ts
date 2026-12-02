import { afterEach, describe, expect, it, vi } from 'vitest';
import { useApp } from './helpers/app.js';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { FieldResponse } from '../../src/services/custom-field.service.js';
import type { ListResponse } from '../../src/services/list.service.js';
import { User } from '../../src/models/user.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { TaskService } from '../../src/services/task.service.js';
import { ActivityOrigin } from '../../src/models/task-activity.entity.js';
import { actorContext } from '../../src/utils/actor.js';

describe('container moves', () => {
  const app = useApp();
  const { api, workspace, task, field, tag, list, query } = app;
  afterEach(() => vi.restoreAllMocks());
  it('copies only used tags and resolves destination tags in one query', async () => {
    const source = await workspace();
    const target = await workspace();
    for (let i = 0; i < 8; i++) await tag(source.project.id, `Unused ${i}`);
    const reused = await api.post<{ id: string }>(`/projects/${target.project.id}/tags`, {
      name: 'Reused',
      color: 'red',
    });
    const usedTags = [await tag(source.project.id, 'REUSED'), await tag(source.project.id, 'New')];
    const tagged = await task(source.list.id, 'Tagged', { tagIds: usedTags.map((t) => t.id) });
    const untagged = await task(source.list.id, 'Untagged');
    const log = vi.spyOn(app.dataSource().logger, 'logQuery');
    await api.post(`/tasks/${untagged.id}/move`, { listId: target.list.id });
    expect(log.mock.calls.filter(([sql]) => /SELECT.*FROM "project_tags"/s.test(sql))).toHaveLength(
      1
    );
    log.mockClear();
    await api.post(`/tasks/${tagged.id}/move`, { listId: target.list.id });
    expect(log.mock.calls.filter(([sql]) => /SELECT.*FROM "project_tags"/s.test(sql))).toHaveLength(
      2
    );
    const tags = await api.get<{ id: string; name: string; color: string }[]>(
      `/projects/${target.project.id}/tags`
    );
    expect(tags).toHaveLength(2);
    expect(tags).toContainEqual(
      expect.objectContaining({ id: reused.id, name: 'Reused', color: 'red' })
    );
    expect((await api.get<TaskDetail>(`/tasks/${tagged.id}`)).tagIds.sort()).toEqual(
      tags.map((t) => t.id).sort()
    );
  });
  it('moves a subtree across projects preserving values, tags, comments and individual status categories', async () => {
    const source = await workspace();
    const target = await workspace();
    const hours = await field(source.project.id, 'hours');
    await field(source.project.id, 'total', 'formula', { formula: '{hours} * 2' });
    const label = await tag(source.project.id, 'Keep');
    const parent = await task(source.list.id, 'Parent', {
      tagIds: [label.id],
      values: { [hours.id]: '1.25' },
    });
    const child = await task(source.list.id, 'Child', {
      parentId: parent.id,
      statusId: source.list.statuses[1].id,
      tagIds: [label.id],
      values: { [hours.id]: '2.5' },
    });
    await api.post(`/tasks/${child.id}/comments`, { body: '<p>Keep comment</p>' });
    await api.post(`/tasks/${parent.id}/move`, { listId: target.list.id });
    const fields = await api.get<FieldResponse[]>(`/projects/${target.project.id}/fields`);
    const targetHours = fields.find((f) => f.key === 'hours')!;
    const total = fields.find((f) => f.key === 'total')!;
    const tags = await api.get<{ id: string; name: string }[]>(
      `/projects/${target.project.id}/tags`
    );
    const moved = await api.get<TaskDetail>(`/tasks/${child.id}`);
    expect(moved).toMatchObject({
      parentId: parent.id,
      projectId: target.project.id,
      listId: target.list.id,
      statusId: target.list.statuses[1].id,
      commentCount: 1,
      tagIds: [tags[0].id],
    });
    expect(moved.values[targetHours.id]).toBe('2.5');
    expect(moved.values[total.id]).toBe('5');
    expect((await query(source.list.id)).total).toBe(0);
    expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({
      statusId: target.list.statuses[0].id,
    });
    expect(
      (await api.get<FieldResponse[]>(`/projects/${source.project.id}/fields`)).map((f) => f.id)
    ).toContain(hours.id);
  });
  it.each(['single', 'bulk'])(
    'moves a subtree with explicit status and project/list history (%s)',
    async (mode) => {
      const source = await workspace();
      const target = await workspace();
      const hours = await field(source.project.id, 'hours');
      const label = await tag(source.project.id, 'Keep');
      const parent = await task(source.list.id, 'Parent', {
        tagIds: [label.id],
        values: { [hours.id]: '1.25' },
      });
      const child = await task(source.list.id, 'Child', {
        parentId: parent.id,
        tagIds: [label.id],
        values: { [hours.id]: '2.5' },
      });
      await api.post(`/tasks/${child.id}/comments`, { body: '<p>Keep comment</p>' });
      const destination = { listId: target.list.id, statusId: target.list.statuses[1].id };
      if (mode === 'bulk') {
        const result = await api.post<{ tasks: TaskDetail[] }>(
          '/tasks/bulk',
          {
            taskIds: [parent.id, child.id],
            action: { type: 'move', ...destination },
          },
          200
        );
        expect(result.tasks.map((task) => task.id).sort()).toEqual([parent.id, child.id].sort());
      } else await api.post(`/tasks/${parent.id}/move`, destination);
      const [targetField] = await api.get<FieldResponse[]>(`/projects/${target.project.id}/fields`);
      const [targetTag] = await api.get<{ id: string }[]>(`/projects/${target.project.id}/tags`);
      for (const [taskId, value] of [
        [parent.id, '1.25'],
        [child.id, '2.5'],
      ]) {
        expect(await api.get(`/tasks/${taskId}`)).toMatchObject({
          ...destination,
          projectId: target.project.id,
          tagIds: [targetTag.id],
          values: { [targetField.id]: value },
        });
        expect(await api.get(`/tasks/${taskId}/activity`)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'moved',
              payload: {
                from: { id: source.list.id, name: source.list.name, projectId: source.project.id },
                to: { id: target.list.id, name: target.list.name, projectId: target.project.id },
                project: { from: source.project.id, to: target.project.id },
              },
            }),
          ])
        );
      }
      expect(await api.get(`/tasks/${child.id}`)).toMatchObject({
        parentId: parent.id,
        commentCount: 1,
      });
      expect((await query(source.list.id)).total).toBe(0);
    }
  );
  it.each(['single', 'bulk'])(
    'rejects a foreign status and rolls back metadata and activities (%s)',
    async (mode) => {
      const source = await workspace();
      const target = await workspace();
      await field(source.project.id, 'hours');
      const parent = await task(source.list.id);
      const child = await task(source.list.id, 'Child', { parentId: parent.id });
      const before = await api.get(`/tasks/${parent.id}/activity`);
      const destination = { listId: target.list.id, statusId: source.list.statuses[0].id };
      await api.error(
        'post',
        mode === 'bulk' ? '/tasks/bulk' : `/tasks/${parent.id}/move`,
        mode === 'bulk'
          ? { taskIds: [parent.id], action: { type: 'move', ...destination } }
          : destination,
        'STATUS_NOT_IN_LIST'
      );
      for (const id of [parent.id, child.id])
        expect(await api.get(`/tasks/${id}`)).toMatchObject({ listId: source.list.id });
      expect(await api.get(`/projects/${target.project.id}/fields`)).toEqual([]);
      expect(await api.get(`/tasks/${parent.id}/activity`)).toEqual(before);
    }
  );
  it('maps by exact name before category and falls back to first status when no category matches', async () => {
    const source = await workspace();
    const target = await list(source.project.id, 'Target');
    await api.patch(`/statuses/${target.statuses[1].id}`, { name: 'Other', category: 'active' });
    await api.patch(`/statuses/${target.statuses[0].id}`, { name: 'Done', category: 'active' });
    const completed = await task(source.list.id, 'Completed', {
      statusId: source.list.statuses[1].id,
    });
    await api.post(`/tasks/${completed.id}/move`, { listId: target.id });
    expect(await api.get(`/tasks/${completed.id}`)).toMatchObject({
      statusId: target.statuses[0].id,
      completedAt: null,
    });
    await api.patch(`/statuses/${target.statuses[0].id}`, { name: 'First' });
    const fallback = await task(source.list.id, 'Fallback', {
      statusId: source.list.statuses[1].id,
    });
    await api.post(`/tasks/${fallback.id}/move`, { listId: target.id });
    expect(await api.get(`/tasks/${fallback.id}`)).toMatchObject({
      statusId: target.statuses[0].id,
    });
  });
  it('moves a list with statuses, columns, saved filters and all tasks intact', async () => {
    const source = await workspace();
    const target = await workspace();
    const hours = await field(source.project.id, 'hours');
    const label = await tag(source.project.id, 'List tag');
    const parent = await task(source.list.id, 'Parent', {
      tagIds: [label.id],
      values: { [hours.id]: '3' },
    });
    const child = await task(source.list.id, 'Child', { parentId: parent.id });
    await api.patch(`/lists/${source.list.id}`, {
      viewConfig: {
        filters: {
          tagIds: [label.id],
          fieldFilters: [{ fieldId: hours.id, op: 'eq', value: '3' }],
        },
      },
    });
    const moved = await api.post<ListResponse>(`/lists/${source.list.id}/move`, {
      projectId: target.project.id,
    });
    const fields = await api.get<FieldResponse[]>(`/projects/${target.project.id}/fields`);
    const tags = await api.get<{ id: string }[]>(`/projects/${target.project.id}/tags`);
    expect(moved.projectId).toBe(target.project.id);
    expect(moved.statuses.map((s) => s.id)).toEqual(source.list.statuses.map((s) => s.id));
    expect(moved.columns.some((c) => c.fieldId === fields[0].id)).toBe(true);
    expect(moved.viewConfig.filters).toMatchObject({
      tagIds: [tags[0].id],
      fieldFilters: [{ fieldId: fields[0].id }],
    });
    expect(await api.get(`/tasks/${child.id}`)).toMatchObject({
      parentId: parent.id,
      listId: source.list.id,
      projectId: target.project.id,
    });
    expect(await api.get(`/tasks/${parent.id}/activity`)).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'moved' })])
    );
    expect(await api.get(`/projects/${source.project.id}/lists`)).toEqual([]);
  });
  it('rolls back the whole move and metadata copies when same-key field configurations conflict', async () => {
    const source = await workspace();
    const target = await workspace();
    await field(source.project.id, 'copied_first');
    await field(source.project.id, 'conflict', 'text');
    const conflict = await field(target.project.id, 'conflict', 'number');
    const parent = await task(source.list.id);
    await api.error(
      'post',
      `/tasks/${parent.id}/move`,
      { listId: target.list.id },
      'FIELD_CONFIG_INVALID',
      409
    );
    expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({ listId: source.list.id });
    expect(
      (await api.get<FieldResponse[]>(`/projects/${target.project.id}/fields`)).map((f) => f.id)
    ).toEqual([conflict.id]);
  });
  it.each(['single', 'bulk', 'list'])(
    'rejects a child assignee without destination access (%s)',
    async (mode) => {
      const source = await workspace();
      const target = await workspace();
      const user = await app
        .dataSource()
        .manager.save(User, { email: 'source-only@example.com', name: 'Source only' });
      await app
        .dataSource()
        .manager.insert(ProjectMember, { projectId: source.project.id, userId: user.id });
      const parent = await task(source.list.id, 'Parent');
      const child = await task(source.list.id, 'Assigned child', {
        parentId: parent.id,
        assigneeIds: [user.id],
      });
      const before = await api.get(`/tasks/${parent.id}/activity`);
      await api.error(
        'post',
        mode === 'bulk'
          ? '/tasks/bulk'
          : mode === 'list'
            ? `/lists/${source.list.id}/move`
            : `/tasks/${parent.id}/move`,
        mode === 'bulk'
          ? {
              taskIds: [parent.id],
              action: {
                type: 'move',
                listId: target.list.id,
                statusId: target.list.statuses[0].id,
              },
            }
          : mode === 'list'
            ? { projectId: target.project.id }
            : { listId: target.list.id },
        'ASSIGNEE_NOT_IN_PROJECT',
        409
      );
      expect(await api.get(`/tasks/${parent.id}/activity`)).toEqual(before);
      expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({
        projectId: source.project.id,
        listId: source.list.id,
      });
      expect(await api.get(`/tasks/${child.id}`)).toMatchObject({
        projectId: source.project.id,
        listId: source.list.id,
        assigneeIds: expect.arrayContaining([user.id]),
      });
    }
  );
  it.each(['single', 'bulk'])('requires membership in both projects (%s)', async (mode) => {
    const source = await workspace();
    const target = await workspace();
    const parent = await task(source.list.id);
    const user = await app
      .dataSource()
      .manager.save(User, { email: 'member@example.com', name: 'Member' });
    await app
      .dataSource()
      .manager.insert(ProjectMember, { projectId: source.project.id, userId: user.id });
    const actor = { userId: user.id, name: user.email, origin: ActivityOrigin.USER };
    await expect(
      actorContext.run(actor, () =>
        mode === 'bulk'
          ? app
              .application()
              .get(TaskService)
              .bulk(
                [parent.id],
                { type: 'move', listId: target.list.id, statusId: target.list.statuses[0].id },
                actor
              )
          : app.application().get(TaskService).move(parent.id, { listId: target.list.id }, actor)
      )
    ).rejects.toMatchObject({ errorCode: 'LIST_NOT_FOUND' });
    expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({ listId: source.list.id });
  });
});
