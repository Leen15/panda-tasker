import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AccessService } from './access.service.js';
import { findTaskIdByCode } from './task-codes.js';

type MatchSource = 'code' | 'title' | 'description' | 'comment';
type Excerpt = { before: string; text: string; after: string };
type SearchRow = {
  id: string;
  code: string;
  title: string;
  description_preview: string;
  project_name: string;
  list_name: string;
  status_name: string;
  status_color: string;
  archived: boolean;
  source: MatchSource;
  matched_text: string;
  match_position: number;
  match_length: number;
};

export type TaskSearchResult = {
  id: string;
  code: string;
  title: string;
  descriptionPreview: string;
  projectName: string;
  listName: string;
  status: { name: string; color: string };
  archived: boolean;
  match: { source: MatchSource; excerpt: Excerpt };
};

export type TaskSearchPage = { results: TaskSearchResult[]; nextOffset: number | null };

const PAGE_SIZE = 30;

function excerpt(value: string, position: number, length: number): Excerpt {
  const characters = [...value];
  const start = position - 1;
  const end = start + length;
  const from = Math.max(0, start - 60);
  const to = Math.min(characters.length, from + 240);
  return {
    before: (from ? '…' : '') + characters.slice(from, start).join(''),
    text: characters.slice(start, end).join(''),
    after: characters.slice(end, to).join('') + (to < characters.length ? '…' : ''),
  };
}

@Injectable()
export class TaskSearchService {
  constructor(
    private readonly access: AccessService,
    @InjectDataSource() private readonly database: DataSource
  ) {}

  async search(query: string, offset = 0): Promise<TaskSearchPage> {
    const user = await this.access.user();
    const codeMatch = await findTaskIdByCode(this.database.manager, query);
    const rows = await this.database.query<SearchRow[]>(
      `WITH term AS (SELECT lower($1::text) AS value),
      accessible_tasks AS MATERIALIZED (
        SELECT t.id, t.title, t.description_search_text, t.updated_at,
               pc.code || '-' || tc.number AS code,
               p.name AS project_name, l.name AS list_name, s.name AS status_name,
               s.color AS status_color,
               (t.archived_at IS NOT NULL OR l.archived_at IS NOT NULL OR p.archived_at IS NOT NULL) AS archived
        FROM tasks t
        JOIN task_lists l ON l.id = t.list_id
        JOIN projects p ON p.id = l.project_id
        JOIN task_codes tc ON tc.task_id = t.id AND tc.is_current
        JOIN project_codes pc ON pc.project_id = p.id AND pc.is_current
        JOIN list_statuses s ON s.id = t.status_id
        WHERE $2::boolean OR EXISTS (
          SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $3::uuid
        )
      )
      SELECT t.id, t.code, t.title, t.project_name, t.list_name, t.status_name, t.status_color, t.archived,
             CASE WHEN char_length(t.description_search_text) > 240
                  THEN rtrim(left(t.description_search_text, 239)) || '…'
                  ELSE t.description_search_text END AS description_preview,
             CASE WHEN t.id = $6::uuid THEN 'code'
                  WHEN hit.title > 0 THEN 'title'
                  WHEN hit.description > 0 THEN 'description' ELSE 'comment' END AS source,
             CASE WHEN t.id = $6::uuid THEN upper(term.value)
                  WHEN hit.title > 0 THEN t.title
                  WHEN hit.description > 0 THEN t.description_search_text
                  ELSE comment.body_search_text END AS matched_text,
             CASE WHEN t.id = $6::uuid THEN 1
                  ELSE coalesce(nullif(hit.title, 0), nullif(hit.description, 0), comment.position)
             END AS match_position,
             char_length(term.value) AS match_length
      FROM accessible_tasks t
      CROSS JOIN term
      CROSS JOIN LATERAL (
        SELECT strpos(lower(t.title), term.value) AS title,
               strpos(lower(t.description_search_text), term.value) AS description
      ) hit
      LEFT JOIN LATERAL (
        SELECT c.body_search_text, strpos(lower(c.body_search_text), term.value) AS position
        FROM task_comments c
        WHERE hit.title = 0 AND hit.description = 0
          AND c.task_id = t.id AND c.deleted_at IS NULL
          AND strpos(lower(c.body_search_text), term.value) > 0
        ORDER BY c.created_at DESC, c.id
        LIMIT 1
      ) comment ON TRUE
      WHERE t.id = $6::uuid OR hit.title > 0 OR hit.description > 0 OR comment.position IS NOT NULL
      ORDER BY CASE WHEN t.id = $6::uuid THEN 0 WHEN hit.title > 0 THEN 1 WHEN hit.description > 0 THEN 2 ELSE 3 END,
               t.updated_at DESC, t.id
      LIMIT $4 OFFSET $5`,
      [query, user.isAdmin, user.id || null, PAGE_SIZE + 1, offset, codeMatch ?? null]
    );
    return {
      results: rows.slice(0, PAGE_SIZE).map((row) => ({
        id: row.id,
        code: row.code,
        title: row.title,
        descriptionPreview: row.description_preview,
        projectName: row.project_name,
        listName: row.list_name,
        status: { name: row.status_name, color: row.status_color },
        archived: row.archived,
        match: {
          source: row.source,
          excerpt: excerpt(row.matched_text, row.match_position, row.match_length),
        },
      })),
      nextOffset: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
    };
  }
}
