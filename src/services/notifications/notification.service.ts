import { deliveryFailureState } from './delivery-failure.js';
import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import {
  DataSource,
  type EntityManager,
  type EntitySubscriberInterface,
  type TransactionCommitEvent,
  type TransactionRollbackEvent,
} from 'typeorm';
import {
  NotificationDelivery,
  type NotificationKind,
} from '../../models/notification-delivery.entity.js';
import { Task } from '../../models/task.entity.js';
import { User } from '../../models/user.entity.js';
import { ActivityOrigin } from '../../models/task-activity.entity.js';
import type { Actor } from '../../utils/actor.js';
import { MailService } from './mail.service.js';
import { NotificationSettingsService } from './notification-settings.service.js';
import { renderEmail } from './email.js';
import { addCalendarDays, reminderOffsets, zonedClock } from './reminder-calendar.js';
const MAX_ATTEMPTS = 5;
const LOCK = "hashtext('panda-tasker:notifications')";
// Administrators have access to every project, matching AccessService.
const ACCESS = `(u.is_admin OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.user_id = u.id AND pm.project_id = l.project_id))`;
@Injectable()
export class NotificationService
  implements OnModuleInit, OnModuleDestroy, EntitySubscriberInterface
{
  private readonly logger = new Logger(NotificationService.name);
  private immediate: NodeJS.Immediate | undefined;
  private readonly runs = new Set<Promise<void>>();
  private isClosing = false;
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly mail: MailService,
    private readonly settings: NotificationSettingsService
  ) {}
  onModuleInit() {
    this.db.subscribers.push(this);
    this.logger.log(
      this.mail.isEnabled
        ? 'Email notifications enabled'
        : `Email notifications disabled: ${this.mail.reason}`
    );
  }
  async onModuleDestroy() {
    this.isClosing = true;
    if (this.immediate) clearImmediate(this.immediate);
    this.db.subscribers.splice(this.db.subscribers.indexOf(this), 1);
    await Promise.allSettled([...this.runs]);
  }
  afterTransactionCommit(event: TransactionCommitEvent) {
    // Releasing a nested savepoint is not a durable commit.
    if (event.queryRunner.isTransactionActive) return;
    if (!event.queryRunner.data.notificationsPending) return;
    delete event.queryRunner.data.notificationsPending;
    this.kick();
  }
  afterTransactionRollback(event: TransactionRollbackEvent) {
    if (!event.queryRunner.isTransactionActive) delete event.queryRunner.data.notificationsPending;
  }
  kick() {
    if (this.immediate || this.isClosing || !this.mail.isEnabled) return;
    this.immediate = setImmediate(() => {
      this.immediate = undefined;
      void this.run(new Date(), false).catch(() => undefined);
    });
  }
  async enqueue(
    manager: EntityManager,
    taskId: string,
    actor: Actor,
    kind: 'task_created' | 'assigned',
    addedIds?: string[],
    options: { notifySelf?: boolean } = {}
  ) {
    if (actor.origin === ActivityOrigin.IMPORT || !this.mail.isEnabled) return;
    const recipients: { id: string }[] = await manager.query(
      `
      SELECT u.id FROM users u JOIN tasks t ON t.id = $1
      JOIN task_lists l ON l.id = t.list_id JOIN projects p ON p.id = l.project_id
      WHERE u.is_active AND p.archived_at IS NULL AND l.archived_at IS NULL AND t.archived_at IS NULL
      AND ${ACCESS} AND u.task_email_mode <> 'off'
      AND ($6::boolean OR (u.id::text <> $2 AND lower(u.email) <> lower($3)))
      AND ($4::boolean AND u.task_email_mode = 'all' OR u.id = ANY($5::uuid[]))`,
      [
        taskId,
        actor.userId ?? '',
        actor.email ?? actor.name,
        kind === 'task_created',
        addedIds ?? [],
        options.notifySelf === true,
      ]
    );
    const eventKey = kind === 'task_created' ? 'created' : randomUUID();
    for (const user of recipients)
      await manager
        .createQueryBuilder()
        .insert()
        .into(NotificationDelivery)
        .values({ userId: user.id, taskId, kind, eventKey })
        .orIgnore()
        .execute();
    if (recipients.length && manager.queryRunner)
      manager.queryRunner.data.notificationsPending = true;
  }
  @Cron('0 */15 * * * *', { name: 'email-notifications', waitForCompletion: true })
  async scheduled() {
    await this.run();
  }
  run(now = new Date(), includeReminders = true): Promise<void> {
    if (!this.mail.isEnabled || this.isClosing) return Promise.resolve();
    const promise = this.process(now, includeReminders);
    this.runs.add(promise);
    void promise.finally(() => this.runs.delete(promise)).catch(() => undefined);
    return promise;
  }
  private async process(now: Date, includeReminders: boolean) {
    const runner = this.db.createQueryRunner();
    let hasLock = false;
    try {
      await runner.connect();
      const [lock]: { locked: boolean }[] = await runner.query(
        `SELECT pg_try_advisory_lock(${LOCK}) AS locked`
      );
      hasLock = lock.locked;
      if (!hasLock) return;
      // A previous process stopped during SMTP delivery. Never automatically resend an uncertain outcome.
      const uncertain = await runner.manager.update(
        NotificationDelivery,
        { state: 'sending' },
        { state: 'uncertain' }
      );
      if (uncertain.affected)
        this.logger.warn(
          `${uncertain.affected} email deliveries have uncertain outcomes; automatic resend suppressed`
        );
      if (includeReminders) await this.enqueueReminders(runner.manager, now);
      this.logger.log('[Notifications] Processing started');
      const rows = await runner.manager
        .createQueryBuilder(NotificationDelivery, 'd')
        .where("d.state IN ('pending', 'failed') AND d.attempts < :max", { max: MAX_ATTEMPTS })
        .orderBy('d.createdAt', 'ASC')
        .getMany();
      for (const delivery of rows) await this.deliver(runner.manager, delivery, now);
      this.logger.log(`[Notifications] Processing completed: ${rows.length} deliveries checked`);
    } catch (error) {
      this.logger.error('[Notifications] Processing failed; pending deliveries will be retried');
      throw error;
    } finally {
      try {
        if (hasLock) await runner.query(`SELECT pg_advisory_unlock(${LOCK})`);
      } finally {
        await runner.release();
      }
    }
  }
  private async enqueueReminders(manager: EntityManager, now: Date) {
    const config = await this.settings.effective();
    const clock = zonedClock(now, config.timezone);
    if (clock.time < config.time.value || !config.daysBefore.value.length) return;
    const dates = config.daysBefore.value.map((offset) => addCalendarDays(clock.date, offset));
    const rows: { task_id: string; user_id: string; due_date: string }[] = await manager.query(
      `
      SELECT t.id AS task_id, u.id AS user_id, t.due_date::text FROM tasks t
      JOIN task_assignees a ON a.task_id = t.id JOIN users u ON u.id = a.user_id
      JOIN task_lists l ON l.id = t.list_id JOIN projects p ON p.id = l.project_id
      JOIN list_statuses s ON s.id = t.status_id
      WHERE u.is_active AND u.due_reminders AND ${ACCESS}
      AND t.archived_at IS NULL AND l.archived_at IS NULL AND p.archived_at IS NULL
      AND t.completed_at IS NULL AND s.category <> 'completed'
      AND t.due_date = ANY($1::date[]) AND (t.import_past_due_date IS NULL OR t.import_past_due_date <> t.due_date)`,
      [dates]
    );
    for (const row of rows)
      for (const offset of reminderOffsets(
        row.due_date,
        now,
        { time: config.time.value, daysBefore: config.daysBefore.value },
        config.timezone
      ))
        await manager
          .createQueryBuilder()
          .insert()
          .into(NotificationDelivery)
          .values({
            userId: row.user_id,
            taskId: row.task_id,
            kind: 'reminder',
            eventKey: `${row.due_date}:${offset}`,
            dueDate: row.due_date,
            offset,
          })
          .onConflict(
            `("user_id", "task_id", "kind", "event_key") DO UPDATE SET "state" = 'pending' WHERE "notification_deliveries"."state" = 'skipped'`
          )
          .execute();
  }
  private async deliver(manager: EntityManager, delivery: NotificationDelivery, now: Date) {
    const rows: { id: string }[] = await manager.query(
      `SELECT u.id FROM users u JOIN tasks t ON t.id = $1
      JOIN task_lists l ON l.id = t.list_id JOIN projects p ON p.id = l.project_id
      WHERE u.id = $2 AND u.is_active AND ${ACCESS} AND p.archived_at IS NULL AND l.archived_at IS NULL AND t.archived_at IS NULL`,
      [delivery.taskId, delivery.userId]
    );
    const user = rows.length ? await manager.findOneBy(User, { id: delivery.userId }) : null;
    const task = user ? await manager.findOneBy(Task, { id: delivery.taskId }) : null;
    let isEligible = !!user && !!task;
    if (user && task) {
      const [assigned]: { assigned: boolean; has_active_status: boolean }[] = await manager.query(
        `SELECT EXISTS(SELECT 1 FROM task_assignees WHERE task_id=$1 AND user_id=$2) AS assigned,
         EXISTS(SELECT 1 FROM list_statuses s WHERE s.id=$3 AND s.category <> 'completed') AS has_active_status`,
        [task.id, user.id, task.statusId]
      );
      if (delivery.kind === 'reminder') {
        const schedule = await this.settings.effective();
        isEligible =
          user.dueReminders &&
          assigned.assigned &&
          !task.completedAt &&
          assigned.has_active_status &&
          task.dueDate === delivery.dueDate &&
          task.importPastDueDate !== task.dueDate &&
          reminderOffsets(
            task.dueDate!,
            now,
            { time: schedule.time.value, daysBefore: schedule.daysBefore.value },
            schedule.timezone
          ).includes(delivery.offset!);
      } else
        isEligible =
          user.taskEmailMode !== 'off' &&
          (assigned.assigned || (delivery.kind === 'task_created' && user.taskEmailMode === 'all'));
    }
    if (!isEligible || !user || !task) {
      await manager.update(NotificationDelivery, { id: delivery.id }, { state: 'skipped' });
      return;
    }
    await manager.update(
      NotificationDelivery,
      { id: delivery.id },
      { state: 'sending', attempts: delivery.attempts + 1 }
    );
    const [context]: {
      project_name: string;
      list_name: string;
      status_name: string;
      task_code: string;
    }[] = await manager.query(
      `SELECT p.name AS project_name, l.name AS list_name, s.name AS status_name,
                pc.code || '-' || tc.number AS task_code FROM tasks t
        JOIN task_lists l ON l.id = t.list_id JOIN projects p ON p.id = l.project_id
        JOIN task_codes tc ON tc.task_id = t.id AND tc.is_current
        JOIN project_codes pc ON pc.project_id = p.id AND pc.is_current
        JOIN list_statuses s ON s.id = t.status_id WHERE t.id = $1`,
      [task.id]
    );
    this.logger.log(
      `[Task-${task.id}][Delivery-${delivery.id}] Sending ${delivery.kind}, attempt ${delivery.attempts + 1}/${MAX_ATTEMPTS}`
    );
    try {
      await this.mail.send({
        to: user.email,
        messageId: `<${delivery.id}@panda-tasker>`,
        ...renderEmail({
          kind: delivery.kind as NotificationKind,
          language: user.language,
          title: task.title,
          taskId: task.id,
          taskCode: context?.task_code,
          dueDate: task.dueDate,
          offset: delivery.offset,
          projectName: context?.project_name,
          listName: context?.list_name,
          statusName: context?.status_name,
          publicUrl: this.mail.publicUrl,
        }),
      });
    } catch (error: unknown) {
      const state = deliveryFailureState(error);
      await manager.update(NotificationDelivery, { id: delivery.id }, { state });
      this.logger.warn(
        `[Task-${task.id}][Delivery-${delivery.id}] ${state}, attempt ${delivery.attempts + 1}/${MAX_ATTEMPTS}`
      );
      return;
    }
    // Keep this outside the SMTP catch: a DB failure after acceptance must remain uncertain.
    await manager.update(NotificationDelivery, { id: delivery.id }, { state: 'sent', sentAt: now });
    this.logger.log(`[Task-${task.id}][Delivery-${delivery.id}] Sent`);
  }
}
