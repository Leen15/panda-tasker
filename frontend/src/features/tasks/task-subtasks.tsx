import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty,
} from '@/components/ui/command';
import type { TaskDetail, TaskList } from '@/lib/types';
import { t } from '@/lib/i18n';
import { CompactAddTask } from './compact-add-task';
import { AssigneeCombobox } from './assignee-combobox';
import { StatusChip } from './status-chip';
import { useTaskActions, useTasks } from './queries';
import { Loading, QueryError } from '../shared/feedback';

export function TaskSubtasks({
  task,
  list,
  isFullPage,
}: {
  task: TaskDetail;
  list: TaskList;
  isFullPage: boolean;
}) {
  const tasks = useTasks(task.listId, { archived: 'include' });
  const actions = useTaskActions(task.listId);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const openTask = (reference: string) =>
    void (isFullPage
      ? navigate({ to: '/tasks/$taskId', params: { taskId: reference } })
      : navigate({
          to: '.',
          search: (previous) => ({ ...previous, task: reference }),
          resetScroll: false,
        }));
  const children = tasks.data?.tasks.filter((child) => child.parentId === task.id) ?? [];
  const parent = tasks.data?.tasks.find((candidate) => candidate.id === task.parentId);
  return (
    <section aria-label="Subtask" className="space-y-2">
      <h2 className="text-xs font-medium">Subtask</h2>
      {task.parentId && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            className="max-w-full truncate text-primary hover:underline"
            onClick={() => openTask(parent?.code ?? task.parentId!)}
          >
            {t('parentTask')}: {parent?.title ?? task.parentTitle}
          </button>
          <Button
            variant="ghost"
            size="sm"
            disabled={actions.isPending}
            onClick={() =>
              actions.mutate({ type: 'update', id: task.id, changes: { parentId: null } })
            }
          >
            {t('removeParent')}
          </Button>
        </div>
      )}
      {!task.parentId && (
        <>
          {tasks.isPending && <Loading />}
          {tasks.isError && <QueryError retry={tasks.refetch} />}
          <ul className="divide-y rounded border">
            {children.map((child) => (
              <li
                key={child.id}
                className={`flex items-center gap-2 px-2 py-1 ${child.archivedAt ? 'opacity-60' : ''}`}
              >
                <StatusChip
                  task={child}
                  list={list}
                  disabled={actions.isPending}
                  onSave={(changes) =>
                    actions.mutateAsync({ type: 'update', id: child.id, changes })
                  }
                />
                <button
                  className="min-w-0 flex-1 truncate text-left text-xs hover:text-primary"
                  onClick={() => openTask(child.code || child.id)}
                >
                  {child.title}
                </button>
                <AssigneeCombobox
                  task={child}
                  projectId={task.projectId}
                  disabled={actions.isPending}
                  onSave={(changes) =>
                    actions.mutateAsync({ type: 'update', id: child.id, changes })
                  }
                />
              </li>
            ))}
          </ul>
          <CompactAddTask
            name={task.title}
            disabled={actions.isPending}
            label={t('addSubtask')}
            create={(title) =>
              actions.mutateAsync({
                type: 'create',
                parentId: task.id,
                title,
                statusId: task.statusId,
                temporaryId: crypto.randomUUID(),
              })
            }
          />
        </>
      )}
      {!task.subtaskCount && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="outline" disabled={actions.isPending || !tasks.isSuccess}>
              {t('setParent')}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-0" align="start">
            <Command>
              <CommandInput aria-label={t('searchParent')} placeholder={t('searchParent')} />
              <CommandList>
                <CommandEmpty>{t('m327')}</CommandEmpty>
                {tasks.data?.tasks
                  .filter((candidate) => candidate.id !== task.id && !candidate.parentId)
                  .map((candidate) => (
                    <CommandItem
                      key={candidate.id}
                      value={`${candidate.title} ${candidate.id}`}
                      onSelect={() => {
                        void actions
                          .mutateAsync({
                            type: 'update',
                            id: task.id,
                            changes: { parentId: candidate.id },
                          })
                          .then(() => setOpen(false))
                          .catch(() => {});
                      }}
                    >
                      {candidate.title}
                    </CommandItem>
                  ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </section>
  );
}
