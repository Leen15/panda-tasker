import { codeMessage } from './error-message';
import { t } from '@/lib/i18n';
import type {
  WorkspaceOverview,
  NotificationPreferences,
  SystemSettings,
  User,
  UserContext,
  TaskQuery,
  BulkAction,
  Task,
  FieldInput,
  TaskComment,
  TaskActivity,
  TaskAttachment,
  Anchor,
  CustomField,
  ListColumn,
  Project,
  Status,
  Tag,
  TaskChanges,
  TaskDetail,
  TaskList,
  TaskQueryResult,
  TaskSearchPage,
  ViewConfig,
} from './types';

export class ApiError extends Error {
  constructor(
    public errorCode: string,
    message: string,
    public status: number
  ) {
    super(codeMessage(errorCode));
    void message;
    this.name = 'ApiError';
  }
}
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('NETWORK_ERROR', t('m001'), 0);
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as {
      errorCode?: string;
      message?: string | string[];
    };
    throw new ApiError(
      error.errorCode ?? 'HTTP_ERROR',
      Array.isArray(error.message)
        ? error.message.join(', ')
        : (error.message ?? response.statusText),
      response.status
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export const api = {
  searchTasks: (query: string, offset: number, signal?: AbortSignal) =>
    request<TaskSearchPage>(
      `/tasks/search?${new URLSearchParams({ q: query, offset: String(offset) })}`,
      'GET',
      undefined,
      signal
    ),
  overview: (signal?: AbortSignal) =>
    request<WorkspaceOverview>('/projects/overview', 'GET', undefined, signal),
  task: (id: string, signal?: AbortSignal) =>
    request<TaskDetail>(`/tasks/${id}`, 'GET', undefined, signal),
  list: (id: string, signal?: AbortSignal) =>
    request<TaskList>(`/lists/${id}`, 'GET', undefined, signal),
  notificationPreferences: () => request<NotificationPreferences>('/users/me/notifications'),
  saveNotificationPreferences: (changes: Partial<NotificationPreferences>) =>
    request<NotificationPreferences>('/users/me/notifications', 'PATCH', changes),
  systemSettings: () => request<SystemSettings>('/admin/system-settings'),
  saveSystemSettings: (changes: { time?: string | null; daysBefore?: number[] | null }) =>
    request<SystemSettings>('/admin/system-settings', 'PUT', changes),
  context: () => request<UserContext>('/context'),
  users: () => request<User[]>('/users'),
  updateUser: (id: string, changes: { isAdmin?: boolean; isActive?: boolean }) =>
    request<User>(`/users/${id}`, 'PATCH', changes),
  setMemberships: (id: string, projectIds: string[]) =>
    request(`/users/${id}/memberships`, 'PUT', { projectIds }),
  members: (id: string) => request<User[]>(`/projects/${id}/members`),
  createTag: (projectId: string, name: string, color: string) =>
    request<Tag>(`/projects/${projectId}/tags`, 'POST', { name, color }),
  updateTag: (id: string, changes: { name?: string; color?: string }) =>
    request<Tag>(`/tags/${id}`, 'PATCH', changes),
  deleteTag: (id: string) => request<void>(`/tags/${id}`, 'DELETE'),
  changeTags: (id: string, changes: { add?: string[]; remove?: string[] }) =>
    request<TaskDetail>(`/tasks/${id}/tags`, 'POST', changes),
  duplicateTask: (id: string) => request<TaskDetail>(`/tasks/${id}/duplicate`, 'POST', {}),
  comments: (id: string) => request<TaskComment[]>(`/tasks/${id}/comments`),
  createComment: (id: string, body: string) =>
    request<TaskComment>(`/tasks/${id}/comments`, 'POST', { body }),
  updateComment: (id: string, body: string) =>
    request<TaskComment>(`/comments/${id}`, 'PATCH', { body }),
  deleteComment: (id: string) => request<void>(`/comments/${id}`, 'DELETE'),
  activity: (id: string) => request<TaskActivity[]>(`/tasks/${id}/activity`),
  attachments: (id: string) => request<TaskAttachment[]>(`/tasks/${id}/attachments`),
  deleteAttachment: (id: string) => request<void>(`/attachments/${id}`, 'DELETE'),
  uploadAttachment: async (id: string, file: File): Promise<TaskAttachment> => {
    const query = new URLSearchParams({
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
    });
    const response = await fetch(`/api/tasks/${id}/attachments?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    if (!response.ok) {
      const error = (await response.json()) as { errorCode: string; message: string };
      throw new ApiError(error.errorCode, error.message, response.status);
    }
    return response.json() as Promise<TaskAttachment>;
  },
  projects: (signal?: AbortSignal) => request<Project[]>('/projects', 'GET', undefined, signal),
  project: (reference: string, signal?: AbortSignal) =>
    request<Project>(`/projects/${encodeURIComponent(reference)}`, 'GET', undefined, signal),
  createProject: (name: string, color?: string, code?: string) =>
    request<Project>('/projects', 'POST', { name, color, code }),
  moveProject: (id: string, anchor: Anchor) =>
    request<Project>(`/projects/${id}/move`, 'POST', { anchor }),
  updateProject: (id: string, changes: Partial<Pick<Project, 'name' | 'color' | 'code'>>) =>
    request<Project>(`/projects/${id}`, 'PATCH', changes),
  archiveProject: (id: string) => request<Project>(`/projects/${id}/archive`, 'POST'),
  lists: (id: string, signal?: AbortSignal) =>
    request<TaskList[]>(`/projects/${id}/lists`, 'GET', undefined, signal),
  createList: (projectId: string, name: string) =>
    request<TaskList>('/lists', 'POST', { projectId, name }),
  updateList: (
    id: string,
    changes: { name?: string; description?: string; viewConfig?: ViewConfig }
  ) => request<TaskList>(`/lists/${id}`, 'PATCH', changes),
  archiveList: (id: string) => request<TaskList>(`/lists/${id}/archive`, 'POST'),
  createStatus: (
    id: string,
    changes: { name: string; color?: string; category?: Status['category'] }
  ) => request<Status>(`/lists/${id}/statuses`, 'POST', changes),
  updateStatus: (
    id: string,
    changes: Partial<Pick<Status, 'name' | 'color' | 'category'>> & { anchor?: Anchor }
  ) => request<Status>(`/statuses/${id}`, 'PATCH', changes),
  deleteStatus: (id: string, replacementStatusId?: string) =>
    request<void>(`/statuses/${id}/delete`, 'POST', { replacementStatusId }),
  updateColumn: (
    listId: string,
    id: string,
    changes: Partial<Pick<ListColumn, 'isVisible' | 'width' | 'aggregation'>> & { anchor?: Anchor }
  ) => request<ListColumn>(`/lists/${listId}/columns/${id}`, 'PATCH', changes),
  bulk: (taskIds: string[], action: BulkAction) =>
    request<{ tasks: Task[]; deletedIds: string[] }>('/tasks/bulk', 'POST', { taskIds, action }),
  createField: (projectId: string, input: FieldInput, visibleInListId: string) =>
    request<CustomField>(`/projects/${projectId}/fields`, 'POST', { ...input, visibleInListId }),
  updateField: (
    id: string,
    input: Omit<FieldInput, 'type' | 'formula'> & { formula?: string | null }
  ) => request<CustomField>(`/fields/${id}`, 'PATCH', input),
  deleteField: (id: string) => request<void>(`/fields/${id}`, 'DELETE'),
  fields: (id: string, signal?: AbortSignal) =>
    request<CustomField[]>(`/projects/${id}/fields`, 'GET', undefined, signal),
  tags: (id: string, signal?: AbortSignal) =>
    request<Tag[]>(`/projects/${id}/tags`, 'GET', undefined, signal),
  queryTasks: (id: string, offset = 0, limit = 1000, signal?: AbortSignal, query: TaskQuery = {}) =>
    request<TaskQueryResult>(
      `/lists/${id}/tasks/query`,
      'POST',
      { ...query, offset, limit },
      signal
    ),
  createTask: (listId: string, statusId: string, title: string, parentId?: string | null) =>
    request<TaskDetail>('/tasks', 'POST', { listId, statusId, title, parentId }),
  deleteTask: (id: string) => request<void>(`/tasks/${id}`, 'DELETE'),
  updateTask: (id: string, changes: TaskChanges) =>
    request<TaskDetail>(`/tasks/${id}`, 'PATCH', changes),
  moveList: (id: string, projectId: string, anchor?: Anchor) =>
    request<TaskList>(`/lists/${id}/move`, 'POST', { projectId, anchor }),
  moveTaskToList: (id: string, listId: string, statusId: string) =>
    request<TaskDetail>(`/tasks/${id}/move`, 'POST', { listId, statusId }),
  moveTask: (id: string, statusId: string, anchor: Anchor) =>
    request<TaskDetail>(`/tasks/${id}/move`, 'POST', { statusId, anchor }),
};
