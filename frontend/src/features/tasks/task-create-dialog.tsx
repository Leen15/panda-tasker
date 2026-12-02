import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n';
import type { TaskList } from '@/lib/types';
import { useTaskActions } from './queries';

export function TaskCreateDialog({
  list,
  statusId,
  onClose,
}: {
  list: TaskList;
  statusId: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const create = useTaskActions(list.id);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !create.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('newTask')}</DialogTitle>
          <DialogDescription>
            {list.name} · {list.statuses.find((status) => status.id === statusId)?.name}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim() || create.isPending) return;
            void create
              .mutateAsync({
                type: 'create',
                title: title.trim(),
                statusId,
                temporaryId: crypto.randomUUID(),
              })
              .then(onClose)
              .catch(() => {});
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="create-task-title">{t('m313')}</Label>
            <Input
              id="create-task-title"
              autoFocus
              value={title}
              maxLength={500}
              disabled={create.isPending}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          {create.isError && (
            <p role="alert" className="text-xs text-destructive">
              {t('m189')}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={create.isPending} onClick={onClose}>
              {t('m086')}
            </Button>
            <Button type="submit" disabled={!title.trim() || create.isPending}>
              {create.isPending ? t('m050') : t('m190')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
