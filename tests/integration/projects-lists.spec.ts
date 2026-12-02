import { describe, expect, it } from 'vitest';
import type { ListResponse } from '../../src/services/list.service.js';
import type { ProjectResponse } from '../../src/services/project.service.js';
import { useApp } from './helpers/app.js';

describe('Projects and lists', () => {
  const { api, project, list } = useApp();

  it('creates projects and lists in insertion order with independent default configuration', async () => {
    const p = await project('First');
    const second = await project('Second');
    expect((await api.get<ProjectResponse[]>('/projects')).map((row) => row.id)).toEqual([
      p.id,
      second.id,
    ]);
    const a = await list(p.id, 'A');
    const b = await list(p.id, 'B');
    expect((await api.get<ListResponse[]>(`/projects/${p.id}/lists`)).map((row) => row.id)).toEqual(
      [a.id, b.id]
    );
    expect(a.statuses.map((s) => [s.name, s.category])).toEqual([
      ['To do', 'active'],
      ['Done', 'completed'],
    ]);
    expect(a.columns.map((c) => c.builtin)).toEqual([
      'title',
      'status',
      'tags',
      'due_date',
      'start_date',
      'created_at',
      'updated_at',
    ]);
    expect(a.columns.filter((c) => c.isVisible)).toHaveLength(4);
  });

  it('persists project/list renames and sanitizes list description on create and update', async () => {
    const p = await project();
    const html =
      '<p>Keep <strong>formatting</strong><script>alert(1)</script><a href="javascript:alert(1)">link</a></p>';
    const l = await api.post<ListResponse>('/lists', {
      projectId: p.id,
      name: 'Original',
      description: html,
    });
    expect(l.description).toContain('<strong>formatting</strong>');
    expect(l.description).not.toMatch(/script|javascript:|alert\(/i);
    await api.patch(`/projects/${p.id}`, { name: 'Renamed project' });
    await api.patch(`/lists/${l.id}`, { name: 'Renamed list', description: html });
    expect(await api.get(`/projects/${p.id}`)).toMatchObject({ name: 'Renamed project' });
    const saved = await api.get<ListResponse>(`/lists/${l.id}`);
    expect(saved.name).toBe('Renamed list');
    expect(saved.description).toBe(l.description);
  });

  it('hides archived projects/lists by default and restores them', async () => {
    const p = await project();
    const l = await list(p.id);
    await api.post(`/lists/${l.id}/archive`);
    expect(await api.get(`/projects/${p.id}/lists`)).toEqual([]);
    expect(
      await api.get<ListResponse[]>(`/projects/${p.id}/lists?includeArchived=true`)
    ).toHaveLength(1);
    await api.post(`/lists/${l.id}/unarchive`);
    expect(await api.get<ListResponse[]>(`/projects/${p.id}/lists`)).toHaveLength(1);
    await api.post(`/projects/${p.id}/archive`);
    expect(await api.get('/projects')).toEqual([]);
    expect(await api.get<ProjectResponse[]>('/projects?includeArchived=true')).toHaveLength(1);
    await api.post(`/projects/${p.id}/unarchive`);
    expect(await api.get<ProjectResponse[]>('/projects')).toHaveLength(1);
  });

  it('persists project and list moves between previous/next anchors', async () => {
    const a = await project('A');
    const b = await project('B');
    const c = await project('C');
    await api.post(`/projects/${c.id}/move`, { anchor: { previousId: a.id, nextId: b.id } });
    expect((await api.get<ProjectResponse[]>('/projects')).map((p) => p.id)).toEqual([
      a.id,
      c.id,
      b.id,
    ]);
    const x = await list(a.id, 'X');
    const y = await list(a.id, 'Y');
    const z = await list(a.id, 'Z');
    await api.post(`/lists/${z.id}/move`, { anchor: { previousId: x.id, nextId: y.id } });
    expect((await api.get<ListResponse[]>(`/projects/${a.id}/lists`)).map((l) => l.id)).toEqual([
      x.id,
      z.id,
      y.id,
    ]);
  });
});
