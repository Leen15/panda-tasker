import { describe, expect, it } from 'vitest';
import { useApp } from './helpers/app.js';
import {
  WorkspaceOverviewService,
  type WorkspaceOverview,
} from '../../src/services/workspace-overview.service.js';
import { User } from '../../src/models/user.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { TaskAssignee } from '../../src/models/task-assignee.entity.js';
import { actorContext } from '../../src/utils/actor.js';
import { ActivityOrigin } from '../../src/models/task-activity.entity.js';

const app = useApp();

describe('Workspace overview', () => {
  it('aggregates active projects and lists, counts status categories and orders personal tasks by date', async () => {
    const empty = await app.project('Empty');
    const p = await app.project('Work');
    const l = await app.list(p.id, 'Visible');
    const [calendar]: { today: string; tomorrow: string; nextWeek: string }[] =
      await app.dataSource().query(`SELECT
      to_char((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Rome')::date, 'YYYY-MM-DD') AS today,
      to_char((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Rome')::date + 1, 'YYYY-MM-DD') AS tomorrow,
      to_char((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Rome')::date + 7, 'YYYY-MM-DD') AS "nextWeek"`);
    const noDate = await app.task(l.id, 'No date');
    const upcoming = await app.task(l.id, 'Soon', { dueDate: calendar.tomorrow });
    const overdue = await app.task(l.id, 'Overdue', { dueDate: '2000-01-01' });
    const today = await app.task(l.id, 'Today', { dueDate: calendar.today });
    const nextWeek = await app.task(l.id, 'Next week', { dueDate: calendar.nextWeek });
    const unassigned = await app.task(l.id, 'Future', { dueDate: '2099-01-01' });
    await app.api.post(`/tasks/${unassigned.id}/assignees`, { set: [] });
    await app.task(l.id, 'Done', { statusId: l.statuses[1].id, dueDate: '2000-01-01' });
    const archived = await app.task(l.id, 'Archived', { dueDate: '2000-01-01' });
    await app.api.post(`/tasks/${archived.id}/archive`);
    const hiddenList = await app.list(p.id, 'Archived list');
    await app.task(hiddenList.id, 'Hidden task', { dueDate: '2000-01-01' });
    await app.api.post(`/lists/${hiddenList.id}/archive`);
    const hiddenProject = await app.project('Archived project');
    await app.task((await app.list(hiddenProject.id)).id);
    await app.api.post(`/projects/${hiddenProject.id}/archive`);
    const result = await app.api.get<WorkspaceOverview>('/projects/overview');
    expect(result.projects.map((project) => project.id)).toEqual([empty.id, p.id]);
    expect(result.projects[0]).toMatchObject({
      lists: [],
      open: 0,
      overdue: 0,
      dueSoon: 0,
      completed: 0,
      completionPercent: 0,
    });
    expect(result.projects[1]).toMatchObject({
      lists: [{ id: l.id, name: 'Visible' }],
      open: 6,
      overdue: 1,
      dueSoon: 3,
      completed: 1,
      completionPercent: 14,
    });
    expect(result.myTasks.map((task) => task.id)).toEqual([
      overdue.id,
      today.id,
      upcoming.id,
      nextWeek.id,
      noDate.id,
    ]);
    expect(result.myTasks[0]).toMatchObject({
      isOverdue: true,
      projectId: p.id,
      projectName: 'Work',
      listId: l.id,
      listName: 'Visible',
    });
    expect(result.myTasks.slice(1).every((task) => !task.isOverdue)).toBe(true);
    await app.api.post(`/projects/${p.id}/move`, { anchor: { nextId: empty.id } });
    expect(
      (await app.api.get<WorkspaceOverview>('/projects/overview')).projects.map(
        (project) => project.id
      )
    ).toEqual([p.id, empty.id]);
  });

  it('scopes both aggregates and assignments to memberships, including after access is revoked', async () => {
    const p = await app.project('Allowed');
    const hidden = await app.project('Private');
    const l = await app.list(p.id);
    const privateList = await app.list(hidden.id);
    const mine = await app.task(l.id, 'Mine');
    const other = await app.task(l.id, 'Another member');
    const privateTask = await app.task(privateList.id, 'Private assignment');
    const db = app.dataSource().manager;
    const user = await db.save(User, { email: 'overview@example.com', name: 'Member' });
    const outsider = await db.save(User, {
      email: 'overview-outsider@example.com',
      name: 'Outsider',
    });
    await db.insert(ProjectMember, { projectId: p.id, userId: user.id });
    await db.insert(TaskAssignee, [
      { taskId: mine.id, userId: user.id },
      { taskId: mine.id, userId: outsider.id },
      { taskId: other.id, userId: outsider.id },
      { taskId: privateTask.id, userId: user.id },
    ]);
    const service = app.application().get(WorkspaceOverviewService);
    const actor = { userId: user.id, name: user.name, origin: ActivityOrigin.USER };
    const result = await actorContext.run(actor, () => service.get());
    expect(result.projects.map((project) => project.id)).toEqual([p.id]);
    expect(result.projects[0].open).toBe(2);
    expect(result.myTasks.map((task) => task.id)).toEqual([mine.id]);
    expect(await actorContext.run({ ...actor, userId: outsider.id }, () => service.get())).toEqual({
      projects: [],
      myTasks: [],
    });
    await db.delete(ProjectMember, { projectId: p.id, userId: user.id });
    expect(await actorContext.run(actor, () => service.get())).toEqual({
      projects: [],
      myTasks: [],
    });
  });
});
