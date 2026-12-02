import { AccessService } from './access.service.js';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { ActivityOrigin, ActivityType, TaskActivity } from '../models/task-activity.entity.js';
import type { Actor } from '../utils/actor.js';

export type ActivityResponse = {
  id: string;
  taskId: string;
  type: ActivityType;
  actor: string;
  origin: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

@Injectable()
export class ActivityService {
  constructor(
    private readonly access: AccessService,
    @InjectRepository(TaskActivity) private readonly activities: Repository<TaskActivity>
  ) {}

  async record(
    manager: EntityManager,
    actor: Actor,
    entries: { taskId: string; type: ActivityType; payload?: Record<string, unknown> }[]
  ): Promise<void> {
    if (!entries.length || actor.origin === ActivityOrigin.IMPORT) return;
    for (const id of new Set(entries.map((e) => e.taskId))) await this.access.task(id, manager);
    const repository = manager.getRepository(TaskActivity);
    await repository.save(
      entries.map((entry) =>
        repository.create({
          taskId: entry.taskId,
          type: entry.type,
          actor: actor.name,
          origin: actor.origin,
          payload: entry.payload ?? {},
        })
      )
    );
  }

  async listForTask(taskId: string): Promise<ActivityResponse[]> {
    await this.access.task(taskId);
    const rows = await this.activities.find({
      where: { taskId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map((row) => ({
      id: row.id,
      taskId: row.taskId,
      type: row.type,
      actor: row.actor,
      origin: row.origin,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
