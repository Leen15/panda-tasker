import { intlLocale } from '@/lib/i18n';
import { t } from '@/lib/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { acquireMutationLock } from '@/lib/mutation-lock';
import { keys, showError } from '@/lib/query-client';
import type { TaskDetail, TaskQueryResult } from '@/lib/types';
export function timestamp(value: string) {
  return new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value)
  );
}
export function useRefreshTask(task: TaskDetail) {
  const client = useQueryClient();
  return async () => {
    const release = await acquireMutationLock(`list-${task.listId}`);
    try {
      await client.cancelQueries({ queryKey: keys.task(task.id) });
      // Let an initial list load finish; cancelling it without cached data leaves it pending.
      if (client.getQueryData(keys.tasks(task.listId)))
        await client.cancelQueries({ queryKey: keys.tasks(task.listId) });
      else await client.invalidateQueries({ queryKey: keys.tasks(task.listId) });
      const fresh = await api.task(task.id);
      client.setQueryData(keys.task(task.id), fresh);
      client.setQueriesData<TaskQueryResult>({ queryKey: keys.tasks(task.listId) }, (previous) =>
        previous
          ? { ...previous, tasks: previous.tasks.map((row) => (row.id === task.id ? fresh : row)) }
          : previous
      );
      await client.invalidateQueries({
        queryKey: keys.tasks(task.listId),
        predicate: (query) => query.state.data === undefined,
      });
      await client.invalidateQueries({ queryKey: keys.activity(task.id) });
    } catch (error) {
      showError(error instanceof Error ? error : new Error(t('m185')));
      void client.invalidateQueries({ queryKey: keys.task(task.id) });
      void client.invalidateQueries({ queryKey: keys.tasks(task.listId) });
    } finally {
      release();
    }
  };
}
