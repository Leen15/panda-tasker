export type Project = {
  id: string;
  code: string;
  name: string;
  description: string;
  icon: string | null;
  color: string;
  position: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type Status = {
  id: string;
  listId: string;
  name: string;
  color: string;
  category: 'active' | 'completed';
  position: string;
};
export type Builtin =
  'title' | 'status' | 'tags' | 'start_date' | 'due_date' | 'created_at' | 'updated_at';
export type Aggregation = 'none' | 'sum' | 'avg' | 'min' | 'max' | 'count';
export type ListColumn = {
  id: string;
  builtin: Builtin | null;
  fieldId: string | null;
  isVisible: boolean;
  position: string;
  width: number | null;
  aggregation: Aggregation;
};
export type ViewConfig = {
  groupByStatus?: boolean;
  sort?: { column: string; direction: 'asc' | 'desc' }[];
  filters?: Record<string, unknown>;
  collapsedStatusIds?: string[];
};
export type TaskList = {
  id: string;
  projectId: string;
  name: string;
  description: string;
  position: string;
  viewConfig: ViewConfig;
  archivedAt: string | null;
  statuses: Status[];
  columns: ListColumn[];
  createdAt: string;
  updatedAt: string;
};
export type CustomField = {
  id: string;
  projectId: string;
  key: string;
  name: string;
  type: 'text' | 'number' | 'currency' | 'date' | 'checkbox' | 'select' | 'formula';
  config: {
    precision?: number;
    currency?: string;
    options?: { id: string; name: string; color: string }[];
  };
  formula: string | null;
  position: string;
  archivedAt: string | null;
};
export type Tag = {
  id: string;
  projectId: string;
  name: string;
  color: string;
  taskCount?: number;
};
export type FieldValue = string | boolean | null;
export type Task = {
  parentId: string | null;
  parentTitle: string | null;
  subtaskCount: number;
  groupStatusId: string;
  id: string;
  code: string;
  listId: string;
  statusId: string;
  title: string;
  hasDescription: boolean;
  descriptionPreview: string;
  position: string;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tagIds: string[];
  assigneeIds: string[];
  values: Record<string, FieldValue>;
  commentCount: number;
  attachmentCount: number;
};
export type TaskDetail = Task & {
  projectId: string;
  projectCode: string;
  description: string;
  createdBy: string;
  sourceSystem: string | null;
  sourceId: string | null;
};
export type AggregateValues = Record<string, string | null>;
export type TaskSearchResult = {
  id: string;
  code: string;
  title: string;
  descriptionPreview: string;
  projectName: string;
  listName: string;
  status: { name: string; color: string };
  archived: boolean;
  match: {
    source: 'code' | 'title' | 'description' | 'comment';
    excerpt: { before: string; text: string; after: string };
  };
};

export type TaskSearchPage = { results: TaskSearchResult[]; nextOffset: number | null };

export type TaskQueryResult = {
  tasks: Task[];
  total: number;
  limit: number;
  offset: number;
  aggregates: {
    total: AggregateValues;
    byStatus: Record<string, { count: number; values: AggregateValues }>;
  };
};
export type Anchor = { previousId?: string | null; nextId?: string | null };
export type TaskChanges = {
  parentId?: string | null;
  assigneeIds?: string[];
  description?: string;
  title?: string;
  statusId?: string;
  startDate?: string | null;
  dueDate?: string | null;
  values?: Record<string, FieldValue>;
};

export type TaskComment = {
  id: string;
  taskId: string;
  author: string;
  authorName?: string;
  body: string;
  editedAt: string | null;
  createdAt: string;
};
export type TaskActivity = {
  id: string;
  taskId: string;
  type: string;
  actor: string;
  origin: string;
  payload: Record<string, unknown>;
  createdAt: string;
};
export type TaskAttachment = {
  id: string;
  taskId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: string;
  uploadedBy: string;
  createdAt: string;
};

export type FieldFilter = {
  fieldId: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_empty' | 'is_not_empty';
  value?: FieldValue;
};
export type TaskQuery = {
  archived?: 'exclude' | 'only' | 'include';
  groupByStatus?: boolean;
  assigneeIds?: string[];
  assignedToMe?: boolean;
  search?: string;
  statusIds?: string[];
  statusCategory?: 'active' | 'completed';
  tagIds?: string[];
  tagMode?: 'any' | 'all' | 'none';
  dueFrom?: string;
  dueTo?: string;
  hasDueDate?: boolean;
  fieldFilters?: FieldFilter[];
  sort?: { column: string; direction: 'asc' | 'desc' }[];
};
export type BulkAction =
  | { type: 'add_assignees' | 'remove_assignees'; assigneeIds: string[] }
  | { type: 'set_status'; statusId?: string; statusByList?: Record<string, string> }
  | { type: 'add_tags' | 'remove_tags'; tagIds: string[] }
  | { type: 'move'; listId: string; statusId: string; anchor?: Anchor }
  | { type: 'duplicate' | 'archive' };
export type FieldInput = Pick<CustomField, 'name' | 'type' | 'config' | 'formula'>;

export type NotificationPreferences = {
  taskEmailMode: 'off' | 'assigned' | 'all';
  dueReminders: boolean;
  language: 'en' | 'it';
};
export type SystemSettings = {
  time: { value: string; source: 'env' | 'db' };
  daysBefore: { value: number[]; source: 'env' | 'db' };
  timezone: string;
};
export type User = NotificationPreferences & {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  projectIds?: string[];
  /** Explicit project_members row; administrators may have access without one. */
  isMember?: boolean;
  /** Effective project access for an active user; provided by the members endpoint. */
  hasAccess?: boolean;
};
export type UserContext = {
  actor: string;
  userId: string;
  email: string;
  name: string;
  isAdmin: boolean;
  logoutUrl: string | null;
};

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
