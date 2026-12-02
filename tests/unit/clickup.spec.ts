import { CustomFieldType } from '../../src/models/custom-field-definition.entity.js';
import { translateFormula } from '../../src/services/clickup/formulas.js';
import { AggregationType, BuiltinColumn } from '../../src/models/list-column.entity.js';
import { resolveLayout, type LayoutColumn } from '../../src/services/clickup/layout.js';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { ClickupClient } from '../../src/services/clickup/client.js';
import { parseImportConfig } from '../../src/services/clickup/config.js';
import { fixtureFetch } from '../../src/services/clickup/fixtures.js';
import {
  clickupDate,
  createReport,
  descriptionHtml,
  fieldDefinition,
  fieldValue,
  markdownHtml,
  sourceUuid,
} from '../../src/services/clickup/mapping.js';
import type { ClickupField, ClickupTask } from '../../src/services/clickup/types.js';
const load = async (name: string) =>
  JSON.parse(await readFile(new URL(`../fixtures/clickup/${name}.json`, import.meta.url), 'utf8'));

describe('ClickUp client and mappings', () => {
  async function formulaFixture() {
    const config = parseImportConfig(await load('config'));
    const snapshot = await new ClickupClient(
      'test',
      fixtureFetch(await load('responses'))
    ).snapshot(config);
    const { fields }: { fields: ClickupField[] } = await load('improvements');
    snapshot.lists[0].fields = fields;
    for (const entry of snapshot.lists[0].tasks)
      entry.task.custom_fields =
        entry.task.id === 't3' ? [] : fields.map((field) => ({ ...field }));
    return { config, snapshot, fields };
  }
  it('previews grouped status order in config/source order and empty default removal', async () => {
    const { config, snapshot } = await formulaFixture();
    snapshot.lists[0].source.statuses = (await load('improvements')).statuses;
    for (const { task } of snapshot.lists[0].tasks)
      task.status = snapshot.lists[0].source.statuses![3];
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
    const statuses = createReport(config, snapshot, true).statuses;
    expect(statuses).toHaveLength(1);
    expect(statuses[0].order.map((status) => status.name)).toEqual([
      'To do',
      'Doing',
      'Testing',
      'Da pagare',
      'Done',
      'Paid',
      'Pagato',
    ]);
    expect(statuses[0].removableDefaults).toEqual(['Done']);
    snapshot.lists[1].tasks[0].task.status = { id: 'done', status: 'Done', type: 'closed' };
    expect(createReport(config, snapshot, true).statuses[0].removableDefaults).toEqual([]);
  });
  it('keeps untargeted defaults at the start of their category and retains a sole completed default', async () => {
    const { config, snapshot } = await formulaFixture();
    let statuses = createReport(config, snapshot, true).statuses[0];
    expect(statuses.order.map((status) => status.name)).toEqual([
      'To do',
      'Da fare',
      'Done',
      'closed',
    ]);
    expect(statuses.removableDefaults).toEqual(['Done']);
    snapshot.lists[0].source.statuses = [{ status: 'To do', type: 'open' }];
    for (const { task } of snapshot.lists[0].tasks) task.status = { status: 'To do', type: 'open' };
    statuses = createReport(config, snapshot, true).statuses[0];
    expect(statuses.order.map((status) => status.name)).toEqual(['To do', 'Done']);
    expect(statuses.removableDefaults).toEqual([]);
  });
  it('translates UUID references and formula dependencies and reports computed rather than snapshot totals', async () => {
    const { config, snapshot, fields } = await formulaFixture();
    config.lists[0].fieldMapping = { [fields[0].id]: { name: 'Hours Cost', type: 'currency' } };
    const report = createReport(config, snapshot, true);
    expect(report.formulas).toEqual([
      {
        sourceId: fields[0].id,
        target: 'fixture-project/activities',
        name: 'Hours Cost',
        expression: '{executed_hours}*{hourly_rate}',
        fallbackReason: null,
      },
      {
        sourceId: fields[1].id,
        target: 'fixture-project/activities',
        name: 'Total Cost',
        expression: '{hours_cost} + 10',
        fallbackReason: null,
      },
    ]);
    expect(report.lists[0].numericTotals).toMatchObject({
      [fields[0].id]: '572.346',
      [fields[1].id]: '592.346',
    });
    expect(report.warnings.join()).not.toContain('formula imported as its current value');
  });
  it.each([
    ['ROUND(1)', 'unsupported function'],
    ['CUSTOM_FIELD_11111111_1111_1111_1111_111111111111', 'unmapped or skipped'],
    ['1 + (2 *', 'invalid or overly complex'],
    ['', 'source expression unavailable'],
  ])('reports a formula fallback for %s', (formula, reason) => {
    expect(
      translateFormula(
        { id: 'f', name: 'Formula', type: 'formula', type_config: { formula } },
        () => null
      )
    ).toMatchObject({ expression: null, reason: expect.stringContaining(reason) });
  });
  it('accepts decimals, arithmetic, parentheses and numeric formula references, and rejects text references', async () => {
    const { fields } = await formulaFixture();
    const formula = ` -(${fields[0].type_config!.formula}) / 2.5 + 3 `;
    expect(
      translateFormula({ ...fields[0], type_config: { formula } }, () => ({
        key: 'operand',
        type: CustomFieldType.FORMULA,
      }))
    ).toEqual({ expression: ' -({operand}*{operand}) / 2.5 + 3 ', reason: null });
    expect(
      translateFormula(fields[0], () => ({ key: 'text', type: CustomFieldType.TEXT })).reason
    ).toContain('non-numeric reference');
  });
  it.each([
    ['+.5 + 1.', '(0.5) + (1)'],
    ['(+2e2) / +.5', '((200)) / (0.5)'],
    ['1 + +2', '1 + 2'],
  ])('normalizes numeric literals and unary plus in %s', (formula, expression) => {
    expect(
      translateFormula(
        { id: 'f', name: 'Formula', type: 'formula', type_config: { formula } },
        () => null
      )
    ).toEqual({ expression, reason: null });
  });
  it.each(['1e3.5', '1.2.3', '.5.6', '1e1000000'])(
    'does not normalize malformed or excessive literals into executable expressions: %s',
    (formula) => {
      expect(
        translateFormula(
          { id: 'f', name: 'Formula', type: 'formula', type_config: { formula } },
          () => null
        ).expression
      ).toBeNull();
    }
  );
  it.each(['skip', 'text'] as const)(
    'previews %s dependency fallbacks and explicit formula skips',
    async (kind) => {
      const { config, snapshot, fields } = await formulaFixture();
      config.lists[0].fieldMapping = {
        [fields[2].id]: kind === 'skip' ? { skip: true } : { type: 'text' },
        [fields[1].id]: { skip: true },
      };
      const report = createReport(config, snapshot, true);
      expect(
        report.formulas.find((field) => field.sourceId === fields[0].id)?.fallbackReason
      ).toContain(kind === 'skip' ? 'unmapped or skipped' : 'non-numeric');
      expect(report.formulas.find((field) => field.sourceId === fields[1].id)?.fallbackReason).toBe(
        'explicitly skipped'
      );
      expect(
        report.warnings.filter((warning) =>
          warning.includes('formula imported as its current value')
        )
      ).toHaveLength(1);
    }
  );
  it.each([false, true])(
    'resolves a later list dependency only in the same project (other project: %s)',
    async (isOtherProject) => {
      const { config, snapshot, fields } = await formulaFixture();
      const second = {
        ...config.lists[0],
        sourceListId: '124',
        project: isOtherProject ? { key: 'other', name: 'Other' } : config.lists[0].project,
      };
      config.lists.push(second);
      snapshot.lists.push({
        ...snapshot.lists[0],
        source: { id: '124', name: 'Second' },
        mapping: second,
        fields: [fields[3]],
        tasks: [],
      });
      snapshot.lists[0].fields = fields.slice(0, 3);
      for (const { task } of snapshot.lists[0].tasks) task.custom_fields = [];
      const formula = createReport(config, snapshot, true).formulas.find(
        (field) => field.sourceId === fields[0].id
      )!;
      expect(formula.expression).toBe(isOtherProject ? null : '{executed_hours}*{hourly_rate}');
      if (isOtherProject) expect(formula.fallbackReason).toContain('unmapped or skipped');
    }
  );
  it('rejects cyclic formula dependencies without recursion and preserves static snapshots', async () => {
    const { config, snapshot, fields } = await formulaFixture();
    fields[0].type_config!.formula = 'CUSTOM_FIELD_bbbbbbbb_1111_2222_3333_444444444444';
    const report = createReport(config, snapshot, true);
    expect(
      report.formulas.every((field) => field.fallbackReason === 'cyclic formula dependency')
    ).toBe(true);
    expect(report.lists[0].numericTotals[fields[0].id]).toBe('1998');
  });
  it('reads real-shaped hierarchy, archived folders in active spaces, tasks and comments without network', async () => {
    const config = parseImportConfig(await load('config'));
    const client = new ClickupClient('test', fixtureFetch(await load('responses')));
    const snapshot = await client.snapshot(config);
    const report = createReport(config, snapshot, true);
    expect(report).toMatchObject({
      dryRun: true,
      spaces: 1,
      folders: 2,
      discoveredLists: 2,
      imported: 0,
      lists: [
        {
          tasks: 3,
          archived: 1,
          subtasks: 1,
          completed: 1,
          comments: 1,
          attachments: 1,
          numericTotals: { money: '0.3', hours: '2.000001', formula: '0.3' },
        },
      ],
    });
    expect(report.warnings.join()).toContain('formula imported as its current value');
    expect(createReport({ ...config, subtasks: 'exclude' }, snapshot, true).lists[0].tasks).toBe(2);
  });
  it('fetches each list view once, prefers required_views.list and stores only layout data', async () => {
    const fetcher = vi.fn(fixtureFetch(await load('responses')));
    const config = parseImportConfig(await load('config'));
    const snapshot = await new ClickupClient('test', fetcher).snapshot(config);
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/list/123/view'))
    ).toHaveLength(1);
    expect(snapshot.lists[0].view?.grouping).toEqual({ field: 'status' });
    expect(snapshot.lists[0].view?.columns?.fields?.[0].calculation).toEqual({ func: 'average' });
    expect(snapshot.lists[0].view).not.toHaveProperty('type');
    const report = createReport(config, snapshot, true);
    expect(report.layouts).toHaveLength(1);
    expect(report.layouts[0].visibleColumns.map((column) => column.name)).toEqual([
      'title',
      'status',
      'tags',
      'ClickUp assignees',
      'due_date',
      'Amount',
      'Hours',
      'created_at',
    ]);
    expect(
      report.layouts[0].visibleColumns.find((column) => column.name === 'Hours')
    ).toMatchObject({ width: 150, aggregation: 'avg' });
    expect(
      report.warnings.filter((warning) =>
        warning.includes('unsupported visible ClickUp column priority')
      )
    ).toHaveLength(1);
    expect(report.warnings.join()).not.toContain('unsupported visible ClickUp column timeLogged');
  });
  it('falls back to the first list view and records absent views without failing', async () => {
    const config = parseImportConfig(await load('config'));
    const routes = await load('responses');
    routes['/list/123/view'].required_views.list = null;
    config.lists.push({
      ...config.lists[0],
      sourceListId: '124',
      list: { key: 'empty', name: 'Empty' },
    });
    const snapshot = await new ClickupClient('test', fixtureFetch(routes)).snapshot(config);
    expect(snapshot.lists[0].view?.columns?.fields).toEqual([{ field: 'startDate' }]);
    expect(snapshot.lists[1].view).toBeNull();
    const layouts = createReport(config, snapshot, true).layouts;
    expect(layouts[0].visibleColumns.map((column) => column.builtin)).toEqual([
      'title',
      'status',
      'tags',
      'start_date',
      'due_date',
    ]);
    expect(layouts[1]).toMatchObject({ sourceId: null });
    expect(layouts[1].visibleColumns.map((column) => column.builtin)).toEqual([
      'title',
      'status',
      'tags',
      'due_date',
    ]);
  });
  it('previews valid aggregations, mapped/skipped fields and invalid calculations in array order', async () => {
    const config = parseImportConfig(await load('config'));
    const snapshot = await new ClickupClient(
      'test',
      fixtureFetch(await load('responses'))
    ).snapshot(config);
    const mappedId = sourceUuid('test', 'mapped-money');
    config.lists[0].fieldMapping = {
      ...config.lists[0].fieldMapping,
      money: { id: mappedId },
      hours: { skip: true },
    };
    snapshot.lists[0].view = {
      columns: {
        fields: [
          { field: 'cf_text', calculation: { func: 'sum' } },
          { field: 'cf_money', calculation: { func: 'min' } },
          { field: 'cf_hours', calculation: { func: 'average' } },
          { field: 'cf_missing' },
          { field: 'cf_dropdown', calculation: { func: 'count' } },
          { field: 'cf_formula', calculation: { func: 'max' } },
          { field: 'dueDate', calculation: { func: 'median' } },
          { field: 'assignee', hidden: true },
        ],
      },
    };
    const report = createReport(config, snapshot, true);
    expect(
      report.layouts[0].visibleColumns.map((column) => [column.name, column.aggregation])
    ).toEqual([
      ['title', 'none'],
      ['status', 'none'],
      ['tags', 'none'],
      ['Notes', 'none'],
      ['Amount', 'min'],
      ['Priority', 'count'],
      ['Cost snapshot', 'max'],
      ['due_date', 'none'],
    ]);
    expect(
      report.layouts[0].visibleColumns.find((column) => column.name === 'Amount')?.fieldId
    ).toBe(mappedId);
    expect(
      report.warnings.filter((warning) => warning.includes('invalid aggregation'))
    ).toHaveLength(2);
    expect(report.warnings.join()).not.toContain('unsupported visible ClickUp column assignee');
  });
  it('preserves pinned order, unmentioned visibility and the existing order of hidden columns', () => {
    const column = (
      id: string,
      builtin: BuiltinColumn | null,
      isVisible: boolean
    ): LayoutColumn => ({
      id,
      builtin,
      fieldId: builtin ? null : id,
      name: id,
      isVisible,
      width: 170,
      aggregation: AggregationType.COUNT,
    });
    const current = [
      column('status', BuiltinColumn.STATUS, false),
      column('title', BuiltinColumn.TITLE, true),
      column('tags', BuiltinColumn.TAGS, true),
      column('due', BuiltinColumn.DUE_DATE, true),
      column('notes', null, false),
      column('start', BuiltinColumn.START_DATE, false),
      column('money', null, true),
      column('updated', BuiltinColumn.UPDATED_AT, false),
      column('hours', null, false),
    ];
    const warn = vi.fn();
    const resolved = resolveLayout(
      current,
      {
        columns: {
          fields: [
            { field: 'cf_hours', width: 5, calculation: { func: 'count' } },
            { field: 'cf_money', hidden: true },
            { field: 'status', hidden: true, calculation: { func: 'count' } },
          ],
        },
      },
      new Map([
        ['hours', 'hours'],
        ['money', 'money'],
      ]),
      'assignees',
      'target',
      warn
    );
    expect(resolved.map((column) => column.id)).toEqual([
      'status',
      'title',
      'tags',
      'hours',
      'due',
      'notes',
      'start',
      'money',
      'updated',
    ]);
    expect(resolved.filter((column) => column.isVisible).map((column) => column.id)).toEqual([
      'status',
      'title',
      'tags',
      'hours',
      'due',
    ]);
    expect(resolved.find((column) => column.id === 'hours')?.width).toBe(170);
    expect(resolved.find((column) => column.id === 'due')?.aggregation).toBe('count');
    expect(resolved[0].aggregation).toBe('count');
    expect(warn).toHaveBeenCalledOnce();
    expect(current[0].isVisible).toBe(false);
  });
  it('selects the first available consolidated view in config order even when snapshot order differs', async () => {
    const config = parseImportConfig(await load('config'));
    const snapshot = await new ClickupClient(
      'test',
      fixtureFetch(await load('responses'))
    ).snapshot(config);
    const second = { ...config.lists[0], sourceListId: '124' };
    config.lists.push(second);
    snapshot.lists.unshift({
      ...snapshot.lists[0],
      mapping: second,
      source: { id: '124', name: 'Second' },
      view: { columns: { fields: [{ field: 'startDate' }] } },
      tasks: [],
    });
    expect(createReport(config, snapshot, true).layouts[0].sourceId).toBe('123');
    snapshot.lists[1].view = null;
    expect(createReport(config, snapshot, true).layouts[0]).toMatchObject({ sourceId: '124' });
  });
  it('validates strict mapping configuration and rejects duplicate/conflicting destinations', async () => {
    const config = await load('config');
    expect(() => parseImportConfig({ ...config, secret: 'no' })).toThrow('Invalid');
    expect(() =>
      parseImportConfig({ ...config, lists: [...config.lists, ...config.lists] })
    ).toThrow('Duplicate');
    expect(() =>
      parseImportConfig({
        ...config,
        lists: [
          config.lists[0],
          {
            ...config.lists[0],
            sourceListId: '456',
            project: { ...config.lists[0].project, name: 'different' },
          },
        ],
      })
    ).toThrow('Conflicting');
  });
  it('converts date-only values in Rome across DST, preserves decimal precision and sanitizes HTML', () => {
    const warn = vi.fn();
    expect(clickupDate(String(Date.parse('2026-07-01T23:30:00Z')), warn, 'date', true)).toBe(
      '2026-07-02'
    );
    expect(warn).toHaveBeenCalled();
    const field = { id: 'f', name: 'money', type: 'currency', value: '12345678901234.123456' };
    expect(fieldValue(field, fieldDefinition(field), warn)).toBe('12345678901234.123456');
    expect(() =>
      fieldValue({ ...field, value: '0.0000001' }, fieldDefinition(field), warn)
    ).toThrow('numeric(20,6)');
    expect(
      descriptionHtml({
        html_description: '<p>OK</p><script>bad</script><img src=x onerror=bad>',
      } as ClickupTask)
    ).toBe('<p>OK</p>');
    expect(markdownHtml('**bold**\n<script>bad</script>')).toContain('<strong>bold</strong>');
    expect(markdownHtml('[bad](javascript:alert(1))')).not.toContain('href="javascript:');
  });
  it('preserves numeric JSON lexemes before parsing amounts, formulas and ordering', async () => {
    const payload =
      '{"custom_fields":[{"id":"money","name":"Amount","type":"currency","value":12345678901234.123456},{"id":"formula","name":"Formula","type":"formula","value":{"value":0.123456}}],"orderindex":12345678901234.123456,"id":9007199254740993}';
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(payload));
    const task = await new ClickupClient('test', fetcher).get<ClickupTask>('/task/test');
    expect(task.id).toBe('9007199254740993');
    expect(task.orderindex).toBe('12345678901234.123456');
    const warn = vi.fn();
    expect(
      task.custom_fields?.map((field) => fieldValue(field, fieldDefinition(field), warn))
    ).toEqual(['12345678901234.123456', '0.123456']);
    expect(warn).not.toHaveBeenCalled();
  });
  it('handles 429/reset headers, depleted windows and 5xx with bounded retries over real local HTTP', async () => {
    let attempts = 0;
    const headers: string[] = [];
    const waits: number[] = [];
    const server = createServer((req, res) => {
      headers.push(req.headers.authorization ?? '');
      attempts++;
      if (attempts === 1) {
        res.writeHead(429, {
          'X-RateLimit-Reset': String(Math.ceil(Date.now() / 1000) + 1),
          'X-RateLimit-Remaining': '0',
        });
        res.end('{}');
        return;
      }
      if (attempts === 2) {
        res.writeHead(503);
        res.end('unavailable');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No port');
    try {
      const client = new ClickupClient(
        'fixture-token',
        fetch,
        async (ms) => {
          waits.push(ms);
        },
        `http://127.0.0.1:${address.port}`
      );
      expect(await client.get('/test')).toEqual({ ok: true });
      expect(attempts).toBe(3);
      expect(headers).toEqual(['fixture-token', 'fixture-token', 'fixture-token']);
      expect(waits.some((ms) => ms >= 1000)).toBe(true);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 429 }));
    await expect(new ClickupClient('test', fetcher, async () => {}).get('/fail')).rejects.toThrow(
      'retry limit'
    );
    expect(fetcher).toHaveBeenCalledTimes(6);
  });
  it('paginates tasks beyond 100 and comment history beyond 25 without silently accepting repeated cursors', async () => {
    const routes = await load('responses');
    const task = routes['/task/t1?include_markdown_description=true'];
    const batch = Array.from({ length: 100 }, (_, i) => ({
      ...task,
      id: `task-${i}`,
      attachments: [],
    }));
    routes[
      '/list/123/task?archived=false&include_closed=true&subtasks=true&include_markdown_description=true&page=0'
    ] = { tasks: batch, last_page: false };
    routes[
      '/list/123/task?archived=false&include_closed=true&subtasks=true&include_markdown_description=true&page=1'
    ] = { tasks: [], last_page: true };
    for (const item of batch) {
      routes[`/task/${item.id}?include_markdown_description=true`] = item;
      routes[`/task/${item.id}/comment`] = { comments: [] };
    }
    const comments = Array.from({ length: 25 }, (_, i) => ({
      id: `c${i}`,
      date: String(1000 - i),
      comment_text: 'Old',
    }));
    routes['/task/task-0/comment'] = { comments };
    routes['/task/task-0/comment?start=976&start_id=c24'] = {
      comments: [{ id: 'oldest', date: '1', comment_text: 'First' }],
    };
    const client = new ClickupClient('test', fixtureFetch(routes));
    const snapshot = await client.snapshot(parseImportConfig(await load('config')));
    expect(snapshot.lists[0].tasks).toHaveLength(101);
    expect(snapshot.lists[0].tasks[0].comments).toHaveLength(26);
    routes['/task/task-0/comment?start=976&start_id=c24'] = { comments };
    await expect(client.comments('task-0')).rejects.toThrow('did not advance');
  });
  it('never sends the API token to attachment downloads and rejects unsafe hosts/protocols/redirects', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('bytes'));
    const client = new ClickupClient('never-forward', fetcher);
    await client.download('https://attachments.clickup.com/file');
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty('headers');
    expect(fetcher.mock.calls[0][1]).toHaveProperty('redirect', 'error');
    for (const url of [
      'http://attachments.clickup.com/a',
      'https://localhost/a',
      'https://evil.example.com/a',
      'https://user:pass@attachments.clickup.com/a',
    ])
      await expect(client.download(url)).rejects.toThrow();
  });
  it('cancels unsuccessful response bodies instead of retaining unread streams', async () => {
    for (const isAttachment of [false, true]) {
      const cancel = vi.fn();
      const response = new Response(new ReadableStream({ cancel }), { status: 403 });
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
      const client = new ClickupClient('test', fetcher);
      await expect(
        isAttachment
          ? client.download('https://attachments.clickup.com/file')
          : client.get('/denied')
      ).rejects.toThrow('(403)');
      expect(cancel).toHaveBeenCalledOnce();
    }
  });
  it('sums large six-decimal values in the dry-run report without rounding', async () => {
    const config = parseImportConfig(await load('config'));
    const client = new ClickupClient('test', fixtureFetch(await load('responses')));
    const snapshot = await client.snapshot(config);
    for (const entry of snapshot.lists[0].tasks)
      entry.task.custom_fields = [
        { id: 'money', name: 'Amount', type: 'currency', value: '99999999999999.999999' },
      ];
    expect(createReport(config, snapshot, true).lists[0].numericTotals.money).toBe(
      '299999999999999.999997'
    );
  });
});
