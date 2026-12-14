import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { User } from '../../src/models/user.entity.js';
import { ActivityOrigin } from '../../src/models/task-activity.entity.js';
import type { ProjectResponse } from '../../src/services/project.service.js';
import type { TaskSearchPage } from '../../src/services/task-search.service.js';
import { TaskSearchService } from '../../src/services/task-search.service.js';
import { TaskService, type TaskDetail } from '../../src/services/task.service.js';
import { actorContext } from '../../src/utils/actor.js';
import { useApp } from './helpers/app.js';

describe('Project and task codes', () => {
  const { api, application, dataSource, httpServer, list, project, query, task } = useApp();

  it('generates six-character codes, handles collisions and reserves historical codes', async () => {
    const source = await project('Púntas.ai');
    const other = await project('Puntas app');
    expect(source.code).toBe('PUNTAS');
    expect(other.code).toBe('PUNTA2');
    expect(await api.patch(`/projects/${source.id}`, { code: 'pts' })).toMatchObject({
      code: 'PTS',
    });
    expect(await api.get(`/projects/puntas`)).toMatchObject({ id: source.id, code: 'PTS' });
    await api.error(
      'patch',
      `/projects/${other.id}`,
      { code: 'PUNTAS' },
      'PROJECT_CODE_TAKEN',
      409
    );
    await api.error(
      'post',
      '/projects',
      { name: 'Another project', code: 'pts' },
      'PROJECT_CODE_TAKEN',
      409
    );
    await api.error('patch', `/projects/${source.id}`, { code: 'TOOLONG' }, 'VALIDATION_FAILED');
    expect(await api.patch(`/projects/${source.id}`, { code: 'PUNTAS' })).toMatchObject({
      code: 'PUNTAS',
    });
    const code = await api.post<ProjectResponse>('/projects', { name: 'Custom', code: 'Ops123' });
    expect(code.code).toBe('OPS123');
  });

  it('allocates across lists and duplicates without reusing deleted numbers', async () => {
    const p = await project('Alpha');
    const first = await list(p.id);
    const second = await list(p.id, 'Second');
    const tasks = await Promise.all(
      Array.from({ length: 8 }, (_, index) => task(index % 2 ? first.id : second.id))
    );
    expect(tasks.map(({ code }) => code).sort()).toEqual(
      Array.from({ length: 8 }, (_, index) => `ALPHA-${index + 1}`)
    );
    const [original] = tasks;
    const copy = await api.post<TaskDetail>(`/tasks/${original.id}/duplicate`);
    expect(copy.code).toBe('ALPHA-9');
    await api.delete(`/tasks/${copy.id}`);
    expect((await task(first.id)).code).toBe('ALPHA-10');
    await request(httpServer()).get('/api/tasks/alpha-9').expect(404);
  });

  it.each(['single', 'bulk', 'list'])('keeps task aliases when moving by %s', async (mode) => {
    const source = await project('Puntas.ai');
    const target = await project('Ops');
    const from = await list(source.id);
    const to = await list(target.id);
    const otherList = await list(source.id, 'Other list');
    const parent = await task(from.id, 'Move me');
    const child = await task(from.id, 'Subtask', { parentId: parent.id });
    await task(to.id, 'Mentions PTS-1');
    await api.patch(`/projects/${source.id}`, { code: 'PTS' });

    if (mode === 'list') await api.post(`/lists/${from.id}/move`, { projectId: target.id });
    else if (mode === 'bulk')
      await api.post(
        '/tasks/bulk',
        {
          taskIds: [parent.id, child.id],
          action: { type: 'move', listId: to.id, statusId: to.statuses[0].id },
        },
        200
      );
    else await api.post(`/tasks/${parent.id}/move`, { listId: to.id });

    const currentList = mode === 'list' ? from : to;
    expect(await api.get(`/tasks/${parent.code.toLowerCase()}`)).toMatchObject({
      id: parent.id,
      code: 'OPS-2',
    });
    expect(await api.get('/tasks/pts-2')).toMatchObject({ id: child.id, code: 'OPS-3' });
    expect((await api.get<TaskSearchPage>('/tasks/search?q=pts-1')).results[0]).toMatchObject({
      id: parent.id,
      code: 'OPS-2',
      match: { source: 'code' },
    });
    expect(await query(currentList.id, { search: parent.code.toLowerCase() })).toMatchObject({
      tasks: [{ id: parent.id, code: 'OPS-2' }],
      total: 1,
    });
    expect(await query(currentList.id, { search: parent.code, archived: 'only' })).toMatchObject({
      tasks: [],
      total: 0,
    });
    expect(await query(otherList.id, { search: 'PTS-1' })).toMatchObject({ tasks: [], total: 0 });

    const user = await dataSource().manager.save(User, {
      name: 'Source member',
      email: 'member@example.com',
    });
    await dataSource().manager.insert(ProjectMember, { projectId: source.id, userId: user.id });
    await actorContext.run(
      { userId: user.id, name: user.name, origin: ActivityOrigin.USER },
      async () => {
        await expect(application().get(TaskService).get('PTS-1')).rejects.toMatchObject({
          errorCode: 'TASK_NOT_FOUND',
        });
        expect((await application().get(TaskSearchService).search('PTS-1')).results).toEqual([]);
      }
    );

    await api.post(`/tasks/${parent.id}/move`, { listId: otherList.id });
    expect(await api.get('/tasks/ops-2')).toMatchObject({ id: parent.id, code: 'PTS-3' });
    expect(await api.get(`/tasks/${parent.id}`)).toMatchObject({ code: 'PTS-3' });
  });
});
