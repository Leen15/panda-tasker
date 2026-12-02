import type { AggregationType, BuiltinColumn } from '../../models/list-column.entity.js';

export type JsonObject = Record<string, unknown>;
export type ClickupStatus = {
  id?: string;
  status: string;
  color?: string;
  type?: string;
  orderindex?: number;
};
export type ClickupField = {
  id: string;
  name: string;
  type: string;
  value?: unknown;
  type_config?: {
    formula?: string;
    return_types?: string[];
    currency_type?: string;
    precision?: number;
    options?: { id: string; name?: string; label?: string; color?: string; orderindex?: number }[];
  };
};
export type ClickupUser = { id?: number; username?: string; email?: string };
export type ClickupAttachment = {
  id: string;
  title: string;
  url: string;
  mimetype?: string;
  date?: string;
  user?: ClickupUser;
};
export type ClickupComment = {
  id: string;
  comment_text?: string;
  comment?: { text?: string }[];
  user?: ClickupUser;
  date: string;
  date_updated?: string | null;
  date_edited?: string | null;
  [key: string]: unknown;
};
export type ClickupTask = {
  id: string;
  name: string;
  status: ClickupStatus;
  archived?: boolean;
  parent?: string | null;
  orderindex?: string | number;
  description?: string;
  markdown_description?: string;
  text_content?: string;
  html_description?: string;
  start_date?: string | null;
  due_date?: string | null;
  start_date_time?: boolean;
  due_date_time?: boolean;
  date_created?: string;
  date_updated?: string;
  date_closed?: string | null;
  date_done?: string | null;
  date_archived?: string | null;
  creator?: ClickupUser;
  assignees?: ClickupUser[];
  tags?: { name: string; tag_fg?: string; tag_bg?: string }[];
  custom_fields?: ClickupField[];
  attachments?: ClickupAttachment[];
  [key: string]: unknown;
};
export type ClickupList = {
  id: string;
  name: string;
  content?: string;
  statuses?: ClickupStatus[];
  space?: { id: string };
  folder?: { id: string };
  archived?: boolean;
  [key: string]: unknown;
};
export type Destination = { key: string; name: string; id?: string };
export type StatusMapping = {
  id?: string;
  name?: string;
  category?: 'active' | 'completed';
  color?: string;
};
export type FieldMapping = {
  id?: string;
  name?: string;
  type?: 'text' | 'number' | 'currency' | 'date' | 'checkbox' | 'select';
  skip?: boolean;
};
export type ListMapping = {
  sourceListId: string;
  project: Destination;
  list: Destination;
  statusMapping?: Record<string, StatusMapping>;
  fieldMapping?: Record<string, FieldMapping>;
};
export type ImportConfig = {
  assigneeMapping?: Record<string, string | null>;
  workspaceId: string;
  subtasks?: 'nest' | 'flatten' | 'exclude';
  lists: ListMapping[];
};
export type ClickupListView = {
  columns?: {
    fields?: {
      field: string;
      idx?: number;
      width?: number;
      hidden?: boolean;
      calculation?: { func?: string };
    }[];
  };
  grouping?: { field?: string };
};
export type ClickupViewsResponse = {
  required_views?: { list?: ClickupListView | null } | null;
  views?: (ClickupListView & { type?: string })[];
};
export type SnapshotList = {
  mapping: ListMapping;
  source: ClickupList;
  fields: ClickupField[];
  view: ClickupListView | null;
  tasks: { task: ClickupTask; comments: ClickupComment[] }[];
};
export type ImportSnapshot = {
  hierarchy: { spaces: JsonObject[]; folders: JsonObject[]; lists: JsonObject[] };
  lists: SnapshotList[];
};
export type ImportReport = {
  dryRun: boolean;
  workspaceId: string;
  spaces: number;
  folders: number;
  discoveredLists: number;
  lists: {
    sourceId: string;
    target: string;
    tasks: number;
    archived: number;
    completed: number;
    subtasks: number;
    comments: number;
    attachments: number;
    numericTotals: Record<string, string>;
  }[];
  subtasksByDestination: { target: string; nested: number; fallbacks: number }[];
  formulas: {
    sourceId: string;
    target: string;
    name: string;
    expression: string | null;
    fallbackReason: string | null;
  }[];
  statuses: {
    target: string;
    order: { name: string; category: string }[];
    removableDefaults: string[];
  }[];
  layouts: {
    target: string;
    sourceId: string | null;
    visibleColumns: {
      builtin: BuiltinColumn | null;
      fieldId: string | null;
      name: string;
      width: number | null;
      aggregation: AggregationType;
    }[];
  }[];
  imported: number;
  skipped: number;
  warnings: string[];
};
