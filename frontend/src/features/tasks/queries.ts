import { t } from '@/lib/i18n';
import { acquireMutationLock } from '@/lib/mutation-lock';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys, refreshTaskSearch, showError } from '@/lib/query-client';
import { byPosition } from '@/lib/format';
import type { Anchor, TaskChanges, TaskQueryResult, TaskDetail, TaskQuery } from '@/lib/types';

async function loadTasks(listId: string, signal?: AbortSignal, query: TaskQuery = {}) {
  const first = await api.queryTasks(listId, 0, 1000, signal, query);
  const tasks = [...first.tasks];
  while (tasks.length < first.total) {
    const page = await api.queryTasks(listId, tasks.length, 1000, signal, query);
    if (!page.tasks.length) break;
    tasks.push(...page.tasks);
  }
  return { ...first, tasks };
}
export function useTasks(listId: string, query: TaskQuery = {}) {
  // Grouping is client-side; absent filters must share the unfiltered cache.
  const { groupByStatus: _grouping, ...filters } = query;
  const hasFilters = Object.values(filters).some((value) => value !== undefined);
  return useQuery({
    queryKey: hasFilters ? [...keys.tasks(listId), filters] : keys.tasks(listId),
    queryFn: ({ signal }) => loadTasks(listId, signal, filters),
  });
}
export type TaskAction =
  | {
      type: 'create';
      parentId?: string | null;
      title: string;
      statusId: string;
      temporaryId: string;
    }
  | { type: 'tags'; id: string; add?: string[]; remove?: string[] }
  | { type: 'duplicate'; id: string }
  | { type: 'update'; id: string; changes: TaskChanges }
  | { type: 'move'; id: string; ids?: string[]; statusId: string; anchor: Anchor };
export function useTaskActions(listId: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: ['task-change', listId],
    mutationFn: async (action: TaskAction) => {
      if (action.type === 'tags')
        return api.changeTags(action.id, { add: action.add, remove: action.remove });
      if (action.type === 'duplicate') return api.duplicateTask(action.id);
      if (action.type === 'create')
        return api.createTask(listId, action.statusId, action.title, action.parentId);
      if (action.type === 'update') return api.updateTask(action.id, action.changes);
      if (action.ids && action.ids.length > 1)
        return api.bulk(action.ids, {
          type: 'move',
          listId,
          statusId: action.statusId,
          anchor: action.anchor,
        });
      return api.moveTask(action.id, action.statusId, action.anchor);
    },
    onMutate: async (action) => {
      const release = await acquireMutationLock(`list-${listId}`);
      try {
        // A directly opened drawer can save before the underlying list has loaded.
        await client.ensureQueryData({
          queryKey: keys.tasks(listId),
          queryFn: ({ signal }) => loadTasks(listId, signal),
        });
        await client.cancelQueries({ queryKey: keys.tasks(listId) });
        if (action.type !== 'create')
          await client.cancelQueries({ queryKey: keys.task(action.id) });
      } catch (error) {
        release();
        throw error;
      }
      const previousDetail =
        action.type === 'create'
          ? undefined
          : client.getQueryData<TaskDetail>(keys.task(action.id));
      const optimistic = (task: TaskDetail): TaskDetail => {
        if (action.type === 'update')
          return {
            ...task,
            ...action.changes,
            values: { ...task.values, ...action.changes.values },
          };
        if (action.type === 'tags')
          return {
            ...task,
            tagIds: [...new Set([...task.tagIds, ...(action.add ?? [])])].filter(
              (id) => !action.remove?.includes(id)
            ),
          };
        return task;
      };
      if (previousDetail)
        client.setQueryData(keys.task(previousDetail.id), optimistic(previousDetail));
      const previous = client.getQueriesData<TaskQueryResult>({ queryKey: keys.tasks(listId) });
      client.setQueriesData<TaskQueryResult>({ queryKey: keys.tasks(listId) }, (result) => {
        if (!result) return result;
        let tasks = [...result.tasks];
        if (action.type === 'create') {
          const now = new Date().toISOString();
          tasks.push({
            id: action.temporaryId,
            code: '',
            listId,
            parentId: action.parentId ?? null,
            parentTitle: tasks.find((task) => task.id === action.parentId)?.title ?? null,
            subtaskCount: 0,
            groupStatusId: action.statusId,
            title: action.title,
            hasDescription: false,
            descriptionPreview: '',
            statusId: action.statusId,
            position: 'zz',
            startDate: null,
            dueDate: null,
            completedAt: null,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
            values: {},
            tagIds: [],
            assigneeIds: [],
            commentCount: 0,
            attachmentCount: 0,
          });
        }
        if (action.type === 'tags')
          tasks = tasks.map((task) =>
            task.id !== action.id
              ? task
              : {
                  ...task,
                  tagIds: [...new Set([...task.tagIds, ...(action.add ?? [])])].filter(
                    (id) => !action.remove?.includes(id)
                  ),
                }
          );
        if (action.type === 'update')
          tasks = tasks.map((task) =>
            task.id !== action.id
              ? task
              : { ...task, ...action.changes, values: { ...task.values, ...action.changes.values } }
          );
        if (action.type === 'move') {
          const ids = action.ids ?? [action.id];
          const moving = ids.flatMap((id) => {
            const task = tasks.find((task) => task.id === id);
            return task
              ? [{ ...task, statusId: task.parentId ? task.statusId : action.statusId }]
              : [];
          });
          tasks = tasks.filter((task) => !ids.includes(task.id));
          const previousIndex = tasks.findIndex((task) => task.id === action.anchor.previousId);
          const nextIndex = tasks.findIndex((task) => task.id === action.anchor.nextId);
          const index =
            previousIndex >= 0 ? previousIndex + 1 : nextIndex >= 0 ? nextIndex : tasks.length;
          tasks.splice(index, 0, ...moving);
        }
        const oldParentId =
          action.type === 'update'
            ? result.tasks.find((task) => task.id === action.id)?.parentId
            : null;
        const newParentId =
          action.type === 'create'
            ? action.parentId
            : action.type === 'update'
              ? action.changes.parentId
              : undefined;
        if (newParentId !== undefined && newParentId !== oldParentId)
          tasks = tasks.map((task) => ({
            ...task,
            subtaskCount:
              task.subtaskCount +
              (task.id === newParentId ? 1 : 0) -
              (task.id === oldParentId ? 1 : 0),
          }));
        return { ...result, tasks };
      });
      return { previous, previousDetail, release };
    },
    onSettled: (_data, _error, _input, context) => context?.release(),
    onError: async (_error, _input, context) => {
      if (context?.previousDetail)
        client.setQueryData(keys.task(context.previousDetail.id), context.previousDetail);
      for (const [key, value] of context?.previous ?? []) client.setQueryData(key, value);
      // Cancelled first loads have no snapshot to restore and must be restarted.
      await client.invalidateQueries({
        queryKey: keys.tasks(listId),
        predicate: (query) => query.state.data === undefined,
      });
    },
    onSuccess: async (task, action, context) => {
      void refreshTaskSearch(client);
      if ('tasks' in task) {
        const saved = new Map(task.tasks.map((row) => [row.id, row]));
        client.setQueriesData<TaskQueryResult>({ queryKey: keys.tasks(listId) }, (result) =>
          result
            ? {
                ...result,
                tasks: result.tasks.map((row) => saved.get(row.id) ?? row).sort(byPosition),
              }
            : result
        );
        for (const row of task.tasks) {
          void client.invalidateQueries({ queryKey: keys.task(row.id) });
          void client.invalidateQueries({ queryKey: keys.activity(row.id) });
        }
        await client.invalidateQueries({
          queryKey: keys.tasks(listId),
          predicate: (query) => query.queryKey.length > 2,
        });
        try {
          const summary = await api.queryTasks(listId, 0, 1);
          client.setQueryData<TaskQueryResult>(keys.tasks(listId), (result) =>
            result ? { ...result, total: summary.total, aggregates: summary.aggregates } : result
          );
        } catch (error) {
          showError(error instanceof Error ? error : new Error(t('m203')));
          await client.invalidateQueries({ queryKey: keys.tasks(listId) });
        }
        return;
      }
      client.setQueryData(keys.task(task.id), task);
      if (
        action.type === 'create' ||
        action.type === 'duplicate' ||
        (action.type === 'update' && action.changes.parentId !== undefined)
      ) {
        const previousParent = context?.previousDetail?.parentId;
        for (const id of new Set([task.parentId, previousParent]))
          if (id) void client.invalidateQueries({ queryKey: keys.task(id) });
      }
      if (action.type === 'tags' || action.type === 'duplicate')
        void client.invalidateQueries({ queryKey: keys.tags(task.projectId) });
      void client.invalidateQueries({ queryKey: keys.activity(task.id) });
      client.setQueriesData<TaskQueryResult>({ queryKey: keys.tasks(listId) }, (result) =>
        result
          ? {
              ...result,
              tasks: (action.type === 'duplicate' ? [...result.tasks, task] : result.tasks)
                .map((row) =>
                  row.id === (action.type === 'create' ? action.temporaryId : task.id)
                    ? task
                    : action.type === 'duplicate' && row.id === task.parentId
                      ? { ...row, subtaskCount: row.subtaskCount + 1 }
                      : row
                )
                .sort(byPosition),
            }
          : result
      );
      await client.invalidateQueries({
        queryKey: keys.tasks(listId),
        predicate: (query) => query.queryKey.length > 2,
      });
      // Keep edited rows in cache; fetch only authoritative counts and aggregates.
      // A failure here must not roll back a task the server already saved.
      try {
        const summary = await api.queryTasks(listId, 0, 1);
        client.setQueryData<TaskQueryResult>(keys.tasks(listId), (result) =>
          result ? { ...result, total: summary.total, aggregates: summary.aggregates } : result
        );
      } catch (error) {
        showError(error instanceof Error ? error : new Error(t('m203')));
        await client.invalidateQueries({ queryKey: keys.tasks(listId) });
      }
    },
  });
  return {
    ...mutation,
    mutateAsync: mutation.mutateAsync as <Action extends TaskAction>(
      action: Action
    ) => Promise<
      Action extends { type: 'move' }
        ? Awaited<ReturnType<typeof mutation.mutateAsync>>
        : TaskDetail
    >,
  };
}
