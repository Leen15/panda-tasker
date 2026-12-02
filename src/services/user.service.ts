import { preferences } from './notifications/notification-settings.service.js';
import { TaskActivity, ActivityType } from '../models/task-activity.entity.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { User } from '../models/user.entity.js';
import { ProjectMember } from '../models/project-member.entity.js';
import { TaskAssignee } from '../models/task-assignee.entity.js';
import { Task } from '../models/task.entity.js';
import { TaskList } from '../models/task-list.entity.js';
import { type Actor, localActor, actorContext } from '../utils/actor.js';
import {
  AppConflictException,
  AppForbiddenException,
  AppNotFoundException,
} from '../utils/app-exception.js';
import { ErrorCode } from '../utils/error-codes.js';
import { AccessService } from './access.service.js';

export const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
export const toUser = (u: User) => ({
  ...preferences(u),
  id: u.id,
  email: u.email,
  name: u.name,
  isAdmin: u.isAdmin,
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
});
@Injectable()
export class UserService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: AccessService
  ) {}
  async login(identity: Actor): Promise<Actor> {
    const isLocal = (process.env.AUTH_MODE ?? 'none') === 'none';
    const email = isLocal
      ? (process.env.LOCAL_USER_EMAIL ?? 'local@localhost').trim().toLowerCase()
      : identity.email!;
    const name = (identity.displayName ?? identity.name).slice(0, 160);
    const isBootstrap = isLocal || adminEmails().includes(email);
    // Do not overwrite administrator-controlled activation or admin flags on subsequent logins.
    await this.db
      .createQueryBuilder()
      .insert()
      .into(User)
      .values({ email, name, isAdmin: isBootstrap })
      .orIgnore()
      .execute();
    await this.db.manager.update(
      User,
      { email },
      { name, lastLoginAt: new Date(), ...(isBootstrap ? { isAdmin: true } : {}) }
    );
    const user = await this.db.manager.findOneByOrFail(User, { email });
    if (!user.isActive)
      throw new AppForbiddenException(ErrorCode.USER_INACTIVE, 'User is inactive');
    return {
      ...identity,
      userId: user.id,
      isAdmin: user.isAdmin,
      email,
      displayName: name,
      name: isLocal ? localActor().name : email,
    };
  }
  async list() {
    await this.access.admin();
    const rows = await this.db.manager.find(User, { order: { email: 'ASC' } });
    const memberships = await this.db.manager.find(ProjectMember);
    return rows.map((u) => ({
      ...toUser(u),
      projectIds: memberships.filter((m) => m.userId === u.id).map((m) => m.projectId),
    }));
  }
  async update(id: string, changes: { isAdmin?: boolean; isActive?: boolean }) {
    await this.access.admin();
    return this.db.transaction(async (manager) => {
      // Serializes all admin changes, including concurrent attempts to remove different admins.
      await manager.query('SELECT pg_advisory_xact_lock(62106001)');
      await manager.query('SELECT pg_advisory_xact_lock(62106002)');
      await this.access.admin(manager);
      const user = await manager.findOneBy(User, { id });
      if (!user) throw new AppNotFoundException(ErrorCode.USER_NOT_FOUND, 'User not found');
      if (changes.isAdmin === false && adminEmails().includes(user.email))
        throw new AppConflictException(
          ErrorCode.ADMIN_BOOTSTRAP,
          'ADMIN_EMAILS users are always administrators'
        );
      const isAdmin = changes.isAdmin ?? user.isAdmin;
      const isActive = changes.isActive ?? user.isActive;
      if (
        user.isAdmin &&
        user.isActive &&
        (!isAdmin || !isActive) &&
        (await manager.countBy(User, { isAdmin: true, isActive: true })) <= 1
      )
        throw new AppConflictException(
          ErrorCode.LAST_ADMIN,
          'Cannot remove the last active administrator'
        );
      user.isAdmin = isAdmin;
      user.isActive = isActive;
      await manager.save(user);
      await this.pruneAssignments(manager, user);
      return toUser(user);
    });
  }
  async members(projectId: string) {
    await this.access.project(projectId);
    const users = await this.db.manager
      .createQueryBuilder(User, 'u')
      .where('u.isActive = true')
      .andWhere(
        '(u.isAdmin = true OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.user_id = u.id AND pm.project_id = :projectId))',
        { projectId }
      )
      .orderBy('u.name', 'ASC')
      .getMany();
    const memberships = await this.db.manager.findBy(ProjectMember, { projectId });
    return users.map((u) => ({
      ...toUser(u),
      // Membership records and effective access are distinct: admins need no row.
      isMember: memberships.some((m) => m.userId === u.id),
      hasAccess: true,
    }));
  }
  async setMemberships(userId: string, projectIds: string[]) {
    await this.access.admin();
    return this.db.transaction(async (manager) => {
      // Shared lock order with assignment validation prevents membership/assignment races.
      await manager.query('SELECT pg_advisory_xact_lock(62106002)');
      if (!(await manager.existsBy(User, { id: userId })))
        throw new AppNotFoundException(ErrorCode.USER_NOT_FOUND, 'User not found');
      for (const id of new Set(projectIds)) await this.access.project(id, manager);
      await manager.delete(ProjectMember, { userId });
      if (projectIds.length)
        await manager.insert(
          ProjectMember,
          [...new Set(projectIds)].map((projectId) => ({ projectId, userId }))
        );
      const user = await manager.findOneByOrFail(User, { id: userId });
      await this.pruneAssignments(manager, user);
      return { userId, projectIds: [...new Set(projectIds)] };
    });
  }
  private async pruneAssignments(manager: EntityManager, user: User): Promise<void> {
    const assignments = await manager
      .createQueryBuilder(TaskAssignee, 'a')
      .innerJoin(Task, 't', 't.id = a.taskId')
      .innerJoin(TaskList, 'l', 'l.id = t.listId')
      .where('a.userId = :userId', { userId: user.id })
      .andWhere(
        user.isActive
          ? user.isAdmin
            ? '1=0'
            : 'NOT EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = l.project_id AND pm.user_id = :userId)'
          : '1=1'
      )
      .getMany();
    const actor = actorContext.getStore() ?? localActor();
    for (const assignment of assignments) {
      const before = await manager.findBy(TaskAssignee, { taskId: assignment.taskId });
      await manager.delete(TaskAssignee, assignment);
      await manager.update(Task, { id: assignment.taskId }, { updatedAt: new Date() });
      await manager.insert(TaskActivity, {
        taskId: assignment.taskId,
        type: ActivityType.ASSIGNEES_CHANGED,
        actor: actor.name,
        origin: actor.origin,
        payload: {
          from: before.map((a) => a.userId),
          to: before.filter((a) => a.userId !== user.id).map((a) => a.userId),
          reason: 'access_revoked',
        },
      });
    }
  }
}
