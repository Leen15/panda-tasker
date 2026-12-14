import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { t } from '@/lib/i18n';
import type { Task } from '@/lib/types';

export function TaskDeleteDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const mutation = useMutation({
    mutationFn: async () => {
      // Resolve the destination before deleting the detail resource.
      const detail = await api.task(task.id);
      await api.deleteTask(task.id);
      await navigate({
        to: '/projects/$projectId/lists/$listId',
        params: { projectId: detail.projectCode, listId: detail.listId },
        search: (previous) => ({ ...previous, task: undefined }),
        resetScroll:
          pathname !== `/projects/${detail.projectCode}/lists/${detail.listId}` &&
          pathname !== `/projects/${detail.projectId}/lists/${detail.listId}`,
      });
      return detail.projectId;
    },
    onSuccess: async (projectId) => {
      void client.invalidateQueries({ queryKey: keys.tags(projectId) });
      client.removeQueries({ queryKey: keys.task(task.id) });
      await client.invalidateQueries({ queryKey: keys.tasks(task.listId) });
      if (task.parentId) void client.invalidateQueries({ queryKey: keys.task(task.parentId) });
      onClose();
    },
  });
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('deleteTaskTitle', { title: task.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t('deleteTaskDescription')}</AlertDialogDescription>
        </AlertDialogHeader>
        {mutation.isError && <p role="alert">{t('m284')}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>{t('m086')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={mutation.isPending}
            onClick={(event) => {
              event.preventDefault();
              mutation.mutate();
            }}
          >
            {t('deleteTask')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
