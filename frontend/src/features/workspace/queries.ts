import { acquireMutationLock } from '@/lib/mutation-lock';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { byPosition } from '@/lib/format';
import { keys, refreshTaskSearch } from '@/lib/query-client';
import type { Project, TaskList, WorkspaceOverview } from '@/lib/types';

export function useProjects() {
  return useQuery({ queryKey: keys.projects, queryFn: ({ signal }) => api.projects(signal) });
}
export function projectRouteReference(client: QueryClient, projectId: string) {
  return (
    client.getQueryData<Project[]>(keys.projects)?.find((project) => project.id === projectId)
      ?.code ??
    client
      .getQueryData<WorkspaceOverview>(keys.overview)
      ?.projects.find((project) => project.id === projectId)?.code ??
    projectId
  );
}
export function useProjectReference(reference: string) {
  const projects = useProjects();
  const known = projects.data?.find(
    ({ id, code }) => id === reference || code === reference.toUpperCase()
  );
  const resolved = useQuery({
    queryKey: ['project-reference', reference],
    queryFn: ({ signal }) => api.project(reference, signal),
    enabled: !known && !projects.isPending,
  });
  return {
    data: known ?? resolved.data,
    isError: !known && resolved.isError,
    refetch: resolved.refetch,
  };
}
export function useLists(projectId: string) {
  return useQuery({
    queryKey: keys.lists(projectId),
    queryFn: ({ signal }) => api.lists(projectId, signal),
    enabled: !!projectId,
  });
}
export function useProjectChange() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['project-change'],
    mutationFn: ({
      id,
      archive,
      ...changes
    }: { id: string; archive?: boolean } & Partial<Pick<Project, 'name' | 'color' | 'code'>>) =>
      archive ? api.archiveProject(id) : api.updateProject(id, changes),
    onMutate: async ({ id, name, color, archive }) => {
      const release = await acquireMutationLock(`project-${id}`);
      await client.cancelQueries({ queryKey: keys.projects });
      const previous = client.getQueryData<Project[]>(keys.projects);
      client.setQueryData<Project[]>(keys.projects, (rows) =>
        rows?.flatMap((p) => {
          if (p.id !== id) return [p];
          if (archive) return [];
          return [{ ...p, name: name ?? p.name, color: color ?? p.color }];
        })
      );
      return { previous, release };
    },
    onSettled: (_data, _error, _input, context) => {
      context?.release();
      void client.invalidateQueries({ queryKey: keys.overview });
    },
    onError: (_error, input, context) => {
      const previous = context?.previous?.find((p) => p.id === input.id);
      if (!previous) return;
      client.setQueryData<Project[]>(keys.projects, (rows) => {
        if (!rows?.some((p) => p.id === input.id))
          return [...(rows ?? []), previous].sort(byPosition);
        return rows.map((p) =>
          p.id === input.id
            ? {
                ...p,
                ...(input.name !== undefined ? { name: previous.name } : {}),
                ...(input.color !== undefined ? { color: previous.color } : {}),
              }
            : p
        );
      });
    },
    onSuccess: (project, input) => {
      client.setQueryData<Project[]>(keys.projects, (rows) =>
        rows?.flatMap((p) => {
          if (p.id !== project.id) return [p];
          if (project.archivedAt) return [];
          return [
            {
              ...p,
              ...(input.name !== undefined ? { name: project.name } : {}),
              ...(input.color !== undefined ? { color: project.color } : {}),
              ...(input.code !== undefined ? { code: project.code } : {}),
            },
          ];
        })
      );
      if (input.name !== undefined || input.code !== undefined) void refreshTaskSearch(client);
      // Projects missing from keys.projects (e.g. archived ones opened directly) render from these records.
      void client.invalidateQueries({
        queryKey: ['project-reference'],
        predicate: (query) => (query.state.data as Project | undefined)?.id === project.id,
      });
      if (input.code !== undefined) {
        void client.invalidateQueries({
          queryKey: ['task'],
          predicate: (query) =>
            (query.state.data as { projectId?: string } | undefined)?.projectId === project.id,
        });
        const lists = client.getQueryData<TaskList[]>(keys.lists(project.id));
        for (const list of lists ?? [])
          void client.invalidateQueries({ queryKey: keys.tasks(list.id) });
      }
    },
  });
}
export function useListChange(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['list-change', projectId],
    mutationFn: ({
      id,
      archive,
      ...changes
    }: {
      id: string;
      archive?: boolean;
      name?: string;
      description?: string;
      viewConfig?: TaskList['viewConfig'];
    }) => (archive ? api.archiveList(id) : api.updateList(id, changes)),
    onMutate: async ({ id, archive, ...changes }) => {
      const release = await acquireMutationLock(`list-${id}`);
      await client.cancelQueries({ queryKey: keys.lists(projectId) });
      const previous = client.getQueryData<TaskList[]>(keys.lists(projectId));
      client.setQueryData<TaskList[]>(keys.lists(projectId), (rows) =>
        rows?.flatMap((list) =>
          list.id !== id ? [list] : archive ? [] : [{ ...list, ...changes }]
        )
      );
      return { previous, release };
    },
    onSettled: (_data, _error, _input, context) => {
      context?.release();
      void client.invalidateQueries({ queryKey: keys.overview });
    },
    onError: (_error, input, context) => {
      const previous = context?.previous?.find((l) => l.id === input.id);
      if (!previous) return;
      client.setQueryData<TaskList[]>(keys.lists(projectId), (rows) => {
        if (!rows?.some((l) => l.id === input.id))
          return [...(rows ?? []), previous].sort(byPosition);
        return rows.map((l) =>
          l.id === input.id
            ? {
                ...l,
                ...(input.name !== undefined ? { name: previous.name } : {}),
                ...(input.description !== undefined ? { description: previous.description } : {}),
                ...(input.viewConfig !== undefined ? { viewConfig: previous.viewConfig } : {}),
              }
            : l
        );
      });
    },
    onSuccess: (list, input) => {
      client.setQueryData<TaskList[]>(keys.lists(projectId), (rows) =>
        rows?.flatMap((row) => {
          if (row.id !== list.id) return [row];
          if (list.archivedAt) return [];
          // Merge only changed properties so another inline edit is not overwritten.
          return [
            {
              ...row,
              ...(input.name !== undefined ? { name: list.name } : {}),
              ...(input.description !== undefined ? { description: list.description } : {}),
              ...(input.viewConfig ? { viewConfig: list.viewConfig } : {}),
            },
          ];
        })
      );
      if (input.name !== undefined) void refreshTaskSearch(client);
    },
  });
}
