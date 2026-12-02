import { CompactSelect } from '../shared/compact-select';
import { t } from '@/lib/i18n';
import { acquireMutationLock } from '@/lib/mutation-lock';
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { byPosition, COLORS, colorValue, colorLabel } from '@/lib/format';
import type { Anchor, Status, TaskList } from '@/lib/types';
import { InlineEdit } from '../shared/inline-edit';

type StatusAction =
  | { type: 'create'; name: string; temporaryId: string }
  | {
      type: 'update';
      id: string;
      changes: Partial<Pick<Status, 'name' | 'color' | 'category'>>;
      anchor?: Anchor;
      targetIndex?: number;
    }
  | { type: 'delete'; id: string; replacementStatusId?: string };
export function StatusManager({ list, trigger }: { list: TaskList; trigger?: ReactNode }) {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacement, setReplacement] = useState('');
  const change = useMutation({
    mutationKey: ['statuses', list.id],
    mutationFn: async (action: StatusAction): Promise<Status | void> => {
      if (action.type === 'create') return api.createStatus(list.id, { name: action.name });
      if (action.type === 'delete') return api.deleteStatus(action.id, action.replacementStatusId);
      return api.updateStatus(action.id, { ...action.changes, anchor: action.anchor });
    },
    onMutate: async (action) => {
      const release = await acquireMutationLock(`list-${list.id}`);
      await client.cancelQueries({ queryKey: keys.lists(list.projectId) });
      const previous = client.getQueryData<TaskList[]>(keys.lists(list.projectId));
      client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
        rows?.map((row) => {
          if (row.id !== list.id) return row;
          let statuses = [...row.statuses];
          if (action.type === 'create')
            statuses.push({
              id: action.temporaryId,
              listId: list.id,
              name: action.name,
              color: 'slate',
              category: 'active',
              position: 'zz',
            });
          if (action.type === 'delete') statuses = statuses.filter((s) => s.id !== action.id);
          if (action.type === 'update') {
            statuses = statuses.map((s) => (s.id === action.id ? { ...s, ...action.changes } : s));
            if (action.targetIndex !== undefined) {
              const index = statuses.findIndex((s) => s.id === action.id);
              const [status] = statuses.splice(index, 1);
              statuses.splice(action.targetIndex, 0, status);
            }
          }
          return { ...row, statuses };
        })
      );
      return { previous, release };
    },
    onSettled: (_data, _error, _input, context) => context?.release(),
    onError: (_error, _input, context) => {
      const previous = context?.previous?.find((l) => l.id === list.id);
      if (previous)
        client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
          rows?.map((l) => (l.id === list.id ? { ...l, statuses: previous.statuses } : l))
        );
    },
    onSuccess: async (status, action) => {
      if (status)
        client.setQueryData<TaskList[]>(keys.lists(list.projectId), (rows) =>
          rows?.map((row) =>
            row.id !== list.id
              ? row
              : {
                  ...row,
                  statuses: row.statuses
                    .map((s) =>
                      s.id === (action.type === 'create' ? action.temporaryId : status.id)
                        ? status
                        : s
                    )
                    .sort(byPosition),
                }
          )
        );
      if (action.type === 'create') setName('');
      if (action.type === 'delete') {
        setDeletingId(null);
        setReplacement('');
      }
      if (action.type === 'delete' || (action.type === 'update' && action.changes.category))
        await client.invalidateQueries({ queryKey: keys.tasks(list.id) });
    },
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="sm">
            {t('m146')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-2xl"
        onEscapeKeyDown={(event) => {
          if (event.target instanceof Element && event.target.closest('[data-inline-edit]'))
            event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('m147')}</DialogTitle>
          <DialogDescription>{t('m148')} </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-1 overflow-y-auto">
          <fieldset disabled={change.isPending} className="space-y-2">
            {list.statuses.map((status, index) => (
              <div
                key={status.id}
                className="rounded-md border p-2"
                data-testid={`status-settings-${status.id}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: colorValue(status.color) }}
                  />
                  <InlineEdit
                    value={status.name}
                    label={t('m149', { v0: status.name })}
                    maxLength={100}
                    className="flex-1 text-sm"
                    onSave={(name) =>
                      change.mutateAsync({ type: 'update', id: status.id, changes: { name } })
                    }
                  />
                  <CompactSelect
                    className="compact-select w-24"
                    aria-label={t('m150', { v0: status.name })}
                    value={status.color}
                    onChange={(e) =>
                      change.mutate({
                        type: 'update',
                        id: status.id,
                        changes: { color: e.target.value },
                      })
                    }
                  >
                    {!COLORS.includes(status.color) && (
                      <option value={status.color}>{colorLabel(status.color)}</option>
                    )}
                    {COLORS.map((color) => (
                      <option key={color} value={color}>
                        {colorLabel(color)}
                      </option>
                    ))}
                  </CompactSelect>
                  <CompactSelect
                    className="compact-select w-28"
                    aria-label={t('m151', { v0: status.name })}
                    value={status.category}
                    onChange={(e) =>
                      change.mutate({
                        type: 'update',
                        id: status.id,
                        changes: { category: e.target.value as Status['category'] },
                      })
                    }
                  >
                    <option value="active">{t('m152')}</option>
                    <option value="completed">{t('m153')}</option>
                  </CompactSelect>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('m154', { v0: status.name })}
                    disabled={index === 0}
                    onClick={() =>
                      change.mutate({
                        type: 'update',
                        id: status.id,
                        changes: {},
                        anchor: { nextId: list.statuses[index - 1].id },
                        targetIndex: index - 1,
                      })
                    }
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('m155', { v0: status.name })}
                    disabled={index === list.statuses.length - 1}
                    onClick={() =>
                      change.mutate({
                        type: 'update',
                        id: status.id,
                        changes: {},
                        anchor: { previousId: list.statuses[index + 1].id },
                        targetIndex: index + 1,
                      })
                    }
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('m156', { v0: status.name })}
                    disabled={list.statuses.length === 1}
                    onClick={() => {
                      setDeletingId(status.id);
                      setReplacement('');
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {deletingId === status.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
                    <CompactSelect
                      className="compact-select flex-1"
                      aria-label={t('m157')}
                      value={replacement}
                      onChange={(e) => setReplacement(e.target.value)}
                    >
                      <option value="">{t('m158')}</option>
                      {list.statuses
                        .filter((s) => s.id !== status.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {t('m159')} {s.name}
                          </option>
                        ))}
                    </CompactSelect>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() =>
                        change.mutate({
                          type: 'delete',
                          id: status.id,
                          replacementStatusId: replacement || undefined,
                        })
                      }
                    >
                      {t('m160')}{' '}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeletingId(null)}>
                      {t('m086')}{' '}
                    </Button>
                  </div>
                )}
              </div>
            ))}
            <form
              className="flex gap-2 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim())
                  change.mutate({
                    type: 'create',
                    name: name.trim(),
                    temporaryId: crypto.randomUUID(),
                  });
              }}
            >
              <Input
                aria-label={t('m161')}
                placeholder={t('m162')}
                value={name}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Button type="submit" disabled={!name.trim()}>
                <Plus />
                {t('m163')}{' '}
              </Button>
            </form>
          </fieldset>
        </div>
        <p role="status" className="text-muted-foreground text-xs">
          {change.isPending ? t('m050') : change.isError ? t('m164') : t('m165')}
        </p>
      </DialogContent>
    </Dialog>
  );
}
