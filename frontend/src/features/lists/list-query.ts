import { useContext } from '../users/queries';
import { useEffect, useMemo } from 'react';
import { readTaskQuery } from '@/lib/view-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import type { CustomField, TaskList, TaskQuery } from '@/lib/types';
export function useListQuery(list: TaskList, fields?: CustomField[]) {
  const context = useContext();
  const search = useRouterState({ select: (state) => state.location.search });
  const navigate = useNavigate();
  const views = 'views' in search ? search.views : undefined;
  const storedQuery = useMemo(
    () =>
      views?.[list.id] ??
      readTaskQuery({
        ...list.viewConfig.filters,
        sort: list.viewConfig.sort,
        groupByStatus: list.viewConfig.groupByStatus,
      }) ??
      {},
    [views, list.id, list.viewConfig.filters, list.viewConfig.sort, list.viewConfig.groupByStatus]
  );
  const isAvailableField = (id: string) =>
    list.columns.some((column) => column.fieldId === id) &&
    (!fields || fields.some((field) => field.id === id && !field.archivedAt));
  const query: TaskQuery = {
    ...storedQuery,
    assignedToMe: undefined,
    assigneeIds:
      storedQuery.assignedToMe && context.data ? [context.data.userId] : storedQuery.assigneeIds,
    ...(storedQuery.statusIds
      ? {
          statusIds: storedQuery.statusIds.filter((id) =>
            list.statuses.some((status) => status.id === id)
          ),
        }
      : {}),
    ...(storedQuery.fieldFilters
      ? {
          fieldFilters: storedQuery.fieldFilters.filter((filter) =>
            isAvailableField(filter.fieldId)
          ),
        }
      : {}),
    ...(storedQuery.sort
      ? {
          sort: storedQuery.sort.filter(
            (sort) =>
              list.columns.some((column) => column.builtin === sort.column) ||
              isAvailableField(sort.column)
          ),
        }
      : {}),
  };
  const setQuery = (next: TaskQuery) => {
    void navigate({
      to: '.',
      replace: true,
      search: (previous) => ({ ...previous, views: { ...previous.views, [list.id]: next } }),
    });
  };
  useEffect(() => {
    if (!storedQuery.assignedToMe || !context.data) return;
    void navigate({
      to: '.',
      replace: true,
      search: (previous) => ({
        ...previous,
        views: {
          ...previous.views,
          [list.id]: {
            ...storedQuery,
            assignedToMe: undefined,
            assigneeIds: [context.data.userId],
          },
        },
      }),
    });
  }, [storedQuery, context.data, navigate, list.id]);
  return { query, setQuery };
}
