import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Circle, CircleDashed } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { t } from '@/lib/i18n';
import { colorValue } from '@/lib/format';
import type { Task, TaskList } from '@/lib/types';
import { useTaskActions } from './queries';

export function TaskStatusToggle({
  task,
  list,
  disabled,
}: {
  task: Task;
  list: TaskList;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const actions = useTaskActions(list.id);
  const [isResolving, setResolving] = useState(false);
  const status = list.statuses.find((candidate) => candidate.id === task.statusId);
  const isCompleted = status?.category === 'completed';
  const label = t(isCompleted ? 'markNotDone' : 'markDone');
  const firstActive = list.statuses.find((candidate) => candidate.category === 'active');
  const completed = list.statuses.find((candidate) => candidate.category === 'completed');
  const toggle = async () => {
    let next = completed;
    if (isCompleted) {
      setResolving(true);
      try {
        const activity = await client.fetchQuery({
          queryKey: keys.activity(task.id),
          queryFn: () => api.activity(task.id),
          staleTime: 0,
        });
        const latest = [...activity]
          .reverse()
          .find(
            (entry) =>
              entry.type === 'status_changed' &&
              typeof entry.payload.to === 'object' &&
              entry.payload.to !== null &&
              'id' in entry.payload.to &&
              entry.payload.to.id === task.statusId
          );
        const from = latest?.payload.from;
        next =
          list.statuses.find(
            (candidate) =>
              candidate.category === 'active' &&
              typeof from === 'object' &&
              from !== null &&
              'id' in from &&
              candidate.id === from.id
          ) ?? firstActive;
      } finally {
        setResolving(false);
      }
    }
    if (!next) return;
    await actions.mutateAsync({ type: 'update', id: task.id, changes: { statusId: next.id } });
    toast.success(t(isCompleted ? 'taskReopened' : 'taskCompleted'), {
      action: {
        label: t('undoAction'),
        onClick: () =>
          actions.mutate({ type: 'update', id: task.id, changes: { statusId: task.statusId } }),
      },
    });
  };
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-busy={actions.isPending || isResolving}
          disabled={
            disabled ||
            actions.isPending ||
            isResolving ||
            (isCompleted ? !firstActive : !completed)
          }
          className="shrink-0"
          onClick={() => void toggle().catch(() => {})}
        >
          {isCompleted ? (
            <span className="flex size-4 items-center justify-center rounded-full bg-emerald-500 text-slate-950">
              <Check className="size-3" strokeWidth={3} />
            </span>
          ) : status?.id === firstActive?.id ? (
            <CircleDashed
              className="size-4"
              style={{ color: colorValue(status?.color ?? 'slate') }}
            />
          ) : (
            <Circle className="size-4" style={{ color: colorValue(status?.color ?? 'slate') }} />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
