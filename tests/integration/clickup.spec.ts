import { CustomFieldDefinition } from '../../src/models/custom-field-definition.entity.js';
import { CustomFieldValue } from '../../src/models/custom-field-value.entity.js';
import type { ClickupField } from '../../src/services/clickup/types.js';
import type { FieldResponse } from '../../src/services/custom-field.service.js';
import type { TaskDetail } from '../../src/services/task.service.js';
import { ListService, type ListResponse } from '../../src/services/list.service.js';
import { NotificationDelivery } from '../../src/models/notification-delivery.entity.js';
import { NotificationService } from '../../src/services/notifications/notification.service.js';
import { MailService } from '../../src/services/notifications/mail.service.js';
import { User } from '../../src/models/user.entity.js';
import { TaskAssignee } from '../../src/models/task-assignee.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { TaskService } from '../../src/services/task.service.js';
import { actorContext } from '../../src/utils/actor.js';
import { ActivityOrigin } from '../../src/models/task-activity.entity.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ClickupClient } from '../../src/services/clickup/client.js';
import { parseImportConfig } from '../../src/services/clickup/config.js';
import { fixtureFetch } from '../../src/services/clickup/fixtures.js';
import { ClickupImportService } from '../../src/services/clickup/import.service.js';
import { sourceUuid } from '../../src/services/clickup/mapping.js';
import { Task } from '../../src/models/task.entity.js';
import { TaskComment } from '../../src/models/task-comment.entity.js';
import { TaskAttachment } from '../../src/models/task-attachment.entity.js';
import { ImportReference } from '../../src/models/import-reference.entity.js';
import { TaskActivity } from '../../src/models/task-activity.entity.js';
import { useApp } from './helpers/app.js';

const load = async (name: string) =>
  JSON.parse(await readFile(new URL(`../fixtures/clickup/${name}.json`, import.meta.url), 'utf8'));
describe('resumable ClickUp import', () => {
  let storageDirectory: string;
  beforeAll(async () => {
    storageDirectory = await mkdtemp(join(tmpdir(), 'panda-clickup-test-'));
    vi.stubEnv('ATTACHMENT_STORAGE', 'local');
    vi.stubEnv('ATTACHMENT_LOCAL_DIR', storageDirectory);
  });
  const app = useApp();
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(storageDirectory, { recursive: true, force: true });
  });
  async function fixture() {
    const config = parseImportConfig(await load('config'));
    const client = new ClickupClient('test', fixtureFetch(await load('responses')));
    const download = vi.spyOn(client, 'download').mockImplementation(async () =>
      (async function* () {
        yield Buffer.from('fixture bytes');
      })()
    );
    const snapshot = await client.snapshot(config);
    return {
      config,
      client,
      download,
      snapshot,
      importer: app.application().get(ClickupImportService),
    };
  }
  async function formulaFixture() {
    const fixtureData = await fixture();
    const { fields }: { fields: ClickupField[] } = await load('improvements');
    const selected = fixtureData.snapshot.lists[0];
    selected.fields = fields;
    selected.mapping.fieldMapping = { [fields[0].id]: { name: 'Hours Cost', type: 'currency' } };
    for (const { task } of selected.tasks)
      task.custom_fields =
        task.id === 't3'
          ? []
          : fields.map((field, index) => ({
              ...field,
              value: task.id === 't2' && index === 2 ? '2' : field.value,
            }));
    selected.view = {
      columns: {
        fields: [
          { field: `cf_${fields[0].id}`, calculation: { func: 'sum' } },
          { field: `cf_${fields[1].id}`, calculation: { func: 'sum' } },
        ],
      },
    };
    const projectId = sourceUuid('project', '1:fixture-project');
    return {
      ...fixtureData,
      sourceFields: fields,
      projectId,
      listId: sourceUuid('list', '1:fixture-project:activities'),
      fieldId: (sourceId: string) => sourceUuid('field', `${projectId}:${sourceId}`),
    };
  }
  async function subtaskFixture() {
    const f = await fixture();
    f.snapshot.lists[0].tasks = (await load('subtasks')).tasks.map(
      (task: import('../../src/services/clickup/types.js').ClickupTask) => ({ task, comments: [] })
    );
    f.snapshot.lists[0].fields = [];
    return f;
  }
  it.each(['nest', 'flatten', 'exclude'] as const)(
    'imports hierarchy with %s mode and a missing-parent fallback',
    async (subtasks) => {
      const { config, snapshot, importer, client } = await subtaskFixture();
      config.subtasks = subtasks;
      const report = await importer.apply(config, snapshot, client);
      const parent = await app
        .dataSource()
        .manager.findOneByOrFail(Task, { sourceId: 'nested-parent' });
      const child = await app.dataSource().manager.findOneBy(Task, { sourceId: 'nested-a' });
      expect(child?.parentTaskId ?? null).toBe(subtasks === 'nest' ? parent.id : null);
      expect(await app.dataSource().manager.count(Task)).toBe(subtasks === 'exclude' ? 2 : 5);
      expect(report.subtasksByDestination[0]).toMatchObject({
        nested: subtasks === 'nest' ? 2 : 0,
        fallbacks: subtasks === 'nest' ? 1 : 0,
      });
      if (subtasks === 'nest') {
        expect((await app.query(parent.listId)).tasks.map((row) => row.title)).toEqual([
          'First root',
          'Parent',
          'First child',
          'Second child',
          'Missing parent',
        ]);
        expect(report.warnings.some((warning) => warning.includes('flattened subtask'))).toBe(
          false
        );
        const rerun = await importer.apply(config, snapshot, client);
        expect(rerun.skipped).toBe(5);
      }
    }
  );
  it('nests previously flattened tasks, fixes sibling order and preserves idempotence', async () => {
    const { config, snapshot, importer, client } = await subtaskFixture();
    await importer.apply(config, snapshot, client);
    const ids = (await app.dataSource().manager.find(Task)).map((task) => task.id).sort();
    delete config.subtasks;
    const nested = await importer.apply(config, snapshot, client);
    expect(nested.imported).toBe(5);
    const parent = await app
      .dataSource()
      .manager.findOneByOrFail(Task, { sourceId: 'nested-parent' });
    expect((await app.query(parent.listId)).tasks.map((row) => row.title)).toEqual([
      'First root',
      'Parent',
      'First child',
      'Second child',
      'Missing parent',
    ]);
    const rows = await app.dataSource().manager.find(Task);
    expect(rows.map((task) => task.id).sort()).toEqual(ids);
    expect(rows.filter((task) => task.parentTaskId === parent.id)).toHaveLength(2);
    const activityCount = await app.dataSource().manager.count(TaskActivity);
    expect((await importer.apply(config, snapshot, client)).skipped).toBe(5);
    expect(await app.dataSource().manager.count(TaskActivity)).toBe(activityCount);
    config.subtasks = 'flatten';
    await importer.apply(config, snapshot, client);
    expect(
      (await app.dataSource().manager.find(Task)).every((task) => task.parentTaskId === null)
    ).toBe(true);
  });
  it('flattens a child whose parent maps to another destination list', async () => {
    const { config, snapshot, importer, client } = await subtaskFixture();
    config.subtasks = 'nest';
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
    const report = await importer.apply(config, snapshot, client);
    expect(report.subtasksByDestination[0]).toMatchObject({ nested: 0, fallbacks: 3 });
    expect(
      (await app.dataSource().manager.findOneByOrFail(Task, { sourceId: 'nested-a' })).parentTaskId
    ).toBeNull();
  });
  it.each([false, true])(
    'groups consolidated statuses, removes only empty completed defaults and preserves rerun edits (Done used: %s)',
    async (hasDoneTasks) => {
      const { config, client, snapshot, importer } = await fixture();
      const statuses = (await load('improvements')).statuses;
      snapshot.lists[0].source.statuses = statuses;
      for (const { task } of snapshot.lists[0].tasks)
        task.status = task.id === 't3' && hasDoneTasks ? statuses[1] : statuses[3];
      const second = {
        ...config.lists[0],
        sourceListId: '124',
        statusMapping: {
          open: { name: 'Da pagare' },
          closed: { name: 'Pagato', category: 'completed' as const },
        },
      };
      config.lists.push(second);
      snapshot.lists.unshift({
        ...snapshot.lists[0],
        mapping: second,
        source: {
          id: '124',
          name: 'Second',
          statuses: [
            { status: 'closed', type: 'closed', orderindex: 1 },
            { status: 'open', type: 'open', orderindex: 0 },
          ],
        },
        tasks: [],
        fields: [],
      });
      const report = await importer.apply(config, snapshot, client);
      const listId = sourceUuid('list', '1:fixture-project:activities');
      const lists = app.application().get(ListService);
      let list = await lists.get(listId);
      expect(list.statuses.map((status) => status.name)).toEqual([
        'To do',
        'Doing',
        'Testing',
        'Da pagare',
        ...(hasDoneTasks ? ['Done'] : []),
        'Paid',
        'Pagato',
      ]);
      expect(
        report.warnings.some((warning) =>
          warning.includes('removed empty default completed status "Done"')
        )
      ).toBe(!hasDoneTasks);
      expect(report.statuses[0].order).toEqual(
        list.statuses.map(({ name, category }) => ({ name, category }))
      );
      expect(
        await app.dataSource().manager.countBy(ImportReference, { kind: 'list_statuses' })
      ).toBe(1);
      const paid = list.statuses.find((status) => status.name === 'Paid')!;
      await lists.updateStatus(paid.id, {
        name: 'Locally paid',
        color: 'pink',
        anchor: { nextId: list.statuses[0].id },
      });
      if (hasDoneTasks) {
        const done = list.statuses.find((status) => status.name === 'Done')!;
        const task = await app.dataSource().manager.findOneByOrFail(Task, { sourceId: 't3' });
        await app
          .application()
          .get(TaskService)
          .update(task.id, { statusId: paid.id }, { name: 'Test', origin: ActivityOrigin.USER });
        expect(await app.dataSource().manager.countBy(Task, { statusId: done.id })).toBe(0);
      }
      list = await lists.get(listId);
      await importer.apply(config, snapshot, client);
      expect((await lists.get(listId)).statuses).toEqual(list.statuses);
    }
  );
  it('retains the sole completed default and never removes active defaults', async () => {
    const { config, client, snapshot, importer } = await fixture();
    config.lists[0].statusMapping = { '*': { name: 'Doing', category: 'active' } };
    await importer.apply(config, snapshot, client);
    const list = await app
      .application()
      .get(ListService)
      .get(sourceUuid('list', '1:fixture-project:activities'));
    expect(list.statuses.map((status) => status.name)).toEqual(['To do', 'Doing', 'Done']);
  });
  it('rolls back default deletion and status order together with the once-only marker on failure', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const original = ListService.prototype.updateStatus;
    let calls = 0;
    const update = vi.spyOn(ListService.prototype, 'updateStatus').mockImplementation(function (
      this: ListService,
      ...args
    ) {
      if (args[1].anchor && ++calls === 2) throw new Error('Status order write failed');
      return original.apply(this, args);
    });
    try {
      await expect(importer.apply(config, snapshot, client)).rejects.toThrow(
        'Status order write failed'
      );
    } finally {
      update.mockRestore();
    }
    const listId = sourceUuid('list', '1:fixture-project:activities');
    const lists = app.application().get(ListService);
    expect((await lists.get(listId)).statuses.map((status) => status.name)).toEqual([
      'To do',
      'Done',
      'Da fare',
      'closed',
    ]);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_statuses' })).toBe(
      0
    );
    await importer.apply(config, snapshot, client);
    expect((await lists.get(listId)).statuses.map((status) => status.name)).toEqual([
      'To do',
      'Da fare',
      'closed',
    ]);
  });
  it('translates and computes formulas using destination keys, currency format and exact filtered totals without storing values', async () => {
    const {
      config,
      client,
      snapshot,
      importer,
      sourceFields: sources,
      projectId,
      listId,
      fieldId,
    } = await formulaFixture();
    const report = await importer.apply(config, snapshot, client);
    const fields = await app.api.get<FieldResponse[]>(`/projects/${projectId}/fields`);
    const cost = fields.find((field) => field.id === fieldId(sources[0].id))!;
    const total = fields.find((field) => field.id === fieldId(sources[1].id))!;
    expect(cost).toMatchObject({
      name: 'Hours Cost',
      type: 'formula',
      formula: '{executed_hours}*{hourly_rate}',
      config: { currency: 'USD', precision: 3 },
    });
    expect(total.formula).toBe('{hours_cost} + 10');
    expect(fields.findIndex((field) => field.id === fieldId(sources[2].id))).toBeLessThan(
      fields.findIndex((field) => field.id === cost.id)
    );
    expect(
      (await app.api.get<TaskDetail>(`/tasks/${sourceUuid('task', 't1')}`)).values
    ).toMatchObject({ [cost.id]: '286.173', [total.id]: '296.173' });
    const list = await app.api.get<ListResponse>(`/lists/${listId}`);
    const costColumn = list.columns.find((column) => column.fieldId === cost.id)!;
    const totalColumn = list.columns.find((column) => column.fieldId === total.id)!;
    let query = await app.query(listId, { limit: 1 });
    expect(query.aggregates.total).toMatchObject({
      [costColumn.id]: '356.833',
      [totalColumn.id]: '376.833',
    });
    query = await app.query(listId, { search: 'Precision' });
    expect(query.aggregates.total).toMatchObject({ [costColumn.id]: '286.173' });
    expect(await app.dataSource().manager.countBy(CustomFieldValue, { fieldId: cost.id })).toBe(0);
    expect(await app.dataSource().manager.countBy(CustomFieldValue, { fieldId: total.id })).toBe(0);
    expect(report.lists[0].numericTotals[sources[0].id]).toBe('356.833');
    expect(report.warnings.join()).not.toContain('formula imported as its current value');
    await app.api.patch(`/tasks/${sourceUuid('task', 't1')}`, {
      values: { [fieldId(sources[2].id)]: '1' },
    });
    expect((await app.query(listId)).aggregates.total[costColumn.id]).toBe('105.99');
    await app.api.patch(`/fields/${cost.id}`, {
      formula: '{executed_hours} + 7',
      name: 'Local formula',
      config: { precision: 1 },
    });
    const customized = await app
      .dataSource()
      .manager.findOneByOrFail(CustomFieldDefinition, { id: cost.id });
    sources[0].type_config!.formula = 'UNSUPPORTED()';
    const rerun = await importer.apply(config, snapshot, client);
    expect(rerun.formulas.find((field) => field.sourceId === sources[0].id)).toMatchObject({
      expression: '{executed_hours} + 7',
      fallbackReason: null,
    });
    expect(
      await app.dataSource().manager.findOneByOrFail(CustomFieldDefinition, { id: cost.id })
    ).toEqual(customized);
    expect(await app.dataSource().manager.countBy(CustomFieldValue, { fieldId: cost.id })).toBe(0);
  });
  it.each(['function', 'unmapped', 'skip', 'text', 'cycle'] as const)(
    'imports static formula values with explicit %s fallback reasons',
    async (kind) => {
      const {
        config,
        client,
        snapshot,
        importer,
        sourceFields: sources,
        fieldId,
      } = await formulaFixture();
      const mapping = config.lists[0];
      let reason: string;
      if (kind === 'function') {
        sources[0].type_config!.formula = 'ROUND(1)';
        reason = 'unsupported function';
      } else if (kind === 'unmapped') {
        sources[0].type_config!.formula = 'CUSTOM_FIELD_11111111_1111_1111_1111_111111111111';
        reason = 'unmapped or skipped';
      } else if (kind === 'cycle') {
        sources[0].type_config!.formula = 'CUSTOM_FIELD_bbbbbbbb_1111_2222_3333_444444444444';
        reason = 'cyclic formula dependency';
      } else {
        mapping.fieldMapping![sources[2].id] = kind === 'skip' ? { skip: true } : { type: 'text' };
        reason = kind === 'skip' ? 'unmapped or skipped' : 'non-numeric';
      }
      const report = await importer.apply(config, snapshot, client);
      const field = await app
        .dataSource()
        .manager.findOneByOrFail(CustomFieldDefinition, { id: fieldId(sources[0].id) });
      expect(field.type).toBe('currency');
      expect(field.formula).toBeNull();
      expect(
        (await app.api.get<TaskDetail>(`/tasks/${sourceUuid('task', 't1')}`)).values[field.id]
      ).toBe('999');
      expect(
        report.formulas.find((field) => field.sourceId === sources[0].id)?.fallbackReason
      ).toContain(reason);
      expect(
        report.warnings.some(
          (warning) =>
            warning.includes('formula imported as its current value') && warning.includes(reason)
        )
      ).toBe(true);
      await importer.apply(config, snapshot, client);
      expect(await app.dataSource().manager.countBy(CustomFieldValue, { fieldId: field.id })).toBe(
        2
      );
    }
  );
  it('keeps a previously imported static formula static after the expression becomes translatable', async () => {
    const {
      config,
      client,
      snapshot,
      importer,
      sourceFields: sources,
      fieldId,
    } = await formulaFixture();
    const expression = sources[0].type_config!.formula;
    delete sources[0].type_config!.formula;
    await importer.apply(config, snapshot, client);
    sources[0].type_config!.formula = expression;
    const report = await importer.apply(config, snapshot, client);
    const field = await app
      .dataSource()
      .manager.findOneByOrFail(CustomFieldDefinition, { id: fieldId(sources[0].id) });
    expect(field).toMatchObject({ type: 'currency', formula: null });
    expect(
      report.formulas.find((field) => field.sourceId === sources[0].id)?.fallbackReason
    ).toContain('previous import created a static field');
    expect(
      (await app.api.get<TaskDetail>(`/tasks/${sourceUuid('task', 't1')}`)).values[field.id]
    ).toBe('999');
  });
  it.each(['number', 'formula'])(
    'honours an explicit existing %s destination for a ClickUp formula',
    async (type) => {
      const { config, client, snapshot, importer, sourceFields: sources } = await formulaFixture();
      const project = await app.project();
      config.lists[0].project.id = project.id;
      const existing = await app.field(
        project.id,
        'existing_cost',
        type,
        type === 'formula' ? { formula: '42' } : {}
      );
      config.lists[0].fieldMapping = { [sources[0].id]: { id: existing.id } };
      await importer.apply(config, snapshot, client);
      expect(
        (await app.api.get<TaskDetail>(`/tasks/${sourceUuid('task', 't1')}`)).values[existing.id]
      ).toBe(type === 'formula' ? '42' : '999');
      expect(
        await app.dataSource().manager.countBy(CustomFieldValue, { fieldId: existing.id })
      ).toBe(type === 'formula' ? 0 : 2);
    }
  );
  it('creates referenced fields from later source lists before formulas and uses existing destination keys', async () => {
    const {
      config,
      client,
      snapshot,
      importer,
      sourceFields: sources,
      fieldId,
    } = await formulaFixture();
    const project = await app.project();
    config.lists[0].project.id = project.id;
    const hours = await app.field(project.id, 'custom_hours', 'number', {
      name: 'Different local name',
    });
    config.lists[0].fieldMapping![sources[2].id] = { id: hours.id };
    const second = { ...config.lists[0], sourceListId: '124' };
    config.lists.push(second);
    snapshot.lists.push({
      ...snapshot.lists[0],
      mapping: second,
      source: { id: '124', name: 'Second' },
      fields: [sources[3]],
      tasks: [],
    });
    snapshot.lists[0].fields = sources.slice(0, 3);
    for (const { task } of snapshot.lists[0].tasks) task.custom_fields = [];
    await importer.apply(config, snapshot, client);
    const costId = sourceUuid('field', `${project.id}:${sources[0].id}`);
    expect(
      (await app.dataSource().manager.findOneByOrFail(CustomFieldDefinition, { id: costId }))
        .formula
    ).toBe('{custom_hours}*{hourly_rate}');
    expect(
      await app.dataSource().manager.existsBy(CustomFieldDefinition, { id: fieldId(sources[3].id) })
    ).toBe(false);
  });
  it('honours formula skips without creating destination fields or storing task values', async () => {
    const {
      config,
      client,
      snapshot,
      importer,
      sourceFields: sources,
      fieldId,
    } = await formulaFixture();
    config.lists[0].fieldMapping![sources[0].id] = { skip: true };
    const report = await importer.apply(config, snapshot, client);
    expect(
      await app.dataSource().manager.existsBy(CustomFieldDefinition, { id: fieldId(sources[0].id) })
    ).toBe(false);
    expect(report.formulas.find((field) => field.sourceId === sources[0].id)?.fallbackReason).toBe(
      'explicitly skipped'
    );
    expect(
      report.warnings.some((warning) =>
        warning.includes(`field ${sources[0].id}: formula imported as its current value`)
      )
    ).toBe(false);
  });
  it('persists structure, source IDs, decimals, dates, descriptions, assignees, comments, attachments and manual order', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const report = await importer.apply(config, snapshot, client);
    expect(report.imported).toBe(3);
    const db = app.dataSource();
    const tasks = await db.manager.find(Task, { order: { position: 'ASC' } });
    expect(tasks.map((task) => task.sourceId)).toEqual(['t3', 't1', 't2']);
    expect(tasks[0].archivedAt).not.toBeNull();
    expect(tasks[0].completedAt?.toISOString()).toBe('2024-01-02T00:00:00.000Z');
    const task = await app.api.get<{
      description: string;
      values: Record<string, unknown>;
      dueDate: string;
    }>(`/tasks/${sourceUuid('task', 't1')}`);
    expect(task.description).toContain('<strong>Rich</strong>');
    expect(task.description).not.toContain('<script>');
    const fields = await app.api.get<{ id: string; name: string; type: string }[]>(
      `/projects/${sourceUuid('project', '1:fixture-project')}/fields`
    );
    const value = (name: string) => task.values[fields.find((field) => field.name === name)!.id];
    expect(value('Amount')).toBe('0.1');
    expect(value('Hours')).toBe('2.000001');
    expect(value('Labels')).toBe('A, B');
    expect(value('Priority')).toBe('opt-a');
    expect(value('ClickUp assignees')).toBe('other@example.com');
    expect(value('Cost snapshot')).toBe('0.3');
    expect(value('Approved')).toBe(true);
    const comment = await db.manager.findOneByOrFail(TaskComment, { sourceId: 'c1' });
    expect(comment.author).toBe('author@example.com');
    expect(comment.createdAt.toISOString()).toBe('2024-01-02T00:00:00.000Z');
    const attachment = await db.manager.findOneByOrFail(TaskAttachment, { sourceId: 'a1' });
    expect(attachment.uploadedBy).toBe('Uploader');
    const result = await requestAttachment(attachment.id);
    expect(result).toBe('fixture bytes');
    const metadata = await db.manager.findOneByOrFail(ImportReference, {
      kind: 'task',
      sourceId: 't2',
    });
    expect(metadata.metadata.source).toMatchObject({ parent: 't1' });
    const activities = await db.manager.find(TaskActivity);
    expect(activities.every((entry) => entry.origin === 'import')).toBe(true);
    const count = activities.length;
    expect(await importer.apply(config, snapshot, client)).toMatchObject({
      imported: 0,
      skipped: 3,
    });
    expect(await db.manager.count(Task)).toBe(3);
    expect(await db.manager.count(TaskComment)).toBe(1);
    expect(await db.manager.count(TaskAttachment)).toBe(1);
    expect(await db.manager.count(TaskActivity)).toBe(count);
  });
  it('applies the view on creation and never overwrites locally customized columns on rerun', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const report = await importer.apply(config, snapshot, client);
    const projectId = sourceUuid('project', '1:fixture-project');
    const listId = sourceUuid('list', '1:fixture-project:activities');
    const getList = () => app.api.get<ListResponse>(`/lists/${listId}`);
    const list = await getList();
    const fieldId = (sourceId: string) => sourceUuid('field', `${projectId}:${sourceId}`);
    expect(
      list.columns
        .filter((column) => column.isVisible)
        .map((column) => column.builtin ?? column.fieldId)
    ).toEqual([
      'title',
      'status',
      'tags',
      fieldId('assignees'),
      'due_date',
      fieldId('money'),
      fieldId('hours'),
      'created_at',
    ]);
    expect(list.columns.find((column) => column.fieldId === fieldId('money'))).toMatchObject({
      width: 120,
      aggregation: 'sum',
    });
    const hours = list.columns.find((column) => column.fieldId === fieldId('hours'))!;
    expect(hours).toMatchObject({ width: 150, aggregation: 'avg' });
    expect(
      list.columns
        .filter((column) => !column.isVisible)
        .slice(0, 2)
        .map((column) => column.builtin)
    ).toEqual(['start_date', 'updated_at']);
    expect(
      report.warnings.filter((warning) =>
        warning.includes('unsupported visible ClickUp column priority')
      )
    ).toHaveLength(1);
    await app.api.patch(`/lists/${listId}/columns/${hours.id}`, {
      isVisible: false,
      width: 222,
      aggregation: 'max',
      anchor: { nextId: list.columns[0].id },
    });
    const customized = (await getList()).columns;
    snapshot.lists[0].view = {
      columns: { fields: [{ field: 'cf_hours', width: 300, calculation: { func: 'sum' } }] },
    };
    await importer.apply(config, snapshot, client);
    expect((await getList()).columns).toEqual(customized);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_layout' })).toBe(
      1
    );
  });
  it('keeps default columns when no view exists and does not mark a layout as applied', async () => {
    const { config, client, snapshot, importer } = await fixture();
    snapshot.lists[0].view = null;
    await importer.apply(config, snapshot, client);
    const list = await app.api.get<ListResponse>(
      `/lists/${sourceUuid('list', '1:fixture-project:activities')}`
    );
    expect(
      list.columns.filter((column) => column.isVisible).map((column) => column.builtin)
    ).toEqual(['title', 'status', 'tags', 'due_date']);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_layout' })).toBe(
      0
    );
  });
  it('leaves preexisting destinations untouched, including on subsequent runs', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const { project, list } = await app.workspace();
    config.lists[0].project.id = project.id;
    config.lists[0].list.id = list.id;
    await importer.apply(config, snapshot, client);
    const readColumns = async () => (await app.api.get<ListResponse>(`/lists/${list.id}`)).columns;
    const columns = await readColumns();
    expect(columns.filter((column) => column.isVisible).map((column) => column.builtin)).toEqual([
      'title',
      'status',
      'tags',
      'due_date',
    ]);
    await importer.apply(config, snapshot, client);
    expect(await readColumns()).toEqual(columns);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_layout' })).toBe(
      0
    );
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_statuses' })).toBe(
      0
    );
    expect(
      (await app.api.get<ListResponse>(`/lists/${list.id}`)).statuses.map((status) => status.name)
    ).toEqual(['To do', 'Done', 'Da fare', 'closed']);
  });
  it.each([false, true])(
    'uses the first available consolidated source view (first absent: %s)',
    async (isFirstAbsent) => {
      const { config, client, snapshot, importer } = await fixture();
      const second = { ...config.lists[0], sourceListId: '456' };
      config.lists.push(second);
      snapshot.lists.unshift({
        ...snapshot.lists[0],
        mapping: second,
        source: { id: '456', name: 'Second' },
        view: {
          columns: {
            fields: [
              { field: 'cf_hours', width: 200, calculation: { func: 'max' } },
              { field: 'dueDate', hidden: true },
            ],
          },
        },
        tasks: [],
      });
      if (isFirstAbsent) snapshot.lists[1].view = null;
      await importer.apply(config, snapshot, client);
      const listId = sourceUuid('list', '1:fixture-project:activities');
      const list = await app.api.get<ListResponse>(`/lists/${listId}`);
      const hours = list.columns.find(
        (column) => column.fieldId === sourceUuid('field', `${list.projectId}:hours`)
      );
      expect(hours).toMatchObject(
        isFirstAbsent ? { width: 200, aggregation: 'max' } : { width: 150, aggregation: 'avg' }
      );
      const reference = await app
        .dataSource()
        .manager.findOneByOrFail(ImportReference, { kind: 'list_layout', sourceId: listId });
      expect(reference.metadata.sourceListId).toBe(isFirstAbsent ? '456' : '123');
    }
  );
  it('falls back to none with warnings for invalid aggregations and skips unmapped fields', async () => {
    const { config, client, snapshot, importer } = await fixture();
    config.lists[0].fieldMapping = { hours: { skip: true } };
    snapshot.lists[0].view = {
      columns: {
        fields: [
          { field: 'cf_money', calculation: { func: 'median' } },
          { field: 'cf_text', calculation: { func: 'average' } },
          { field: 'cf_labels', calculation: { func: 'count' } },
          { field: 'cf_hours' },
          { field: 'cf_missing' },
          { field: 'assignee', hidden: true },
        ],
      },
    };
    const report = await importer.apply(config, snapshot, client);
    const list = await app.api.get<ListResponse>(
      `/lists/${sourceUuid('list', '1:fixture-project:activities')}`
    );
    const column = (sourceId: string) =>
      list.columns.find(
        (column) => column.fieldId === sourceUuid('field', `${list.projectId}:${sourceId}`)
      );
    expect(column('money')).toMatchObject({ isVisible: true, aggregation: 'none' });
    expect(column('text')).toMatchObject({ isVisible: true, aggregation: 'none' });
    expect(column('labels')).toMatchObject({ isVisible: true, aggregation: 'count' });
    expect(column('hours')).toBeUndefined();
    expect(column('assignees')).toMatchObject({ isVisible: false });
    expect(
      report.warnings.filter((warning) => warning.includes('invalid aggregation'))
    ).toHaveLength(2);
  });
  it('rolls back partial column changes together with the layout marker and can retry', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const view = snapshot.lists[0].view;
    snapshot.lists[0].view = null;
    await importer.apply(config, snapshot, client);
    const listId = sourceUuid('list', '1:fixture-project:activities');
    const before = (await app.api.get<ListResponse>(`/lists/${listId}`)).columns;
    snapshot.lists[0].view = view;
    const original = ListService.prototype.updateColumn;
    let calls = 0;
    const update = vi.spyOn(ListService.prototype, 'updateColumn').mockImplementation(function (
      this: ListService,
      ...args
    ) {
      if (++calls === 5) throw new Error('Layout write failed');
      return original.apply(this, args);
    });
    try {
      await expect(importer.apply(config, snapshot, client)).rejects.toThrow('Layout write failed');
    } finally {
      update.mockRestore();
    }
    expect((await app.api.get<ListResponse>(`/lists/${listId}`)).columns).toEqual(before);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_layout' })).toBe(
      0
    );
    await importer.apply(config, snapshot, client);
    expect(await app.dataSource().manager.countBy(ImportReference, { kind: 'list_layout' })).toBe(
      1
    );
  });
  async function requestAttachment(id: string) {
    const { default: request } = await import('supertest');
    const response = await request(app.httpServer())
      .get(`/api/attachments/${id}/download`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    return (response.body as Buffer).toString();
  }
  it('resumes a failure after task/comment persistence without duplicating children or activities', async () => {
    const { config, client, snapshot, importer, download } = await fixture();
    download.mockRejectedValueOnce(new Error('Fixture download failed'));
    await expect(importer.apply(config, snapshot, client)).rejects.toThrow(
      'Fixture download failed'
    );
    expect(await app.dataSource().manager.count(TaskComment)).toBe(1);
    const report = await importer.apply(config, snapshot, client);
    expect(report.imported).toBe(2);
    expect(report.skipped).toBe(1);
    expect(await app.dataSource().manager.count(Task)).toBe(3);
    expect(await app.dataSource().manager.count(TaskComment)).toBe(1);
    expect(await app.dataSource().manager.count(TaskAttachment)).toBe(1);
    // A missing journal row is recoverable from the atomic task source ID and deterministic child IDs.
    await app.dataSource().manager.delete(ImportReference, { kind: 'task', sourceId: 't1' });
    await importer.apply(config, snapshot, client);
    expect(await app.dataSource().manager.count(Task)).toBe(3);
    expect(await app.dataSource().manager.count(TaskAttachment)).toBe(1);
  });
  it('clears source values omitted on a rerun while retaining unrelated local fields', async () => {
    const { config, client, snapshot, importer } = await fixture();
    await importer.apply(config, snapshot, client);
    const taskId = sourceUuid('task', 't1');
    const projectId = sourceUuid('project', '1:fixture-project');
    const local = await app.field(projectId, 'local_note', 'text');
    await app.api.patch(`/tasks/${taskId}`, { values: { [local.id]: 'Keep local' } });
    const entry = snapshot.lists[0].tasks.find(({ task }) => task.id === 't1')!;
    entry.task.custom_fields = entry.task.custom_fields?.filter((field) => field.id !== 'money');
    await importer.apply(config, snapshot, client);
    const task = await app.api.get<{ values: Record<string, unknown> }>(`/tasks/${taskId}`);
    expect(task.values[sourceUuid('field', `${projectId}:money`)] ?? null).toBeNull();
    expect(task.values[local.id]).toBe('Keep local');
    expect(await importer.apply(config, snapshot, client)).toMatchObject({
      imported: 0,
      skipped: 3,
    });
  });
  it('does not leak another task value into a field returned without a value', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const tasks = snapshot.lists[0].tasks;
    const money = tasks.find(({ task }) => task.id === 't2')!.task.custom_fields![0];
    const { value: _value, ...emptyMoney } = money;
    tasks.find(({ task }) => task.id === 't3')!.task.custom_fields = [emptyMoney];
    await importer.apply(config, snapshot, client);
    const projectId = sourceUuid('project', '1:fixture-project');
    const task = await app.api.get<{ values: Record<string, unknown> }>(
      `/tasks/${sourceUuid('task', 't3')}`
    );
    expect(task.values[sourceUuid('field', `${projectId}:money`)] ?? null).toBeNull();
  });
  it('imports a status named after an inherited JavaScript property without an implicit mapping', async () => {
    const { config, client, snapshot, importer } = await fixture();
    snapshot.lists[0].tasks[0].task.status = { status: 'constructor', type: 'open' };
    await importer.apply(config, snapshot, client);
    const task = await app.api.get<{ statusId: string; listId: string }>(
      `/tasks/${sourceUuid('task', snapshot.lists[0].tasks[0].task.id)}`
    );
    const list = await app.api.get<{ statuses: { id: string; name: string }[] }>(
      `/lists/${task.listId}`
    );
    expect(list.statuses.find((status) => status.id === task.statusId)?.name).toBe('constructor');
  });
  it('validates existing destination ownership and field mappings before writing task values', async () => {
    const fixtureData = await fixture();
    const { project } = await app.workspace();
    const foreign = await app.workspace();
    fixtureData.config.lists[0].project.id = project.id;
    fixtureData.config.lists[0].list.id = foreign.list.id;
    await expect(
      fixtureData.importer.apply(fixtureData.config, fixtureData.snapshot, fixtureData.client)
    ).rejects.toThrow('another project');
    expect(await app.dataSource().manager.count(Task)).toBe(0);
  });
  it('consolidates source lists with explicit status mapping and preserves source order', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const mapping = {
      ...config.lists[0],
      sourceListId: '456',
      statusMapping: { '*': { name: 'Paid', category: 'completed' as const } },
    };
    config.lists.push(mapping);
    snapshot.lists.push({
      ...snapshot.lists[0],
      mapping,
      source: { ...snapshot.lists[0].source, id: '456', name: 'PAID' },
      tasks: [
        {
          task: {
            ...snapshot.lists[0].tasks[0].task,
            id: 't4',
            name: 'From paid list',
            attachments: [],
          },
          comments: [],
        },
      ],
    });
    expect((await importer.apply(config, snapshot, client)).imported).toBe(4);
    const db = app.dataSource();
    const tasks = await db.manager.find(Task, { order: { position: 'ASC' } });
    expect(new Set(tasks.map((task) => task.listId)).size).toBe(1);
    expect(tasks.map((task) => task.sourceId)).toEqual(['t3', 't1', 't2', 't4']);
    const list = await app.api.get<{ statuses: { id: string; name: string; category: string }[] }>(
      `/lists/${tasks[0].listId}`
    );
    expect(list.statuses.find((status) => status.id === tasks[3].statusId)).toMatchObject({
      name: 'Paid',
      category: 'completed',
    });
    const references = await db.manager.find(ImportReference, { where: { kind: 'list' } });
    expect(references).toHaveLength(2);
    expect(references[0].targetId).toBe(references[1].targetId);
  });
  it('rejects a foreign custom field mapping', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const foreign = await app.workspace();
    const field = await app.field(foreign.project.id, 'money', 'currency');
    config.lists[0].fieldMapping = { money: { id: field.id } };
    await expect(importer.apply(config, snapshot, client)).rejects.toThrow(
      'different project or type'
    );
    expect(await app.dataSource().manager.count(Task)).toBe(0);
  });
  it('rejects a concurrent import without leaving an advisory lock behind', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const runner = app.dataSource().createQueryRunner();
    await runner.connect();
    try {
      await runner.query("SELECT pg_advisory_lock(hashtext('panda-tasker:clickup-import'))");
      await expect(importer.apply(config, snapshot, client)).rejects.toThrow(
        'Another ClickUp import'
      );
      expect(await app.dataSource().manager.count(Task)).toBe(0);
    } finally {
      await runner.query("SELECT pg_advisory_unlock(hashtext('panda-tasker:clickup-import'))");
      await runner.release();
    }
    expect((await importer.apply(config, snapshot, client)).imported).toBe(3);
  });
  it('releases its database connection when acquiring the advisory lock fails', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const runner = app.dataSource().createQueryRunner();
    const createRunner = vi
      .spyOn(app.dataSource(), 'createQueryRunner')
      .mockReturnValueOnce(runner);
    const query = vi.spyOn(runner, 'query').mockRejectedValueOnce(new Error('Lock query failed'));
    try {
      await expect(importer.apply(config, snapshot, client)).rejects.toThrow('Lock query failed');
      expect(runner.isReleased).toBe(true);
    } finally {
      query.mockRestore();
      createRunner.mockRestore();
      await runner.release();
    }
    expect((await importer.apply(config, snapshot, client)).imported).toBe(3);
  });
  it('detects a changed local task destination even when the source fingerprint is unchanged', async () => {
    const { config, client, snapshot, importer } = await fixture();
    await importer.apply(config, snapshot, client);
    const projectId = sourceUuid('project', '1:fixture-project');
    const other = await app.list(projectId, 'Another destination');
    await app.api.post(`/tasks/${sourceUuid('task', 't1')}/move`, {
      listId: other.id,
      statusId: other.statuses[0].id,
    });
    await expect(importer.apply(config, snapshot, client)).rejects.toThrow('different destination');
  });
  it('refuses to reinterpret imported amounts in a different destination currency', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const project = await app.project();
    const field = await app.field(project.id, 'usd_amount', 'currency', {
      config: { currency: 'USD' },
    });
    config.lists[0].project.id = project.id;
    config.lists[0].fieldMapping = { money: { id: field.id } };
    await expect(importer.apply(config, snapshot, client)).rejects.toThrow('Currency mismatch');
    expect(await app.dataSource().manager.count(Task)).toBe(0);
  });
  it('maps configurable assignee emails only to existing assignable users and preserves unmapped people in notes and report', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const manager = app.dataSource().manager;
    const mapped = await manager.save(User, {
      email: 'mapped@example.com',
      name: 'Mapped',
      isAdmin: true,
    });
    const source = snapshot.lists[0].tasks.find((e) => e.task.id === 't1')!.task;
    source.assignees = [{ email: 'other@example.com' }, { email: 'missing@example.com' }];
    config.assigneeMapping = { 'other@example.com': 'mapped@example.com' };
    const report = await importer.apply(config, snapshot, client);
    const detail = await app.application().get(TaskService).get(sourceUuid('task', 't1'));
    expect(detail.assigneeIds).toEqual([mapped.id]);
    expect(detail.description).toContain('missing@example.com');
    expect(detail.description).toContain('assegnatari non mappati');
    expect(report.warnings.some((w) => w.includes('missing@example.com'))).toBe(true);
    expect(await manager.count(User)).toBe(1);
    expect(await manager.count(ProjectMember)).toBe(0);
    config.assigneeMapping = { 'other@example.com': null };
    await importer.apply(config, snapshot, client);
    expect(await manager.findBy(TaskAssignee, { taskId: detail.id })).toEqual([]);
    expect((await app.application().get(TaskService).get(detail.id)).description).toContain(
      'other@example.com'
    );
    const outsider = await manager.save(User, { email: 'outsider@example.com', name: 'Outsider' });
    await expect(
      actorContext.run(
        { userId: outsider.id, name: outsider.email, origin: ActivityOrigin.IMPORT },
        () => importer.apply(config, snapshot, client)
      )
    ).rejects.toMatchObject({ response: { statusCode: 404 } });
  });
  it('retains an existing update timestamp when absent from the source and bounds activity authors', async () => {
    const { config, client, snapshot, importer } = await fixture();
    await importer.apply(config, snapshot, client);
    const db = app.dataSource().manager;
    const task = await db.findOneByOrFail(Task, { sourceId: 't1' });
    const source = snapshot.lists[0].tasks.find((entry) => entry.task.id === 't1')!.task;
    delete source.date_updated;
    source.creator = { username: 'A'.repeat(200), email: 'original@example.com' };
    const report = await importer.apply(config, snapshot, client);
    const imported = await db.findOneByOrFail(Task, { id: task.id });
    expect(imported.updatedAt).toEqual(task.updatedAt);
    expect(imported.sourceAuthor?.name).toHaveLength(200);
    expect(report.warnings).toContain('Task t1: source update timestamp unavailable');
    expect((await db.findOneByOrFail(TaskActivity, { taskId: task.id })).actor).toHaveLength(160);
    await importer.apply(config, snapshot, client);
    expect((await db.findOneByOrFail(Task, { id: task.id })).updatedAt).toEqual(task.updatedAt);
  });
  it('overrides TypeORM timestamps and preserves original author identities idempotently, without notifications', async () => {
    const { config, client, snapshot, importer } = await fixture();
    const db = app.dataSource().manager;
    const mail = app.application().get(MailService);
    const enabled = vi.spyOn(mail, 'isEnabled', 'get').mockReturnValue(true);
    const send = vi.spyOn(mail, 'send').mockResolvedValue();
    const kick = vi
      .spyOn(app.application().get(NotificationService), 'kick')
      .mockImplementation(() => undefined);
    try {
      const user = await db.save(User, {
        email: 'other@example.com',
        name: 'Mapped',
        isAdmin: true,
      });
      const entry = snapshot.lists[0].tasks.find((e) => e.task.id === 't1')!;
      entry.comments[0].user = {
        username: 'Original Comment Author',
        email: 'original@example.com',
      };
      entry.comments[0].date_edited = '1704240000000';
      entry.task.attachments![0].user = {
        username: 'Original Uploader',
        email: 'upload@example.com',
      };
      const archived = snapshot.lists[0].tasks.find((e) => e.task.id === 't3')!.task;
      archived.date_archived = '1704240000000';
      await importer.apply(config, snapshot, client);
      const task = await db.findOneByOrFail(Task, { sourceId: 't1' });
      expect(task.createdAt.toISOString()).toBe('2024-01-01T00:00:00.000Z');
      expect(task.updatedAt.toISOString()).toBe('2024-01-02T00:00:00.000Z');
      expect(task.sourceAuthor).toEqual({ name: 'Luca', email: 'luca@example.com' });
      expect(task.importPastDueDate).toBe(task.dueDate);
      expect(await db.findBy(TaskAssignee, { taskId: task.id })).toEqual([
        expect.objectContaining({ userId: user.id }),
      ]);
      const comment = await db.findOneByOrFail(TaskComment, { sourceId: 'c1' });
      expect(comment.createdAt.toISOString()).toBe('2024-01-02T00:00:00.000Z');
      expect(comment.updatedAt.toISOString()).toBe('2024-01-03T00:00:00.000Z');
      expect(comment.editedAt?.toISOString()).toBe('2024-01-03T00:00:00.000Z');
      expect(comment.sourceAuthor).toEqual({
        name: 'Original Comment Author',
        email: 'original@example.com',
      });
      expect(await app.api.get(`/tasks/${task.id}/comments`)).toEqual([
        expect.objectContaining({
          author: 'original@example.com',
          authorName: 'Original Comment Author',
        }),
      ]);
      const attachment = await db.findOneByOrFail(TaskAttachment, { sourceId: 'a1' });
      expect(attachment.createdAt.toISOString()).toBe('2024-01-01T00:00:00.000Z');
      expect(attachment.sourceAuthor).toEqual({
        name: 'Original Uploader',
        email: 'upload@example.com',
      });
      const archivedTask = await db.findOneByOrFail(Task, { sourceId: 't3' });
      expect(archivedTask.archivedAt?.toISOString()).toBe('2024-01-03T00:00:00.000Z');
      expect(archivedTask.completedAt?.toISOString()).toBe('2024-01-02T00:00:00.000Z');
      expect(await db.find(TaskActivity, { where: { taskId: task.id } })).toEqual([
        expect.objectContaining({
          createdAt: task.createdAt,
          origin: 'import',
          actor: 'Luca',
          payload: expect.objectContaining({
            message: 'Imported from ClickUp',
            historyAvailable: false,
          }),
        }),
      ]);
      entry.task.date_updated = '1704326400000';
      entry.comments[0].date_edited = '1704326400000';
      entry.task.attachments![0].date = '1704153600000';
      await importer.apply(config, snapshot, client);
      expect((await db.findOneByOrFail(Task, { id: task.id })).updatedAt.toISOString()).toBe(
        '2024-01-04T00:00:00.000Z'
      );
      expect(
        (await db.findOneByOrFail(TaskComment, { id: comment.id })).updatedAt.toISOString()
      ).toBe('2024-01-04T00:00:00.000Z');
      expect(
        (await db.findOneByOrFail(TaskAttachment, { id: attachment.id })).createdAt.toISOString()
      ).toBe('2024-01-02T00:00:00.000Z');
      await importer.apply(config, snapshot, client);
      await app.application().get(NotificationService).run(new Date('2024-01-02T08:00:00Z'));
      await app.application().get(NotificationService).run(new Date('2024-01-03T08:00:00Z'));
      expect(await db.count(NotificationDelivery)).toBe(0);
      expect(send).not.toHaveBeenCalled();
      expect(
        await db.countBy(TaskActivity, { taskId: task.id, origin: ActivityOrigin.IMPORT })
      ).toBe(1);
    } finally {
      enabled.mockRestore();
      send.mockRestore();
      kick.mockRestore();
    }
  });
});
