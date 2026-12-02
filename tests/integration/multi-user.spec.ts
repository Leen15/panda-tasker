import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { useApp } from './helpers/app.js';
import { User } from '../../src/models/user.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { actorContext, type Actor } from '../../src/utils/actor.js';
import { ActivityOrigin } from '../../src/models/task-activity.entity.js';
import { ProjectService } from '../../src/services/project.service.js';
import { ListService } from '../../src/services/list.service.js';
import { TaskService } from '../../src/services/task.service.js';
import { TaskQueryService } from '../../src/services/task-query.service.js';
import { TagService } from '../../src/services/tag.service.js';
import { CustomFieldService } from '../../src/services/custom-field.service.js';
import { CommentService } from '../../src/services/comment.service.js';
import { AttachmentService } from '../../src/services/attachment.service.js';
import { ActivityService } from '../../src/services/activity.service.js';
import { UserService } from '../../src/services/user.service.js';
import { AssigneeService } from '../../src/services/assignee.service.js';
import { McpService } from '../../src/services/mcp.service.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const app = useApp();
const actor = (user: User): Actor => ({
  name: user.email,
  userId: user.id,
  origin: ActivityOrigin.USER,
});
async function fixture() {
  const { project, list } = await app.workspace();
  const task = await app.task(list.id);
  const tag = await app.tag(project.id, 'Scoped tag');
  const field = await app.field(project.id, 'scoped_field');
  const db = app.dataSource().manager;
  const member = await db.save(User, { email: 'member@example.com', name: 'Member' });
  const outsider = await db.save(User, { email: 'outsider@example.com', name: 'Outsider' });
  const admin = await db.save(User, { email: 'admin@example.com', name: 'Admin', isAdmin: true });
  await db.insert(ProjectMember, { projectId: project.id, userId: member.id });
  const services = app.application();
  const comments = services.get(CommentService);
  const attachments = services.get(AttachmentService);
  const comment = await comments.create(task.id, '<p>Scoped</p>', actor(member));
  const attachment = await attachments.upload(
    task.id,
    { name: 'scoped.txt', mimeType: 'text/plain' },
    Readable.from([Buffer.from('private')]),
    actor(member)
  );
  return {
    project,
    list,
    task,
    tag,
    field,
    member,
    outsider,
    admin,
    comment,
    attachment,
    services,
    comments,
    attachments,
  };
}

describe('M6 service authorization (no controller guard bypass)', () => {
  it('distinguishes explicit membership from effective access in REST without exposing outsiders', async () => {
    const f = await fixture();
    const inactive = await app.dataSource().manager.save(User, {
      email: 'inactive@example.com',
      name: 'Inactive',
      isActive: false,
      isAdmin: true,
    });
    const path = `/api/projects/${f.project.id}/members`;
    const response = await request(app.httpServer()).get(path).expect(200);
    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: f.member.id, isMember: true, hasAccess: true }),
        expect.objectContaining({ id: f.admin.id, isMember: false, hasAccess: true }),
      ])
    );
    expect(response.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: f.outsider.id })])
    );
    expect(response.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: inactive.id })])
    );
    const users = f.services.get(UserService);
    await actorContext.run(actor(f.member), async () => {
      expect(await users.members(f.project.id)).toEqual(response.body);
      await expect(users.list()).rejects.toMatchObject({ errorCode: 'ADMIN_REQUIRED' });
    });
    await actorContext.run(actor(f.outsider), async () => {
      await expect(users.members(f.project.id)).rejects.toMatchObject({
        response: { statusCode: 404 },
      });
    });
    await app
      .dataSource()
      .manager.insert(ProjectMember, { projectId: f.project.id, userId: f.admin.id });
    const explicitAdmin = await request(app.httpServer()).get(path).expect(200);
    expect(explicitAdmin.body).toContainEqual(
      expect.objectContaining({ id: f.admin.id, isMember: true, hasAccess: true })
    );
    const other = await app.project('Other membership');
    for (const projectIds of [[other.id, f.project.id], [other.id]]) {
      await request(app.httpServer())
        .put(`/api/users/${f.outsider.id}/memberships`)
        .send({ projectIds })
        .expect(200);
      const members = await request(app.httpServer()).get(path).expect(200);
      expect(members.body.some((u: { id: string }) => u.id === f.outsider.id)).toBe(
        projectIds.includes(f.project.id)
      );
      expect(
        await app
          .dataSource()
          .manager.existsBy(ProjectMember, { projectId: other.id, userId: f.outsider.id })
      ).toBe(true);
    }
  });
  it('returns 404 for every project-scoped service entry, including mutations and downloads', async () => {
    const f = await fixture();
    const projects = f.services.get(ProjectService),
      lists = f.services.get(ListService),
      tasks = f.services.get(TaskService),
      queries = f.services.get(TaskQueryService),
      tags = f.services.get(TagService),
      fields = f.services.get(CustomFieldService),
      activity = f.services.get(ActivityService),
      users = f.services.get(UserService),
      assignees = f.services.get(AssigneeService);
    const a = actor(f.outsider),
      manager = app.dataSource().manager;
    const calls: [string, () => Promise<unknown>][] = [
      ['project detail', () => projects.get(f.project.id)],
      ['project update', () => projects.update(f.project.id, { name: 'Forbidden' })],
      ['project archive', () => projects.setArchived(f.project.id, true)],
      ['list enumeration', () => lists.listByProject(f.project.id)],
      ['list detail', () => lists.get(f.list.id)],
      ['list create', () => lists.create({ projectId: f.project.id, name: 'Forbidden' })],
      ['list update', () => lists.update(f.list.id, { name: 'Forbidden' })],
      ['list archive', () => lists.setArchived(f.list.id, true)],
      ['list move', () => lists.move(f.list.id, {})],
      ['status read', () => lists.findStatusOrFail(f.list.statuses[0].id)],
      ['status create', () => lists.createStatus(f.list.id, { name: 'Forbidden' })],
      ['status update', () => lists.updateStatus(f.list.statuses[0].id, { name: 'Forbidden' })],
      ['status delete', () => lists.deleteStatus(f.list.statuses[0].id, f.list.statuses[1].id, a)],
      ['status validation', () => lists.statusInList(f.list.id, f.list.statuses[0].id, manager)],
      ['column update', () => lists.updateColumn(f.list.id, f.list.columns[0].id, { width: 300 })],
      ['task detail', () => tasks.get(f.task.id)],
      ['task query', () => queries.query(f.list.id, {})],
      ['task rows', () => queries.rowsByIds(f.project.id, [f.task.id])],
      ['task create', () => tasks.create({ listId: f.list.id, title: 'Forbidden' }, a)],
      ['task update', () => tasks.update(f.task.id, { title: 'Forbidden' }, a)],
      ['task tags', () => tasks.changeTags(f.task.id, { add: [f.tag.id] }, a)],
      ['task move', () => tasks.move(f.task.id, {}, a)],
      ['task duplicate', () => tasks.duplicate(f.task.id, {}, a)],
      ['task archive', () => tasks.setArchived(f.task.id, true, a)],
      ['task delete', () => tasks.delete(f.task.id)],
      ...(
        [
          'set_status',
          'add_tags',
          'remove_tags',
          'add_assignees',
          'remove_assignees',
          'archive',
          'unarchive',
          'duplicate',
          'delete',
        ] as const
      ).map(
        (type) =>
          [
            `bulk ${type}`,
            () =>
              tasks.bulk(
                [f.task.id],
                type === 'set_status'
                  ? { type, statusId: f.list.statuses[1].id }
                  : type === 'add_tags' || type === 'remove_tags'
                    ? { type, tagIds: [f.tag.id] }
                    : type === 'add_assignees' || type === 'remove_assignees'
                      ? { type, assigneeIds: [f.member.id] }
                      : { type },
                a
              ),
          ] as [string, () => Promise<unknown>]
      ),
      ['comments list', () => f.comments.list(f.task.id)],
      ['comments create', () => f.comments.create(f.task.id, '<p>Forbidden</p>', a)],
      ['comments update', () => f.comments.update(f.comment.id, '<p>Forbidden</p>', a)],
      ['comments delete', () => f.comments.delete(f.comment.id, a)],
      ['attachment list', () => f.attachments.list(f.task.id)],
      [
        'attachment upload',
        () =>
          f.attachments.upload(
            f.task.id,
            { name: 'forbidden.txt', mimeType: 'text/plain' },
            Readable.from([Buffer.from('x')]),
            a
          ),
      ],
      ['attachment download', () => f.attachments.download(f.attachment.id)],
      ['attachment delete', () => f.attachments.delete(f.attachment.id, a)],
      ['tags list', () => tags.list(f.project.id)],
      ['tags create', () => tags.findOrCreate(f.project.id, { name: 'Forbidden' })],
      ['tags update', () => tags.update(f.tag.id, { name: 'Forbidden' })],
      ['tags delete', () => tags.delete(f.tag.id)],
      ['tags validation', () => tags.assertInProject(f.project.id, [f.tag.id], manager)],
      ['fields list', () => fields.list(f.project.id)],
      ['fields raw', () => fields.projectFields(f.project.id)],
      ['fields read', () => fields.findOrFail(f.field.id)],
      ['fields update', () => fields.update(f.field.id, { name: 'Forbidden' })],
      ['fields archive', () => fields.setArchived(f.field.id, true)],
      ['fields delete', () => fields.delete(f.field.id)],
      [
        'fields values',
        () => fields.writeValues(manager, f.project.id, f.task.id, { [f.field.id]: '7' }),
      ],
      ['activity list', () => activity.listForTask(f.task.id)],
      ['members list', () => users.members(f.project.id)],
      ['assignees change', () => assignees.change(f.task.id, { set: [f.outsider.id] }, a)],
    ];
    for (const [name, call] of calls)
      await expect(actorContext.run(a, call), name).rejects.toMatchObject({
        response: { statusCode: 404 },
      });
    expect(await actorContext.run(a, () => projects.list(true))).toEqual([]);
    expect((await tasks.get(f.task.id)).title).toBe('Task');
  });
  it('lets members use all domain services and admins see every project, protecting project administration', async () => {
    const f = await fixture();
    const projects = f.services.get(ProjectService),
      lists = f.services.get(ListService),
      tasks = f.services.get(TaskService),
      queries = f.services.get(TaskQueryService),
      tags = f.services.get(TagService),
      fields = f.services.get(CustomFieldService),
      activity = f.services.get(ActivityService);
    for (const user of [f.member, f.admin])
      await actorContext.run(actor(user), async () => {
        expect((await projects.list()).map((p) => p.id)).toContain(f.project.id);
        expect((await lists.get(f.list.id)).id).toBe(f.list.id);
        expect((await queries.query(f.list.id, {})).total).toBe(1);
        expect((await tasks.update(f.task.id, { title: user.name }, actor(user))).title).toBe(
          user.name
        );
        expect(
          (
            await tasks.bulk(
              [f.task.id],
              { type: 'set_status', statusId: f.list.statuses[0].id },
              actor(user)
            )
          ).tasks
        ).toHaveLength(1);
        expect(await f.comments.list(f.task.id)).toHaveLength(1);
        const download = await f.attachments.download(f.attachment.id);
        download.stream.destroy();
        expect(await tags.list(f.project.id)).toHaveLength(1);
        expect(await fields.list(f.project.id)).toHaveLength(1);
        expect((await activity.listForTask(f.task.id)).length).toBeGreaterThan(0);
      });
    await expect(
      actorContext.run(actor(f.member), () => projects.setArchived(f.project.id, true))
    ).rejects.toMatchObject({ errorCode: 'ADMIN_REQUIRED' });
    await expect(
      actorContext.run(actor(f.member), () =>
        f.services.get(UserService).setMemberships(f.member.id, [])
      )
    ).rejects.toMatchObject({ errorCode: 'ADMIN_REQUIRED' });
    await actorContext.run(actor(f.admin), () => projects.setArchived(f.project.id, true));
    expect((await projects.get(f.project.id)).archivedAt).not.toBeNull();
  });
  it('validates assignees, preserves unrelated users in bulk, filters totals and records changes atomically', async () => {
    const f = await fixture(),
      tasks = f.services.get(TaskService),
      query = f.services.get(TaskQueryService),
      assignees = f.services.get(AssigneeService);
    const a = actor(f.member);
    await actorContext.run(a, async () => {
      await expect(assignees.change(f.task.id, { set: [f.outsider.id] }, a)).rejects.toMatchObject({
        errorCode: 'ASSIGNEE_NOT_IN_PROJECT',
      });
      await tasks.update(
        f.task.id,
        { assigneeIds: [f.member.id, f.admin.id], values: { [f.field.id]: '0.3' } },
        a
      );
      expect((await query.query(f.list.id, { assignedToMe: true })).total).toBe(1);
      expect((await query.query(f.list.id, { assigneeIds: [f.outsider.id] })).total).toBe(0);
      await tasks.bulk([f.task.id], { type: 'remove_assignees', assigneeIds: [f.admin.id] }, a);
      expect((await tasks.get(f.task.id)).assigneeIds).toEqual([f.member.id]);
      expect((await tasks.duplicate(f.task.id, {}, a)).assigneeIds).toEqual([f.member.id]);
      const history = await f.services.get(ActivityService).listForTask(f.task.id);
      expect(history.filter((h) => h.type === 'assignees_changed')).toHaveLength(3);
    });
    await actorContext.run(actor(f.admin), () =>
      f.services.get(UserService).setMemberships(f.member.id, [])
    );
    expect((await tasks.get(f.task.id)).assigneeIds).toEqual([]);
  });
  it('protects the last active administrator, including simultaneous changes, and rejects inactive actors', async () => {
    const f = await fixture(),
      users = f.services.get(UserService);
    const local = await app
      .dataSource()
      .manager.findOneByOrFail(User, { email: 'local@localhost' });
    await actorContext.run(actor(f.admin), () => users.update(local.id, { isAdmin: false }));
    for (const changes of [{ isAdmin: false }, { isActive: false }])
      await expect(
        actorContext.run(actor(f.admin), () => users.update(f.admin.id, changes))
      ).rejects.toMatchObject({ errorCode: 'LAST_ADMIN' });
    await app.dataSource().manager.update(User, { id: f.outsider.id }, { isAdmin: true });
    const outcomes = await actorContext.run(actor(f.admin), () =>
      Promise.allSettled([
        users.update(f.admin.id, { isAdmin: false }),
        users.update(f.outsider.id, { isAdmin: false }),
      ])
    );
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await app.dataSource().manager.update(User, { id: f.member.id }, { isActive: false });
    await expect(
      actorContext.run(actor(f.member), () => f.services.get(ProjectService).list())
    ).rejects.toMatchObject({ errorCode: 'USER_INACTIVE' });
  });
  it('scopes MCP tools with their own authenticated context, including read, write, bulk and member tools', async () => {
    const f = await fixture();
    for (const user of [f.outsider, f.member, f.admin]) {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const server = f.services.get(McpService).createServer(actor(user));
      await server.connect(serverTransport);
      const client = new Client({ name: 'm6-tests', version: '1' });
      await client.connect(clientTransport);
      try {
        const checks = [
          ['list_lists', { projectId: f.project.id }],
          ['list_statuses', { listId: f.list.id }],
          ['list_tags', { projectId: f.project.id }],
          ['list_fields', { projectId: f.project.id }],
          ['list_members', { projectId: f.project.id }],
          ['query_tasks', { listId: f.list.id, query: { assigneeIds: [f.member.id] } }],
          ['get_task', { taskId: f.task.id }],
          ['update_task', { taskId: f.task.id, changes: { title: 'Scoped MCP' } }],
          ['change_task_assignees', { taskId: f.task.id, change: { set: [f.member.id] } }],
          ['bulk_status', { taskIds: [f.task.id], statusId: f.list.statuses[0].id }],
        ] as const;
        for (const [name, args] of checks) {
          const result = await client.callTool({ name, arguments: args });
          expect(result.isError === true, `${user.name}: ${name}`).toBe(user.id === f.outsider.id);
          if (user.id === f.outsider.id)
            expect(JSON.parse((result.content as { text: string }[])[0].text).statusCode).toBe(404);
          if (name === 'list_members' && user.id !== f.outsider.id) {
            const members = JSON.parse((result.content as { text: string }[])[0].text);
            expect(members).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ id: f.admin.id, isMember: false, hasAccess: true }),
                expect.objectContaining({ id: f.member.id, isMember: true, hasAccess: true }),
              ])
            );
            expect(members).not.toContainEqual(expect.objectContaining({ id: f.outsider.id }));
          }
        }
      } finally {
        await client.close();
        await server.close();
      }
    }
  });
  it('persists the local admin identity and provides no unauthenticated test-header bypass', async () => {
    const response = await request(app.httpServer())
      .get('/api/context')
      .set('X-Test-User', 'outsider@example.com')
      .expect(200);
    expect(response.body.isAdmin).toBe(true);
    expect(response.body.userId).toBeTruthy();
    const user = await app.dataSource().manager.findOneByOrFail(User, { id: response.body.userId });
    expect(user.lastLoginAt).toBeInstanceOf(Date);
  });
});
