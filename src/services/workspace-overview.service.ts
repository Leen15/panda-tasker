import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AccessService } from './access.service.js';

export type WorkspaceOverview = {
  projects: {
    id: string;
    code: string;
    name: string;
    description: string;
    color: string;
    icon: string | null;
    position: string;
    lists: { id: string; name: string }[];
    open: number;
    overdue: number;
    dueSoon: number;
    completed: number;
    completionPercent: number;
  }[];
  myTasks: {
    id: string;
    code: string;
    title: string;
    dueDate: string | null;
    isOverdue: boolean;
    projectId: string;
    projectName: string;
    projectColor: string;
    listId: string;
    listName: string;
  }[];
};

@Injectable()
export class WorkspaceOverviewService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: AccessService
  ) {}

  async get(): Promise<WorkspaceOverview> {
    const user = await this.access.user();
    // One statement gives counters, lists and assignments a consistent snapshot.
    // Scope before aggregating; never fetch tasks from inaccessible projects.
    const [row]: { overview: WorkspaceOverview }[] = await this.db.query(
      `WITH visible_projects AS MATERIALIZED (
        SELECT p.*, pc.code FROM projects p
        JOIN project_codes pc ON pc.project_id = p.id AND pc.is_current
        WHERE p.archived_at IS NULL AND ($1::boolean OR EXISTS (
          SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2::uuid
        ))
      ), visible_lists AS MATERIALIZED (
        SELECT l.* FROM task_lists l JOIN visible_projects p ON p.id = l.project_id
        WHERE l.archived_at IS NULL
      ), calendar AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE $3)::date AS today
      ), visible_tasks AS MATERIALIZED (
        SELECT t.id, t.title, t.due_date, t.list_id, l.project_id, s.category
        FROM tasks t JOIN visible_lists l ON l.id = t.list_id
        JOIN list_statuses s ON s.id = t.status_id WHERE t.archived_at IS NULL
      ), counts AS (
        SELECT t.project_id,
          COUNT(*) FILTER (WHERE category = 'active')::int AS open,
          COUNT(*) FILTER (WHERE category = 'active' AND due_date < today)::int AS overdue,
          COUNT(*) FILTER (WHERE category = 'active' AND due_date BETWEEN today AND today + 7)::int AS due_soon,
          COUNT(*) FILTER (WHERE category = 'completed')::int AS completed,
          ROUND(100.0 * COUNT(*) FILTER (WHERE category = 'completed') / COUNT(*))::int AS completion_percent
        FROM visible_tasks t CROSS JOIN calendar GROUP BY t.project_id
      ), list_groups AS (
        SELECT project_id, jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY position, id) AS lists
        FROM visible_lists GROUP BY project_id
      )
      SELECT jsonb_build_object(
        'projects', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', p.id, 'code', p.code, 'name', p.name, 'description', p.description, 'color', p.color,
          'icon', p.icon, 'position', p.position, 'lists', COALESCE(l.lists, '[]'::jsonb),
          'open', COALESCE(c.open, 0), 'overdue', COALESCE(c.overdue, 0),
          'dueSoon', COALESCE(c.due_soon, 0), 'completed', COALESCE(c.completed, 0),
          'completionPercent', COALESCE(c.completion_percent, 0)
        ) ORDER BY p.position, p.id) FROM visible_projects p
          LEFT JOIN counts c ON c.project_id = p.id LEFT JOIN list_groups l ON l.project_id = p.id), '[]'::jsonb),
        'myTasks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', t.id, 'code', p.code || '-' || tc.number, 'title', t.title, 'dueDate', t.due_date,
          'isOverdue', COALESCE(t.due_date < calendar.today, false),
          'projectId', p.id, 'projectName', p.name, 'projectColor', p.color,
          'listId', l.id, 'listName', l.name
        ) ORDER BY t.due_date ASC NULLS LAST, t.title, t.id)
          FROM visible_tasks t JOIN visible_lists l ON l.id = t.list_id
          JOIN task_codes tc ON tc.task_id = t.id AND tc.is_current
          JOIN visible_projects p ON p.id = t.project_id CROSS JOIN calendar
          WHERE t.category = 'active' AND EXISTS (
            SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = $2::uuid
          )), '[]'::jsonb)
      ) AS overview`,
      [user.isAdmin, user.id || null, process.env.NOTIFICATIONS_TIMEZONE ?? 'Europe/Rome']
    );
    return row.overview;
  }
}
