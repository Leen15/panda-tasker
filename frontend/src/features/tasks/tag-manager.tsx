import { colorLabel, formatCount, formatTaskCount } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { COLORS, colorValue } from '@/lib/format';
import type { Tag, TaskDetail, TaskQueryResult } from '@/lib/types';
import { InlineEdit } from '../shared/inline-edit';
import { Loading, QueryError } from '../shared/feedback';

export function TagManager({
  projectId,
  onClose,
  initialTagId,
}: {
  projectId: string;
  onClose: () => void;
  initialTagId?: string;
}) {
  const client = useQueryClient();
  const tags = useQuery({
    queryKey: keys.tags(projectId),
    queryFn: () => api.tags(projectId),
    staleTime: 0,
  });
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const mutation = useMutation({
    mutationFn: async (action: { tag: Tag; changes?: { name?: string; color?: string } }) => {
      if (action.changes) {
        const updated = await api.updateTag(action.tag.id, action.changes);
        client.setQueryData<Tag[]>(keys.tags(projectId), (rows) =>
          rows?.map((tag) => (tag.id === updated.id ? { ...tag, ...updated } : tag))
        );
      } else {
        await api.deleteTag(action.tag.id);
        client.setQueryData<Tag[]>(keys.tags(projectId), (rows) =>
          rows?.filter((tag) => tag.id !== action.tag.id)
        );
        client.setQueriesData<TaskQueryResult>({ queryKey: ['tasks'] }, (result) =>
          result
            ? {
                ...result,
                tasks: result.tasks.map((task) => ({
                  ...task,
                  tagIds: task.tagIds.filter((id) => id !== action.tag.id),
                })),
              }
            : result
        );
        client.setQueriesData<TaskDetail>({ queryKey: ['task'] }, (task) =>
          task ? { ...task, tagIds: task.tagIds.filter((id) => id !== action.tag.id) } : task
        );
        setDeleting(null);
      }
      // Tag names affect sorting; deletion affects filtered membership and counts.
      await client.invalidateQueries({
        queryKey: ['tasks'],
        predicate: (query) => query.queryKey.length > 2,
      });
      await client.invalidateQueries({ queryKey: keys.tags(projectId) });
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={(event) => {
          if (initialTagId) {
            event.preventDefault();
            document.getElementById(`manage-tag-${initialTagId}`)?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('m257')}</DialogTitle>
          <DialogDescription>{t('m261')} </DialogDescription>
        </DialogHeader>
        {tags.isPending && <Loading />}
        {tags.isError && <QueryError retry={tags.refetch} />}
        {tags.data?.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('m262')} </p>
        )}
        <div className="divide-y">
          {tags.data?.map((tag) => (
            <section
              id={`manage-tag-${tag.id}`}
              tabIndex={-1}
              key={tag.id}
              aria-label={t('m263', { v0: tag.name })}
              className="space-y-3 py-4 outline-none focus:bg-accent/30"
            >
              <div className="flex items-center gap-3">
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: colorValue(tag.color) }}
                />
                <InlineEdit
                  label={t('m264', { v0: tag.name })}
                  value={tag.name}
                  maxLength={100}
                  disabled={mutation.isPending}
                  onSave={(name) => mutation.mutateAsync({ tag, changes: { name } })}
                  className="min-w-0 flex-1 font-medium"
                />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatTaskCount(tag.taskCount ?? 0)}{' '}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('m266', { v0: tag.name })}
                  disabled={mutation.isPending}
                  onClick={() => setDeleting(tag)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              <div
                role="group"
                aria-label={t('m150', { v0: tag.name })}
                className="flex flex-wrap items-center gap-2 pl-1"
              >
                <span className="mr-1 text-xs text-muted-foreground">{t('m267')}</span>
                {COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={t('m268', { v0: colorLabel(color), v1: tag.name })}
                    aria-pressed={tag.color === color}
                    disabled={mutation.isPending}
                    className="flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background aria-pressed:ring-2 aria-pressed:ring-ring"
                    style={{ background: colorValue(color) }}
                    onClick={() => {
                      void mutation.mutateAsync({ tag, changes: { color } }).catch(() => {});
                    }}
                  >
                    <span className="sr-only">{color}</span>
                    {tag.color === color && <Check className="size-3.5 text-black" />}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
        <p
          role="status"
          className={`text-xs ${mutation.isError ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {mutation.isPending ? t('m050') : mutation.isError ? t('m269') : t('m270')}
        </p>
        <AlertDialog
          open={!!deleting}
          onOpenChange={(open) => {
            if (!open && !mutation.isPending) setDeleting(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('m271')}
                {deleting?.name}
                {t('m272')}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t('m273')} {formatCount(deleting?.taskCount ?? 0)} {t('m274')}{' '}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={mutation.isPending}>{t('m086')}</AlertDialogCancel>
              <AlertDialogAction
                disabled={mutation.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  if (deleting) void mutation.mutateAsync({ tag: deleting }).catch(() => {});
                }}
              >
                {t('m275')}{' '}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
