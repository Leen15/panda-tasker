import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseImportConfig } from '../../src/services/clickup/config.js';
import { subtaskParents } from '../../src/services/clickup/subtasks.js';
import { createReport } from '../../src/services/clickup/mapping.js';
import type { ClickupTask, ImportSnapshot } from '../../src/services/clickup/types.js';

async function fixture() {
  const data = JSON.parse(
    await readFile(new URL('../fixtures/clickup/subtasks.json', import.meta.url), 'utf8')
  ) as { tasks: ClickupTask[] };
  const config = parseImportConfig({
    workspaceId: '1',
    lists: [
      { sourceListId: '123', project: { key: 'p', name: 'P' }, list: { key: 'l', name: 'L' } },
    ],
  });
  const snapshot: ImportSnapshot = {
    hierarchy: { spaces: [], folders: [], lists: [] },
    lists: [
      {
        mapping: config.lists[0],
        source: { id: '123', name: 'L' },
        fields: [],
        view: null,
        tasks: data.tasks.map((task) => ({ task, comments: [] })),
      },
    ],
  };
  return { config, snapshot };
}
describe('ClickUp hierarchy planning', () => {
  it('defaults to nest and resolves parents regardless of source order', async () => {
    const { config, snapshot } = await fixture();
    expect(config.subtasks).toBe('nest');
    const warnings: string[] = [];
    const parents = subtaskParents(config, snapshot, (message) => warnings.push(message));
    expect(parents.get('nested-a')).toBe('nested-parent');
    expect(parents.get('nested-missing')).toBeNull();
    expect(warnings).toHaveLength(1);
    const report = createReport(config, snapshot, true);
    expect(report.subtasksByDestination).toEqual([{ target: 'p/l', nested: 2, fallbacks: 1 }]);
    expect(report.warnings.some((warning) => warning.includes('flattened subtask'))).toBe(false);
  });
  it.each(['flatten', 'exclude'] as const)('keeps explicit %s semantics', async (subtasks) => {
    const { config, snapshot } = await fixture();
    config.subtasks = subtasks;
    const report = createReport(config, snapshot, true);
    expect(report.lists[0].tasks).toBe(subtasks === 'exclude' ? 2 : 5);
    expect(report.subtasksByDestination[0]).toMatchObject({ nested: 0, fallbacks: 0 });
    expect(
      [...subtaskParents(config, snapshot, () => {}).values()].every((id) => id === null)
    ).toBe(true);
  });
  it('falls back for different destinations and deeper/malformed hierarchies', async () => {
    const { config, snapshot } = await fixture();
    const parent = snapshot.lists[0].tasks.find(({ task }) => task.id === 'nested-parent')!;
    snapshot.lists[0].tasks = snapshot.lists[0].tasks.filter((entry) => entry !== parent);
    const mapping = {
      ...config.lists[0],
      sourceListId: '124',
      list: { key: 'other', name: 'Other' },
    };
    config.lists.push(mapping);
    snapshot.lists.push({
      ...snapshot.lists[0],
      mapping,
      source: { id: '124', name: 'Other' },
      tasks: [parent],
    });
    let report = createReport(config, snapshot, true);
    expect(report.subtasksByDestination).toEqual([
      { target: 'p/l', nested: 0, fallbacks: 3 },
      { target: 'p/other', nested: 0, fallbacks: 0 },
    ]);
    snapshot.lists[1].mapping.list = config.lists[0].list;
    parent.task.parent = 'nested-a';
    report = createReport(config, snapshot, true);
    expect(report.subtasksByDestination[0].nested).toBe(0);
  });
});
