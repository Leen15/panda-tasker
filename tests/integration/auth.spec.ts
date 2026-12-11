import { createServer, type Server } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { useApp } from './helpers/app.js';
import { User } from '../../src/models/user.entity.js';
import { ProjectService } from '../../src/services/project.service.js';
import type { TaskDetail } from '../../src/services/task.service.js';

describe('Proxy JWT authentication protects REST and MCP', () => {
  let jwks: Server;
  let key: CryptoKey;
  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    key = pair.privateKey;
    const publicKey = { ...(await exportJWK(pair.publicKey)), kid: 'integration', alg: 'ES256' };
    jwks = createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ keys: [publicKey] }));
    });
    await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));
    const address = jwks.address();
    if (!address || typeof address === 'string') throw new Error('No JWKS port');
    vi.stubEnv('AUTH_MODE', 'oauth');
    vi.stubEnv('AUTH_PROXY_JWT_HEADER', 'X-Tasker-Identity');
    vi.stubEnv('AUTH_PROXY_JWT_ALGORITHMS', 'ES256');
    vi.stubEnv('AUTH_LOGOUT_URL', 'https://auth.example.com/logout');
    vi.stubEnv('ADMIN_EMAILS', 'luca@example.com');
    vi.stubEnv('AUTH_PROXY_JWKS_URL', `http://127.0.0.1:${address.port}/jwks`);
    vi.stubEnv('AUTH_PROXY_JWT_ISSUER', 'tasks.example.com');
    vi.stubEnv('AUTH_PROXY_JWT_AUDIENCE', 'tasks.example.com');
    vi.stubEnv('AUTH_ALLOWED_EMAILS', 'luca@example.com,second@example.com');
  });
  const app = useApp();
  afterAll(async () => {
    vi.unstubAllEnvs();
    jwks?.closeAllConnections();
    await new Promise<void>((resolve) => jwks.close(() => resolve()));
  });
  const token = (email = 'luca@example.com', name = 'Display name') =>
    new SignJWT({ email, name })
      .setProtectedHeader({ alg: 'ES256', kid: 'integration' })
      .setIssuer('tasks.example.com')
      .setAudience('tasks.example.com')
      .setSubject(email)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
  it('keeps health public while rejecting forged claim headers, Bearer tokens and missing assertions', async () => {
    await request(app.httpServer()).get('/api/health').expect(200);
    for (const path of [
      '/api/projects',
      '/api/context',
      '/api/tasks/search?q=private',
      '/api/attachments/00000000-0000-4000-a000-000000000000/download',
    ]) {
      const response = await request(app.httpServer())
        .get(path)
        .set('X-User-Email', 'luca@example.com')
        .set('Authorization', `Bearer ${await token()}`)
        .expect(401);
      expect(response.body.errorCode).toBe('AUTH_REQUIRED');
    }
    await request(app.httpServer())
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      .expect(401);
    await request(app.httpServer()).get('/mcp').expect(401);
    await request(app.httpServer())
      .get('/api/projects')
      .set('X-Tasker-Identity', await token('denied@example.com'))
      .expect(401);
  });
  it('uses the configured case-insensitive header and rejects duplicates', async () => {
    const jwt = await token();
    const http = request(app.httpServer());
    await http.get('/api/context').set('X-Gateway-Identity', jwt).expect(401);
    const accepted = await http
      .get('/api/context')
      .set('x-tAsKeR-iDeNtItY', jwt)
      .set('constructor', 'unrelated header')
      .expect(200);
    expect(accepted.body).toMatchObject({
      email: 'luca@example.com',
      isAdmin: true,
      logoutUrl: 'https://auth.example.com/logout',
    });
    const denied = await http
      .get('/api/context')
      .set({ 'X-Tasker-Identity': [jwt, jwt] })
      .expect(401);
    expect(denied.body.errorCode).toBe('AUTH_INVALID');
  });
  it('uses verified email for REST/MCP comments and activity, enforcing ownership', async () => {
    const jwt = await token();
    const post = async <T>(path: string, body: Record<string, unknown>) =>
      (
        await request(app.httpServer())
          .post(`/api${path}`)
          .set('X-Tasker-Identity', jwt)
          .send(body)
          .expect(201)
      ).body as T;
    const project = await post<{ id: string }>('/projects', { name: 'Authenticated project' });
    const list = await post<{ id: string }>('/lists', {
      projectId: project.id,
      name: 'Authenticated list',
    });
    const task = await post<TaskDetail>('/tasks', { listId: list.id, title: 'Authenticated task' });
    const comment = await post<{ id: string; author: string }>(`/tasks/${task.id}/comments`, {
      body: '<p>REST</p>',
    });
    expect(comment.author).toBe('luca@example.com');
    await request(app.httpServer())
      .get('/api/context')
      .set('X-Tasker-Identity', await token('second@example.com'))
      .expect(200);
    const [{ id: secondId }]: { id: string }[] = await app
      .dataSource()
      .query("SELECT id FROM users WHERE email = 'second@example.com'");
    await app
      .dataSource()
      .query('INSERT INTO project_members(project_id, user_id) VALUES ($1, $2)', [
        project.id,
        secondId,
      ]);
    await request(app.httpServer())
      .patch(`/api/comments/${comment.id}`)
      .set('X-Tasker-Identity', await token('second@example.com'))
      .send({ body: '<p>Not mine</p>' })
      .expect(403);
    const mcp = await request(app.httpServer())
      .post('/mcp')
      .set('X-Tasker-Identity', jwt)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'add_comment', arguments: { taskId: task.id, body: '<p>MCP</p>' } },
      })
      .expect(200);
    expect(JSON.parse(mcp.body.result.content[0].text).author).toBe('luca@example.com');
    const activity = await request(app.httpServer())
      .get(`/api/tasks/${task.id}/activity`)
      .set('X-Tasker-Identity', jwt)
      .expect(200);
    expect(activity.body[0]).toMatchObject({ actor: 'luca@example.com', origin: 'user' });
  });
  it('upserts names and last login, bootstraps admins, leaves new users without memberships and blocks inactive identities', async () => {
    const http = request(app.httpServer());
    const first = await http
      .get('/api/context')
      .set('X-Tasker-Identity', await token('second@example.com', 'First name'))
      .expect(200);
    expect(first.body.isAdmin).toBe(false);
    const projects = await http
      .get('/api/projects')
      .set('X-Tasker-Identity', await token('second@example.com', 'Updated name'))
      .expect(200);
    expect(projects.body).toEqual([]);
    const users = await app.dataSource().manager.find(User);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      name: 'Updated name',
      isAdmin: false,
      isActive: true,
      lastLoginAt: expect.any(Date),
    });
    expect(await app.dataSource().query('SELECT * FROM project_members')).toEqual([]);
    const admin = await http
      .get('/api/context')
      .set('X-Tasker-Identity', await token())
      .expect(200);
    expect(admin.body.isAdmin).toBe(true);
    await app.dataSource().manager.update(User, { id: users[0].id }, { isActive: false });
    const inactive = await http
      .get('/api/projects')
      .set('X-Tasker-Identity', await token('second@example.com'))
      .expect(403);
    expect(inactive.body.errorCode).toBe('USER_INACTIVE');
    await expect(app.application().get(ProjectService).list()).rejects.toMatchObject({
      errorCode: 'AUTH_REQUIRED',
    });
  });
  it('scopes signed attachment downloads and grants access only after an administrator persists membership', async () => {
    const adminJwt = await token(),
      memberJwt = await token('second@example.com');
    const http = request(app.httpServer());
    const create = async (path: string, body: Record<string, unknown>) =>
      (await http.post(`/api${path}`).set('X-Tasker-Identity', adminJwt).send(body).expect(201))
        .body as { id: string };
    const project = await create('/projects', { name: 'Private files' });
    const list = await create('/lists', { projectId: project.id, name: 'Private list' });
    const task = await create('/tasks', { listId: list.id, title: 'Private task' });
    const uploaded = await http
      .post(`/api/tasks/${task.id}/attachments?name=private.txt&mimeType=text%2Fplain`)
      .set('X-Tasker-Identity', adminJwt)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('private bytes'))
      .expect(201);
    const path = `/api/attachments/${uploaded.body.id}/download`;
    const denied = await http.get(path).set('X-Tasker-Identity', memberJwt).expect(404);
    expect(denied.body.errorCode).toBe('ATTACHMENT_NOT_FOUND');
    const member = await app
      .dataSource()
      .manager.findOneByOrFail(User, { email: 'second@example.com' });
    await http
      .put(`/api/users/${member.id}/memberships`)
      .set('X-Tasker-Identity', adminJwt)
      .send({ projectIds: [project.id] })
      .expect(200);
    for (const jwt of [adminJwt, memberJwt]) {
      const download = await http.get(path).set('X-Tasker-Identity', jwt).expect(200);
      expect(download.headers['content-disposition']).toContain('private.txt');
      expect(download.body).toEqual(Buffer.from('private bytes'));
    }
    await http.get('/api/users').set('X-Tasker-Identity', memberJwt).expect(403);
  });

  it('searches only the current member’s projects and honors access revocation', async () => {
    const adminJwt = await token();
    const memberJwt = await token('second@example.com');
    const http = request(app.httpServer());
    const create = async (path: string, body: Record<string, unknown>) =>
      (await http.post(`/api${path}`).set('X-Tasker-Identity', adminJwt).send(body).expect(201))
        .body as { id: string };
    const visible = await create('/projects', { name: 'Visible project' });
    const visibleList = await create('/lists', { projectId: visible.id, name: 'Visible list' });
    const task = await create('/tasks', {
      listId: visibleList.id,
      title: 'Search permission visible',
    });
    const hidden = await create('/projects', { name: 'Hidden project' });
    const hiddenList = await create('/lists', { projectId: hidden.id, name: 'Hidden list' });
    const hiddenTask = await create('/tasks', { listId: hiddenList.id, title: 'Search hidden' });
    await create(`/tasks/${hiddenTask.id}/comments`, { body: '<p>Permission is private.</p>' });
    const path = '/api/tasks/search?q=permission';
    const member = await http.get('/api/context').set('X-Tasker-Identity', memberJwt).expect(200);
    const setMemberships = (projectIds: string[]) =>
      http
        .put(`/api/users/${member.body.userId}/memberships`)
        .set('X-Tasker-Identity', adminJwt)
        .send({ projectIds })
        .expect(200);
    await setMemberships([visible.id]);
    const visibleResults = await http.get(path).set('X-Tasker-Identity', memberJwt).expect(200);
    expect(visibleResults.body.results.map((result: { id: string }) => result.id)).toEqual([
      task.id,
    ]);
    const adminResults = await http.get(path).set('X-Tasker-Identity', adminJwt).expect(200);
    expect(adminResults.body.results.map((result: { id: string }) => result.id)).toEqual([
      task.id,
      hiddenTask.id,
    ]);
    await setMemberships([]);
    const revoked = await http.get(path).set('X-Tasker-Identity', memberJwt).expect(200);
    expect(revoked.body.results).toEqual([]);
  });
});
