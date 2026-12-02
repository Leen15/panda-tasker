import { afterEach, describe, expect, it, vi } from 'vitest';
import { useApp } from './helpers/app.js';
import { TaskQueryService } from '../../src/services/task-query.service.js';

describe('task list preview metadata', () => {
  const app = useApp();
  afterEach(() => vi.restoreAllMocks());
  it('returns bounded previews and keeps the query count constant as rows increase', async () => {
    const { list } = await app.workspace();
    const empty = await app.task(list.id, 'Empty', { description: '<p>&nbsp;<br></p>' });
    const service = app.application().get(TaskQueryService);
    const log = vi.spyOn(app.dataSource().logger, 'logQuery');
    const first = await service.query(list.id, {});
    const queryCount = log.mock.calls.length;
    expect(first.tasks[0]).toMatchObject({
      id: empty.id,
      hasDescription: false,
      descriptionPreview: '',
    });
    for (let i = 0; i < 12; i++)
      await app.task(list.id, `Preview ${i}`, {
        description: `<p>Preview &amp; details ${'x'.repeat(300)}</p>`,
      });
    log.mockClear();
    const many = await service.query(list.id, {});
    expect(log.mock.calls).toHaveLength(queryCount);
    for (const row of many.tasks.filter((row) => row.id !== empty.id)) {
      expect(row.hasDescription).toBe(true);
      expect(row.descriptionPreview).toHaveLength(240);
      expect(row.descriptionPreview).toMatch(/^Preview & details/);
      expect(row).not.toHaveProperty('description');
    }
  });
});
