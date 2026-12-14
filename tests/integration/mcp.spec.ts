import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { useApp } from './helpers/app.js';
import type { TaskDetail } from '../../src/services/task.service.js';

let uploadDirectory: string;
beforeAll(async () => {
  uploadDirectory = await mkdtemp(join(tmpdir(), 'panda-mcp-uploads-'));
  vi.stubEnv('ATTACHMENT_STORAGE', 'local');
  vi.stubEnv('ATTACHMENT_LOCAL_DIR', uploadDirectory);
});
afterAll(async () => {
  await rm(uploadDirectory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('stateless MCP over HTTP', () => {
  const app = useApp();
  const rpc = (method: string, params: Record<string, unknown> = {}) =>
    request(app.httpServer())
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method, params });
  async function call<T>(
    name: string,
    args: Record<string, unknown> = {},
    error = false
  ): Promise<T> {
    const response = await rpc('tools/call', { name, arguments: args }).expect(200);
    expect(response.body.result.isError === true).toBe(error);
    return JSON.parse(response.body.result.content[0].text) as T;
  }
  it('initializes without a session and advertises strict English tool schemas', async () => {
    const init = await rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    }).expect(200);
    expect(init.body.result.serverInfo.name).toBe('panda-tasker');
    expect(init.headers['mcp-session-id']).toBeUndefined();
    const tools = await rpc('tools/list').expect(200);
    expect(tools.body.result.tools).toHaveLength(19);
    for (const tool of tools.body.result.tools)
      expect(tool.inputSchema.additionalProperties).toBe(false);
    await request(app.httpServer())
      .post('/mcp')
      .set('Origin', 'https://untrusted.example')
      .send({})
      .expect(403);
    await request(app.httpServer()).get('/mcp').expect(405);
    await request(app.httpServer()).delete('/mcp').expect(405);
  });
  it('creates, returns and updates parentId using REST-equivalent hierarchy rules', async () => {
    const { list } = await app.workspace();
    const parent = await app.task(list.id, 'Parent');
    const child = await call<TaskDetail>('create_task', {
      listId: list.id,
      title: 'MCP subtask',
      parentId: parent.id,
    });
    expect(child.parentId).toBe(parent.id);
    const detail = await call<{ task: TaskDetail }>('get_task', { taskId: parent.id });
    expect(detail.task.subtaskCount).toBe(1);
    const result = await call<{ tasks: TaskDetail[] }>('query_tasks', { listId: list.id });
    expect(result.tasks.map((task) => task.parentId)).toEqual([null, parent.id]);
    const error = await call<{ errorCode: string }>(
      'update_task',
      { taskId: parent.id, changes: { parentId: child.id } },
      true
    );
    expect(error.errorCode).toBe('TASK_DEPTH_INVALID');
    expect(
      (await call<TaskDetail>('update_task', { taskId: child.id, changes: { parentId: null } }))
        .parentId
    ).toBeNull();
  });
  it('deletes a task and its subtasks through the shared service', async () => {
    const { list } = await app.workspace();
    const parent = await call<TaskDetail>('create_task', { listId: list.id, title: 'Parent' });
    const child = await call<TaskDetail>('create_task', {
      listId: list.id,
      title: 'Child',
      parentId: parent.id,
    });
    expect(await call('delete_task', { taskId: parent.id })).toEqual({ deleted: true });
    for (const taskId of [parent.id, child.id]) {
      const error = await call<{ errorCode: string }>('get_task', { taskId }, true);
      expect(error.errorCode).toBe('TASK_NOT_FOUND');
    }
  });
  it('resolves project and task codes in lookups, mutations, and task filters', async () => {
    const { project, list } = await app.workspace();
    const task = await app.task(list.id);
    await app.api.patch(`/projects/${project.id}`, { code: 'PTS' });
    expect(await call('list_lists', { projectId: project.code.toLowerCase() })).toMatchObject([
      { id: list.id },
    ]);
    expect(await call('get_task', { taskId: task.code.toLowerCase() })).toMatchObject({
      task: { id: task.id, code: 'PTS-1' },
      comments: [],
      attachments: [],
    });
    await call('add_comment', { taskId: 'pts-1', body: 'By code' });
    expect(await call('get_task', { taskId: task.id })).toMatchObject({
      comments: [expect.objectContaining({ body: 'By code' })],
    });
    expect(
      await call('query_tasks', { listId: list.id, query: { search: task.code } })
    ).toMatchObject({
      total: 1,
      tasks: [{ id: task.id, code: 'PTS-1' }],
    });
  });
  it('persists tools through the same domain services, totals and actor origin', async () => {
    const { project, list } = await app.workspace();
    const second = await app.list(project.id, 'Second');
    const field = await app.field(project.id, 'amount', 'currency');
    const tag = await app.tag(project.id, 'MCP');
    expect(await call<unknown[]>('list_projects')).toHaveLength(1);
    expect(await call<unknown[]>('list_lists', { projectId: project.id })).toHaveLength(2);
    expect(await call<unknown[]>('list_statuses', { listId: list.id })).toHaveLength(2);
    expect(await call<unknown[]>('list_tags', { projectId: project.id })).toHaveLength(1);
    expect(await call<unknown[]>('list_fields', { projectId: project.id })).toHaveLength(1);
    const task = await call<TaskDetail>('create_task', {
      listId: list.id,
      title: 'MCP task',
      tagIds: [tag.id],
      description: '<p>Safe</p><script>bad()</script>',
      values: { [field.id]: '0.10' },
    });
    expect((await app.api.get<TaskDetail>(`/tasks/${task.id}`)).description).toBe('<p>Safe</p>');
    await call('update_task', {
      taskId: task.id,
      changes: { title: 'Updated', dueDate: '2026-10-30', values: { [field.id]: '0.20' } },
    });
    await call('change_task_tags', { taskId: task.id, change: { remove: [tag.id] } });
    await call('add_comment', { taskId: task.id, body: '<p>Comment</p>' });
    const detail = await call<{
      task: TaskDetail;
      comments: { author: string }[];
      activity: { origin: string }[];
      attachments: unknown[];
    }>('get_task', { taskId: task.id });
    expect(detail.task.title).toBe('Updated');
    expect(detail.comments[0].author).toBe(process.env.LOCAL_USER_NAME ?? 'Local user');
    expect(detail.activity.every((item) => item.origin === 'mcp')).toBe(true);
    const query = await call<{ totalCount: number; totals: unknown }>('query_tasks', {
      listId: list.id,
      query: { search: 'Updated', fieldFilters: [{ fieldId: field.id, op: 'gte', value: '0.1' }] },
    });
    expect(query).toMatchObject({ total: 1, aggregates: expect.any(Object) });
    const copy = await call<TaskDetail>('duplicate_task', { taskId: task.id });
    await call('bulk_status', { taskIds: [task.id, copy.id], statusId: list.statuses[1].id });
    await call('move_task', {
      taskId: copy.id,
      destination: { listId: second.id, statusId: second.statuses[0].id },
    });
    await call('archive_task', { taskId: task.id, archived: true });
    expect((await app.api.get<TaskDetail>(`/tasks/${task.id}`)).archivedAt).not.toBeNull();
    await call('archive_task', { taskId: task.id, archived: false });
  });
  it('uploads task attachments through the shared storage service and records MCP activity', async () => {
    const { list } = await app.workspace();
    const task = await app.task(list.id);
    // The encoded payload intentionally exceeds the normal 2 MiB JSON request limit.
    const bytes = Buffer.alloc(1_600_000, 0x61);
    const uploaded = await call<{
      id: string;
      taskId: string;
      originalName: string;
      mimeType: string;
      sizeBytes: string;
    }>('upload_task_attachment', {
      taskId: task.id,
      name: 'screenshot.png',
      mimeType: 'image/png',
      contentBase64: bytes.toString('base64'),
    });
    expect(uploaded).toMatchObject({
      taskId: task.id,
      originalName: 'screenshot.png',
      mimeType: 'image/png',
      sizeBytes: String(bytes.length),
    });
    const detail = await call<{
      attachments: { id: string }[];
      activity: { type: string; origin: string }[];
    }>('get_task', { taskId: task.id });
    expect(detail.attachments.map((attachment) => attachment.id)).toEqual([uploaded.id]);
    expect(detail.activity).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'attachment_added', origin: 'mcp' })])
    );
    const downloaded = await request(app.httpServer())
      .get(`/api/attachments/${uploaded.id}/download`)
      .expect(200);
    expect(downloaded.body).toEqual(bytes);
    await app.api.delete(`/attachments/${uploaded.id}`);
    // The 1.6 MB upload and byte-for-byte download exceed the default timeout on CI runners.
  }, 30_000);

  it('rejects noncanonical base64, unsafe filenames and oversized MCP uploads', async () => {
    const { list } = await app.workspace();
    const task = await app.task(list.id);
    const base = { taskId: task.id, name: 'example.png', mimeType: 'image/png' };
    expect(
      await call<{ errorCode: string }>(
        'upload_task_attachment',
        { ...base, contentBase64: 'AAAA====' },
        true
      )
    ).toMatchObject({ errorCode: 'VALIDATION_FAILED' });
    expect(
      await call<{ errorCode: string }>(
        'upload_task_attachment',
        { ...base, name: '../unsafe.png', contentBase64: 'YQ==' },
        true
      )
    ).toMatchObject({ errorCode: 'VALIDATION_FAILED' });
    vi.stubEnv('ATTACHMENT_MAX_BYTES', '3');
    try {
      expect(
        await call<{ errorCode: string }>(
          'upload_task_attachment',
          { ...base, contentBase64: Buffer.from('large').toString('base64') },
          true
        )
      ).toMatchObject({ errorCode: 'ATTACHMENT_TOO_LARGE' });
    } finally {
      vi.stubEnv('ATTACHMENT_MAX_BYTES', '20971520');
    }
    const detail = await call<{ attachments: unknown[] }>('get_task', { taskId: task.id });
    expect(detail.attachments).toEqual([]);
  });

  it('rejects extra properties, invalid nested input and cross-project/list references', async () => {
    const { list } = await app.workspace();
    const other = await app.workspace();
    const tag = await app.tag(other.project.id, 'Foreign');
    const field = await app.field(other.project.id, 'foreign');
    for (const args of [
      { listId: list.id, title: 'Extra', bogus: true },
      { listId: list.id, title: 'Tag', tagIds: [tag.id] },
      { listId: list.id, title: 'Field', values: { [field.id]: '1' } },
      { listId: list.id, title: 'Status', statusId: other.list.statuses[0].id },
    ])
      await call('create_task', args, true);
    const task = await app.task(list.id);
    expect(
      await call('update_task', { taskId: task.id, changes: { title: 'A', extra: true } }, true)
    ).toMatchObject({ errorCode: 'VALIDATION_FAILED' });
    await call('update_task', { taskId: task.id, changes: { dueDate: '2026-02-30' } }, true);
    await call(
      'move_task',
      {
        taskId: task.id,
        destination: { listId: other.list.id, statusId: list.statuses[0].id },
      },
      true
    );
    await call('bulk_status', { taskIds: [task.id] }, true);
    await call(
      'query_tasks',
      { listId: list.id, query: { sort: [{ column: 'constructor', direction: 'asc' }] } },
      true
    );
    expect((await app.query(list.id)).tasks).toHaveLength(1);
  });
});
