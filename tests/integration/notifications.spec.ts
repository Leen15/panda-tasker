import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { NotificationService } from '../../src/services/notifications/notification.service.js';
import { NotificationSettingsService } from '../../src/services/notifications/notification-settings.service.js';
import { MailService } from '../../src/services/notifications/mail.service.js';
import { TaskService, type TaskDetail } from '../../src/services/task.service.js';
import { AssigneeService } from '../../src/services/assignee.service.js';
import { NotificationDelivery } from '../../src/models/notification-delivery.entity.js';
import { TaskAssignee } from '../../src/models/task-assignee.entity.js';
import {
  TaskActivity,
  ActivityOrigin,
  ActivityType,
} from '../../src/models/task-activity.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { User } from '../../src/models/user.entity.js';
import { Task } from '../../src/models/task.entity.js';
import { actorContext, type Actor } from '../../src/utils/actor.js';
import { useApp } from './helpers/app.js';
describe('email notifications with a fake transport', () => {
  const app = useApp();
  beforeEach(() => {
    vi.spyOn(app.application().get(MailService), 'isEnabled', 'get').mockReturnValue(true);
    vi.spyOn(app.application().get(MailService), 'send').mockResolvedValue();
    vi.spyOn(app.application().get(NotificationService), 'kick').mockImplementation(
      () => undefined
    );
  });
  afterEach(() => vi.restoreAllMocks());
  const service = () => app.application().get(NotificationService);
  const deliveries = () => app.dataSource().manager.find(NotificationDelivery);
  const send = () => vi.mocked(app.application().get(MailService).send);
  async function fixture() {
    const { project, list } = await app.workspace();
    const db = app.dataSource().manager;
    const creator = await db.save(User, {
      email: 'creator@example.com',
      name: 'Creator',
      isAdmin: true,
    });
    const alice = await db.save(User, { email: 'alice@example.com', name: 'Alice' });
    const bob = await db.save(User, { email: 'bob@example.com', name: 'Bob', language: 'it' });
    const outsider = await db.save(User, {
      email: 'outsider@example.com',
      name: 'Outsider',
      taskEmailMode: 'all',
    });
    await db.insert(
      ProjectMember,
      [alice, bob].map((user) => ({ userId: user.id, projectId: project.id }))
    );
    const actor: Actor = {
      userId: creator.id,
      name: creator.email,
      email: creator.email,
      origin: ActivityOrigin.USER,
    };
    const asActor = <T>(operation: () => T) => actorContext.run(actor, operation);
    const create = (assigneeIds: string[] = [], dueDate?: string) =>
      asActor(() =>
        app
          .application()
          .get(TaskService)
          .create({ listId: list.id, title: 'Task <original>', assigneeIds, dueDate }, actor)
      );
    return { project, list, creator, alice, bob, outsider, actor, asActor, create, db };
  }
  it('auto-assigns creator in the creation transaction with activity and no self email, including MCP', async () => {
    const f = await fixture();
    f.actor.origin = ActivityOrigin.MCP;
    const task = await f.create();
    expect(task.assigneeIds).toEqual([f.creator.id]);
    expect(
      await f.db.countBy(TaskActivity, { taskId: task.id, type: ActivityType.ASSIGNEES_CHANGED })
    ).toBe(1);
    await service().run(new Date(), false);
    expect(await deliveries()).toHaveLength(0);
    expect(send()).not.toHaveBeenCalled();
  });
  it.each([
    { notifySelf: true, taskEmailMode: 'assigned' as const, expected: 1 },
    { notifySelf: true, taskEmailMode: 'all' as const, expected: 1 },
    { notifySelf: true, taskEmailMode: 'off' as const, expected: 0 },
    { notifySelf: false, taskEmailMode: 'assigned' as const, expected: 0 },
    { notifySelf: undefined, taskEmailMode: 'assigned' as const, expected: 0 },
  ])(
    'MCP create_task with notifySelf=$notifySelf and mode=$taskEmailMode sends $expected self email',
    async ({ notifySelf, taskEmailMode, expected }) => {
      const { list } = await app.workspace();
      const db = app.dataSource().manager;
      const creator = await db.findOneByOrFail(User, {
        email: (process.env.LOCAL_USER_EMAIL ?? 'local@localhost').trim().toLowerCase(),
      });
      await db.update(User, creator.id, { taskEmailMode });
      const response = await request(app.httpServer())
        .post('/mcp')
        .set('Accept', 'application/json, text/event-stream')
        .send({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'create_task',
            arguments: { listId: list.id, title: 'Automated task', notifySelf },
          },
        })
        .expect(200);
      expect(response.body.result.isError).not.toBe(true);
      const task = JSON.parse(response.body.result.content[0].text) as TaskDetail;
      expect(task.assigneeIds).toEqual([creator.id]);
      expect(
        await db.countBy(TaskActivity, {
          taskId: task.id,
          type: ActivityType.TASK_CREATED,
          origin: ActivityOrigin.MCP,
        })
      ).toBe(1);
      expect(await deliveries()).toHaveLength(expected);
      if (expected)
        expect(await deliveries()).toEqual([
          expect.objectContaining({ userId: creator.id, taskId: task.id, kind: 'task_created' }),
        ]);
      await service().run(new Date(), false);
      await service().run(new Date(), false);
      expect(send()).toHaveBeenCalledTimes(expected);
      if (expected) {
        expect(send().mock.calls[0][0].to).toBe(creator.email);
        expect(await deliveries()).toEqual([expect.objectContaining({ state: 'sent' })]);
      }
    }
  );
  it('creates the outbox atomically and only wakes the sender after commit; rollback leaves no email', async () => {
    const f = await fixture();
    const task = await f.create();
    const assignees = app.application().get(AssigneeService);
    await expect(
      f.asActor(() =>
        f.db.transaction(async (manager) => {
          await assignees.apply(manager, task.id, { add: [f.alice.id] }, f.actor);
          expect(await manager.count(NotificationDelivery)).toBe(1);
          expect(send()).not.toHaveBeenCalled();
          throw new Error('rollback');
        })
      )
    ).rejects.toThrow('rollback');
    expect(await deliveries()).toHaveLength(0);
    expect(await f.db.countBy(TaskAssignee, { taskId: task.id, userId: f.alice.id })).toBe(0);
    expect(service().kick).not.toHaveBeenCalled();
    await f.asActor(() => assignees.change(task.id, { add: [f.alice.id] }, f.actor));
    expect(service().kick).toHaveBeenCalledTimes(1);
  });
  it('sends new-task mail to assigned recipients, never the actor, and asynchronously after commit', async () => {
    const f = await fixture();
    vi.mocked(service().kick).mockRestore();
    await f.create([f.alice.id]);
    await vi.waitFor(() => expect(send()).toHaveBeenCalledTimes(1));
    expect(send().mock.calls[0][0].to).toBe(f.alice.email);
    expect(send().mock.calls[0][0].html).toContain('&lt;original&gt;');
    expect((await deliveries())[0].state).toBe('sent');
  });
  it('waits for the outer commit after a nested transaction and clears rolled-back wakeups', async () => {
    const f = await fixture();
    const task = await f.create();
    const runner = app.dataSource().createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await f.asActor(() =>
        runner.manager.transaction((manager) =>
          app
            .application()
            .get(AssigneeService)
            .apply(manager, task.id, { add: [f.alice.id] }, f.actor)
        )
      );
      expect(service().kick).not.toHaveBeenCalled();
      expect(await deliveries()).toHaveLength(0);
      await runner.commitTransaction();
      expect(service().kick).toHaveBeenCalledTimes(1);
      vi.mocked(service().kick).mockClear();
      await runner.startTransaction();
      await f.asActor(() =>
        app
          .application()
          .get(AssigneeService)
          .apply(runner.manager, task.id, { add: [f.bob.id] }, f.actor)
      );
      await runner.rollbackTransaction();
      await runner.startTransaction();
      await runner.commitTransaction();
      expect(service().kick).not.toHaveBeenCalled();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });
  it('only emails newly added assignees; removal and self-assignment do not send, including bulk', async () => {
    const f = await fixture();
    const task = await f.create();
    const assignees = app.application().get(AssigneeService);
    await f.asActor(() => assignees.change(task.id, { add: [f.creator.id, f.alice.id] }, f.actor));
    await service().run(new Date(), false);
    expect(send()).toHaveBeenCalledTimes(1);
    expect(send().mock.calls[0][0].to).toBe(f.alice.email);
    await f.asActor(() =>
      app
        .application()
        .get(TaskService)
        .bulk([task.id], { type: 'add_assignees', assigneeIds: [f.alice.id, f.bob.id] }, f.actor)
    );
    await service().run(new Date(), false);
    expect(send()).toHaveBeenCalledTimes(2);
    expect(send().mock.calls[1][0].to).toBe(f.bob.email);
    expect(send().mock.calls[1][0].subject.toLowerCase()).toContain('assegnata');
    await f.asActor(() => assignees.change(task.id, { remove: [f.alice.id] }, f.actor));
    await service().run(new Date(), false);
    expect(send()).toHaveBeenCalledTimes(2);
  });
  it('filters off/assigned/all, scopes project membership and rechecks preferences/access before delivery', async () => {
    const f = await fixture();
    await f.db.update(User, { id: f.alice.id }, { taskEmailMode: 'off' });
    await f.db.update(User, { id: f.bob.id }, { taskEmailMode: 'all' });
    await f.create([f.alice.id]);
    expect((await deliveries()).map((d) => d.userId)).toEqual([f.bob.id]);
    await f.db.delete(ProjectMember, { userId: f.bob.id });
    await service().run(new Date(), false);
    expect(send()).not.toHaveBeenCalled();
    expect((await deliveries())[0].state).toBe('skipped');
    await f.db.update(User, { id: f.alice.id }, { taskEmailMode: 'assigned' });
    await f.create([f.alice.id]);
    await f.db.update(User, { id: f.alice.id }, { taskEmailMode: 'off' });
    await service().run(new Date(), false);
    expect(send()).not.toHaveBeenCalled();
  });
  it('sends reminders only for eligible assigned tasks; offsets and date changes have distinct identities', async () => {
    const f = await fixture();
    const task = await f.create([f.alice.id], '2026-10-29');
    await f.db.clear(NotificationDelivery);
    await f.db.update(User, { id: f.creator.id }, { dueReminders: false });
    await f.db.update(User, { id: f.bob.id }, { taskEmailMode: 'all' });
    await service().run(new Date('2026-10-28T05:59:00Z'));
    expect(send()).not.toHaveBeenCalled();
    await service().run(new Date('2026-10-28T06:00:00Z'));
    await service().run(new Date('2026-10-28T08:00:00Z'));
    expect(send()).toHaveBeenCalledTimes(1);
    expect(send().mock.calls[0][0]).toMatchObject({
      subject: expect.stringContaining(`[${task.code}] ${task.title}`),
      html: expect.stringContaining(`[${task.code}]`),
      text: expect.stringContaining(`[${task.code}] ${task.title}`),
    });
    await service().run(new Date('2026-10-29T06:00:00Z'));
    expect(send()).toHaveBeenCalledTimes(2);
    await f.db.update(Task, { id: task.id }, { dueDate: '2026-10-30' });
    await service().run(new Date('2026-10-29T06:00:00Z'));
    expect(send()).toHaveBeenCalledTimes(3);
    await f.db.update(Task, { id: task.id }, { completedAt: new Date() });
    await service().run(new Date('2026-10-30T06:00:00Z'));
    expect(send()).toHaveBeenCalledTimes(3);
  });
  it('excludes inactive users, disabled reminders, lost memberships, archived and completed tasks', async () => {
    const f = await fixture();
    const task = await f.create([f.alice.id, f.bob.id], '2026-10-28');
    await f.db.clear(NotificationDelivery);
    await f.db.update(User, { id: f.creator.id }, { dueReminders: false });
    await f.db.update(User, { id: f.alice.id }, { dueReminders: false });
    await f.db.update(User, { id: f.bob.id }, { isActive: false });
    const now = new Date('2026-10-28T08:00:00Z');
    await service().run(now);
    expect(await deliveries()).toHaveLength(0);
    await f.db.update(User, { id: f.bob.id }, { isActive: true });
    await f.db.delete(ProjectMember, { userId: f.bob.id });
    await service().run(now);
    expect(await deliveries()).toHaveLength(0);
    await f.db.insert(ProjectMember, { userId: f.bob.id, projectId: f.project.id });
    await f.db.update(Task, { id: task.id }, { archivedAt: new Date() });
    await service().run(now);
    expect(await deliveries()).toHaveLength(0);
    await f.db.update(Task, { id: task.id }, { archivedAt: null, completedAt: new Date() });
    await service().run(now);
    expect(await deliveries()).toHaveLength(0);
    await f.db.update(Task, { id: task.id }, { completedAt: null });
    send().mockRejectedValueOnce(
      Object.assign(new Error('temporary rejection'), { responseCode: 451, command: 'DATA' })
    );
    await service().run(now);
    await f.db.update(User, { id: f.bob.id }, { dueReminders: false });
    await service().run(now);
    expect((await deliveries())[0].state).toBe('skipped');
    await f.db.update(User, { id: f.bob.id }, { dueReminders: true });
    await service().run(now);
    expect((await deliveries())[0].state).toBe('sent');
    expect(send()).toHaveBeenCalledTimes(2);
    expect(send().mock.calls[1][0].to).toBe(f.bob.email);
  });
  it('never retries ambiguous SMTP socket failures or queues while disabled', async () => {
    const f = await fixture();
    vi.mocked(vi.spyOn(app.application().get(MailService), 'isEnabled', 'get')).mockReturnValue(
      false
    );
    await f.create([f.alice.id]);
    expect(await deliveries()).toHaveLength(0);
    vi.mocked(vi.spyOn(app.application().get(MailService), 'isEnabled', 'get')).mockReturnValue(
      true
    );
    await f.create([f.alice.id]);
    send().mockRejectedValueOnce({ command: 'CONN', code: 'ESOCKET', originalCode: 'ECONNRESET' });
    await service().run(new Date(), false);
    await service().run(new Date(), false);
    expect(send()).toHaveBeenCalledTimes(1);
    expect((await deliveries())[0]).toMatchObject({ state: 'uncertain', attempts: 1 });
  });
  it('rechecks the status category before retrying a reminder', async () => {
    const f = await fixture();
    const task = await f.create([f.alice.id], '2026-10-28');
    await f.db.clear(NotificationDelivery);
    await f.db.update(User, { id: f.creator.id }, { dueReminders: false });
    send().mockRejectedValueOnce({ responseCode: 451, command: 'DATA' });
    const now = new Date('2026-10-28T08:00:00Z');
    await service().run(now);
    // A queued delivery must also honor category when the completion timestamp is absent.
    const completed = f.list.statuses.find((status) => status.category === 'completed')!;
    await f.db.update(Task, { id: task.id }, { statusId: completed.id, completedAt: null });
    await service().run(now);
    expect(send()).toHaveBeenCalledTimes(1);
    expect((await deliveries())[0].state).toBe('skipped');
  });
  it('serializes two replicas and never resends a delivered reminder, even through the repeated DST hour', async () => {
    const f = await fixture();
    await f.create([f.alice.id], '2026-10-25');
    await f.db.clear(NotificationDelivery);
    await f.db.update(User, { id: f.creator.id }, { dueReminders: false });
    const settings = app.application().get(NotificationSettingsService);
    await settings.saveSystem({ time: '02:30', daysBefore: [0] });
    const second = new NotificationService(
      app.dataSource(),
      app.application().get(MailService),
      settings
    );
    await Promise.all([
      service().run(new Date('2026-10-25T00:30:00Z')),
      second.run(new Date('2026-10-25T00:30:00Z')),
    ]);
    await second.run(new Date('2026-10-25T01:30:00Z'));
    expect(send()).toHaveBeenCalledTimes(1);
    expect(await deliveries()).toHaveLength(1);
  });
  it('retries explicit failures next run, caps attempts and suppresses uncertain crash outcomes', async () => {
    const f = await fixture();
    await f.create([f.alice.id]);
    send().mockRejectedValueOnce(
      Object.assign(new Error('connect failed'), { code: 'ECONNREFUSED' })
    );
    await service().run(new Date(), false);
    expect((await deliveries())[0]).toMatchObject({ state: 'failed', attempts: 1 });
    await service().run(new Date(), false);
    expect((await deliveries())[0]).toMatchObject({ state: 'sent', attempts: 2 });
    const next = await f.create([f.alice.id]);
    send().mockRejectedValue(Object.assign(new Error('connect failed'), { code: 'ECONNREFUSED' }));
    for (let i = 0; i < 7; i++) await service().run(new Date(), false);
    expect((await deliveries()).find((d) => d.taskId === next.id)).toMatchObject({
      state: 'failed',
      attempts: 5,
    });
    const uncertain = await f.create([f.alice.id]);
    await f.db.update(
      NotificationDelivery,
      { taskId: uncertain.id },
      { state: 'sending', attempts: 1 }
    );
    const calls = send().mock.calls.length;
    await service().run(new Date(), false);
    expect(send()).toHaveBeenCalledTimes(calls);
    expect((await deliveries()).find((d) => d.taskId === uncertain.id)?.state).toBe('uncertain');
  });
  it('persists admin overrides with independent source and reset; validates preferences and admin access', async () => {
    const f = await fixture();
    const settings = app.application().get(NotificationSettingsService);
    expect((await settings.getSystem()).time).toEqual({ value: '07:00', source: 'env' });
    expect((await settings.saveSystem({ time: '10:30', daysBefore: [3, 0] })).time).toEqual({
      value: '10:30',
      source: 'db',
    });
    expect((await settings.saveSystem({ time: null })).daysBefore.source).toBe('db');
    expect((await settings.getSystem()).time.source).toBe('env');
    await expect(
      actorContext.run(
        { userId: f.alice.id, name: f.alice.email, origin: ActivityOrigin.USER },
        () => settings.getSystem()
      )
    ).rejects.toMatchObject({ response: { errorCode: 'ADMIN_REQUIRED' } });
    await request(app.httpServer())
      .put('/api/admin/system-settings')
      .send({ time: '25:00', daysBefore: [-1] })
      .expect(400);
    await request(app.httpServer())
      .patch('/api/users/me/notifications')
      .send({ taskEmailMode: 'invalid' })
      .expect(400);
    await app.api.patch('/users/me/notifications', {
      taskEmailMode: 'off',
      dueReminders: false,
      language: 'it',
    });
    expect(await app.api.get('/users/me/notifications')).toMatchObject({
      taskEmailMode: 'off',
      dueReminders: false,
      language: 'it',
    });
  });
});
