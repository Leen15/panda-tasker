import { useSubtaskContext } from './use-subtask-tree';
import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, GitBranch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Task } from '@/lib/types';
import { t } from '@/lib/i18n';
import { CompactAddTask } from './compact-add-task';
import { useTaskActions } from './queries';

export function SubtaskToggle({ task }: { task: Task }) {
  const tree = useSubtaskContext();
  if (!tree || tree.isNested(task) || !task.subtaskCount) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 w-5 min-w-0! px-0 text-muted-foreground hover:bg-transparent aria-expanded:bg-transparent aria-expanded:text-muted-foreground"
      data-testid="subtask-toggle"
      aria-label={t('subtasksOf', { title: task.title })}
      aria-expanded={tree.expanded.includes(task.id)}
      onClick={() => tree.toggle(task.id)}
    >
      <ChevronDown className={`size-3 ${tree.expanded.includes(task.id) ? '' : '-rotate-90'}`} />
    </Button>
  );
}
export function SubtaskCount({ task }: { task: Task }) {
  const tree = useSubtaskContext();
  if (!tree || tree.isNested(task) || !task.subtaskCount) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 gap-1 px-1 text-[11px] font-normal text-muted-foreground hover:bg-transparent aria-expanded:bg-transparent aria-expanded:text-muted-foreground"
      data-testid="subtask-count"
      aria-label={t('subtasksOf', { title: task.title })}
      aria-expanded={tree.expanded.includes(task.id)}
      onClick={() => tree.toggle(task.id)}
    >
      <GitBranch aria-hidden className="size-3" />
      {task.subtaskCount}
    </Button>
  );
}
export function ParentBreadcrumb({ task }: { task: Task }) {
  const navigate = useNavigate();
  const tree = useSubtaskContext();
  if (!task.parentId || tree?.isNested(task)) return null;
  return (
    <button
      className="block max-w-full truncate text-[10px] text-muted-foreground hover:text-primary"
      onClick={() => void navigate({ to: '/tasks/$taskId', params: { taskId: task.parentId! } })}
    >
      {t('parentTask')}: {task.parentTitle ?? task.parentId}
    </button>
  );
}
export function ExpandSubtasks() {
  const tree = useSubtaskContext();
  if (!tree?.tasks.some((task) => task.subtaskCount)) return null;
  return (
    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={tree.toggleAll}>
      {t(tree.allExpanded ? 'collapseSubtasks' : 'expandSubtasks')}
    </Button>
  );
}
export function SubtaskInlineAdd({ parent }: { parent: Task }) {
  const tree = useSubtaskContext();
  const actions = useTaskActions(parent.listId);
  if (tree?.adding !== parent.id) return null;
  return (
    <div className="pl-8" data-testid="inline-subtask-add">
      <CompactAddTask
        initiallyEditing
        name={parent.title}
        disabled={actions.isPending}
        onCancel={tree.finishAdd}
        create={async (title) => {
          await actions.mutateAsync({
            type: 'create',
            title,
            statusId: parent.statusId,
            parentId: parent.id,
            temporaryId: crypto.randomUUID(),
          });
          tree.finishAdd();
        }}
      />
    </div>
  );
}
