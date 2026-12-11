import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage } from './error-message';
import { ApiError } from './api';
export function showError(error: Error) {
  toast.error(errorMessage(error), {
    description: error instanceof ApiError ? error.errorCode : undefined,
  });
}
export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: showError }),
  mutationCache: new MutationCache({ onError: showError }),
  defaultOptions: {
    queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
export const keys = {
  overview: ['workspace-overview'] as const,
  task: (id: string) => ['task', id] as const,
  taskSearch: ['task-search'] as const,
  comments: (id: string) => ['comments', id] as const,
  activity: (id: string) => ['activity', id] as const,
  attachments: (id: string) => ['attachments', id] as const,
  projects: ['projects'] as const,
  lists: (id: string) => ['lists', id] as const,
  tasks: (id: string) => ['tasks', id] as const,
  fields: (id: string) => ['fields', id] as const,
  tags: (id: string) => ['tags', id] as const,
};

export async function refreshTaskSearch(client: QueryClient) {
  const filters = { queryKey: keys.taskSearch };
  // A search started before the write may still be fetching its first page.
  await client.cancelQueries(filters);
  await client.invalidateQueries(filters);
}
