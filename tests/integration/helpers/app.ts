import 'reflect-metadata';
import type { Server } from 'node:http';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import { configureApp } from '../../../src/workloads/configure-app.js';
import { assertTestDatabase, testDatabaseName } from '../../setup/test-database.js';
import type { ProjectResponse } from '../../../src/services/project.service.js';
import type { ListResponse } from '../../../src/services/list.service.js';
import type { FieldResponse } from '../../../src/services/custom-field.service.js';
import type { TaskDetail } from '../../../src/services/task.service.js';
import type { TaskQueryResult } from '../../../src/services/task-query.service.js';
import type { TagResponse } from '../../../src/services/tag.service.js';

export function useApp() {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    process.env.POSTGRES_DB = testDatabaseName();
    const { AppModule } = await import('../../../src/modules/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
    assertTestDatabase(dataSource);
    const [row]: { current_database: string }[] = await dataSource.query(
      'SELECT current_database()'
    );
    expect(row.current_database).toBe(testDatabaseName());
  });

  beforeEach(async () => {
    assertTestDatabase(dataSource);
    const tables: { tablename: string }[] = await dataSource.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'migrations'"
    );
    const names = tables.map(({ tablename }) => `"public"."${tablename.replaceAll('"', '""')}"`);
    if (names.length)
      await dataSource.query(`TRUNCATE ${names.join(', ')} RESTART IDENTITY CASCADE`);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const api = {
    async get<T>(path: string): Promise<T> {
      const response = await request(app.getHttpServer()).get(`/api${path}`).expect(200);
      return response.body as T;
    },
    async post<T>(path: string, body: Record<string, unknown> = {}, status = 201): Promise<T> {
      const response = await request(app.getHttpServer())
        .post(`/api${path}`)
        .send(body)
        .expect(status);
      return response.body as T;
    },
    async patch<T>(path: string, body: Record<string, unknown>): Promise<T> {
      const response = await request(app.getHttpServer())
        .patch(`/api${path}`)
        .send(body)
        .expect(200);
      return response.body as T;
    },
    async delete(path: string): Promise<void> {
      await request(app.getHttpServer()).delete(`/api${path}`).expect(204);
    },
    async error(
      method: 'post' | 'patch' | 'delete',
      path: string,
      body: Record<string, unknown>,
      errorCode: string,
      status = 400
    ) {
      const response = await request(app.getHttpServer())
        [method](`/api${path}`)
        .send(body)
        .expect(status);
      expect(response.body).toMatchObject({
        statusCode: status,
        errorCode,
        message: expect.any(String),
      });
      return response.body as { details: Record<string, unknown> };
    },
  };
  const project = (name = 'Project') => api.post<ProjectResponse>('/projects', { name });
  const list = (projectId: string, name = 'List') =>
    api.post<ListResponse>('/lists', { projectId, name });
  const field = (
    projectId: string,
    key: string,
    type = 'number',
    extra: Record<string, unknown> = {}
  ) => api.post<FieldResponse>(`/projects/${projectId}/fields`, { name: key, key, type, ...extra });
  const task = (listId: string, title = 'Task', extra: Record<string, unknown> = {}) =>
    api.post<TaskDetail>('/tasks', { listId, title, ...extra });
  const tag = (projectId: string, name: string) =>
    api.post<TagResponse>(`/projects/${projectId}/tags`, { name });
  const query = (listId: string, body: Record<string, unknown> = {}) =>
    api.post<TaskQueryResult>(`/lists/${listId}/tasks/query`, body, 200);
  const workspace = async () => {
    const p = await project();
    return { project: p, list: await list(p.id) };
  };
  return {
    api,
    project,
    list,
    field,
    task,
    tag,
    query,
    workspace,
    dataSource: () => dataSource,
    httpServer: () => app.getHttpServer<Server>(),
    application: () => app,
  };
}
