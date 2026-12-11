import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { GlobalTaskSearch1796939644461 } from '../../src/migrations/1796939644461-GlobalTaskSearch.js';
import type { TaskSearchPage } from '../../src/services/task-search.service.js';
import { useApp } from './helpers/app.js';

describe('Global task search', () => {
  const { api, workspace, project, list, task, dataSource, httpServer } = useApp();

  function search(query: string, offset = 0) {
    return api.get<TaskSearchPage>(
      `/tasks/search?${new URLSearchParams({ q: query, offset: String(offset) })}`
    );
  }

  it('finds one result per task across titles, descriptions and non-deleted comments', async () => {
    const first = await workspace();
    const second = await project('Other project');
    const other = await list(second.id, 'Other list');
    const title = await task(first.list.id, 'Rilascio giugno');
    const description = await task(other.id, 'Rivedere la guida', {
      description: `<p>${'Contesto '.repeat(40)}</p><p><strong>Ri</strong>lascio &amp; caffè</p>`,
    });
    const comment = await task(other.id, 'Verificare il calendario');
    const commentPath = `/tasks/${comment.id}/comments`;
    await api.post(commentPath, { body: '<p>Vecchio rilascio</p>' });
    const latest = await api.post<{ id: string }>(commentPath, {
      body: '<p>Nuovo <strong>rilascio</strong> dopo il collaudo</p>',
    });
    await api.post(`/tasks/${title.id}/comments`, { body: '<p>Rilascio duplicato</p>' });
    await api.post(`/projects/${second.id}/archive`);

    const page = await search('  RILASCIO ');
    expect(page.results.map((result) => [result.id, result.match.source])).toEqual([
      [title.id, 'title'],
      [description.id, 'description'],
      [comment.id, 'comment'],
    ]);
    expect(page.nextOffset).toBeNull();
    expect(page.results[1]).toMatchObject({
      projectName: 'Other project',
      listName: 'Other list',
      archived: true,
      match: {
        excerpt: { before: expect.stringMatching(/^…/), text: 'Rilascio', after: ' & caffè' },
      },
    });
    expect(page.results[2].match.excerpt.after).toContain('dopo il collaudo');
    expect((await search('& caffè')).results).toHaveLength(1);
    expect((await search('strong')).results).toEqual([]);
    expect((await search('%_')).results).toEqual([]);
    await api.patch(`/comments/${latest.id}`, { body: '<p>Novità dal collaudo</p>' });
    expect((await search('nuovo rilascio')).results).toEqual([]);
    expect((await search('novità')).results[0]?.id).toBe(comment.id);
    await api.delete(`/comments/${latest.id}`);
    expect((await search('novità')).results).toEqual([]);
  });

  it('validates queries and paginates without repeating tasks', async () => {
    const { list: parent } = await workspace();
    for (let index = 0; index < 31; index++) await task(parent.id, `Search pagination ${index}`);
    const first = await search('pagination');
    expect(first.results).toHaveLength(30);
    expect(first.nextOffset).toBe(30);
    const second = await search('pagination', first.nextOffset!);
    expect(second.results).toHaveLength(1);
    expect(second.nextOffset).toBeNull();
    expect(new Set([...first.results, ...second.results].map((result) => result.id)).size).toBe(31);
    const http = request(httpServer());
    await http.get('/api/tasks/search?q=%20a%20').expect(400);
    await http.get('/api/tasks/search?q=valid&offset=-1').expect(400);
    await http.get('/api/tasks/search?q=valid').expect('Cache-Control', 'private, no-store');
  });

  it('backfills text for tasks and comments created before the migration', async () => {
    const { list: parent } = await workspace();
    const existing = await task(parent.id, 'Legacy task', {
      description: '<p>Passo <strong>zero</strong></p>',
    });
    const comment = await api.post<{ id: string }>(`/tasks/${existing.id}/comments`, {
      body: '<p>Preparazione</p><p>già completata</p>',
    });
    const migration = new GlobalTaskSearch1796939644461();
    const runner = dataSource().createQueryRunner();
    await runner.startTransaction();
    try {
      await migration.down(runner);
      await migration.up(runner);
      expect(
        await runner.query('SELECT description_search_text AS text FROM tasks WHERE id = $1', [
          existing.id,
        ])
      ).toEqual([{ text: 'Passo zero' }]);
      expect(
        await runner.query('SELECT body_search_text AS text FROM task_comments WHERE id = $1', [
          comment.id,
        ])
      ).toEqual([{ text: 'Preparazione già completata' }]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
