import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../../src/services/task.service.js';
import type { TagResponse } from '../../src/services/tag.service.js';
import { useApp } from './helpers/app.js';

describe('Project tags', () => {
  const { api, workspace, project, tag, task, query } = useApp();

  it('deduplicates tag creation case-insensitively', async () => {
    const { project: p } = await workspace();
    const original = await tag(p.id, 'Urgent');
    expect((await tag(p.id, 'URGENT')).id).toBe(original.id);
    expect(await api.get<TagResponse[]>(`/projects/${p.id}/tags`)).toHaveLength(1);
  });

  it('rejects tags of another project on task creation and attachment', async () => {
    const { project: p, list: l } = await workspace();
    const other = await project('Other');
    const foreign = await tag(other.id, 'Foreign');
    await api.error(
      'post',
      '/tasks',
      { listId: l.id, title: 'Invalid', tagIds: [foreign.id] },
      'TAG_NOT_IN_PROJECT'
    );
    expect((await query(l.id)).total).toBe(0);
    const t = await task(l.id);
    await api.error('post', `/tasks/${t.id}/tags`, { add: [foreign.id] }, 'TAG_NOT_IN_PROJECT');
    expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).tagIds).toEqual([]);
    expect(await api.get(`/projects/${p.id}/tags`)).toEqual([]);
  });

  it('rejects rename conflicts without changing the tag', async () => {
    const { project: p } = await workspace();
    const a = await tag(p.id, 'A');
    const b = await tag(p.id, 'B');
    await api.error('patch', `/tags/${b.id}`, { name: 'a' }, 'TAG_NAME_TAKEN', 409);
    expect(await api.get(`/projects/${p.id}/tags`)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: a.id, name: 'A' }),
        expect.objectContaining({ id: b.id, name: 'B' }),
      ])
    );
  });

  it('merges links without duplicates and deletes tag links', async () => {
    const { project: p, list: l } = await workspace();
    const a = await tag(p.id, 'A');
    const b = await tag(p.id, 'B');
    const keep = await tag(p.id, 'Keep');
    const x = await task(l.id, 'Both', { tagIds: [a.id, b.id, keep.id] });
    const y = await task(l.id, 'Source only', { tagIds: [a.id] });
    await api.post(`/tags/${a.id}/merge`, { targetTagId: b.id });
    expect((await api.get<TaskDetail>(`/tasks/${x.id}`)).tagIds).toEqual([b.id, keep.id]);
    expect((await api.get<TaskDetail>(`/tasks/${y.id}`)).tagIds).toEqual([b.id]);
    expect((await api.get<TagResponse[]>(`/projects/${p.id}/tags`)).map((t) => t.id)).not.toContain(
      a.id
    );
    await api.delete(`/tags/${b.id}`);
    expect((await api.get<TaskDetail>(`/tasks/${x.id}`)).tagIds).toEqual([keep.id]);
    expect((await api.get<TaskDetail>(`/tasks/${y.id}`)).tagIds).toEqual([]);
  });
});
