import { showError } from '@/lib/query-client';
import { ContainerMoveDialog } from '../workspace/container-move-dialog';
import { api } from '@/lib/api';
import { useRef, useState } from 'react';
import { TaskDeleteDialog } from './task-delete-dialog';
import { useSubtaskContext } from './use-subtask-tree';
import { t } from '@/lib/i18n';
import { useNavigate } from '@tanstack/react-router';
import {
  FolderInput,
  Trash2,
  Copy,
  CircleDot,
  MoreHorizontal,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import type { Task, Status } from '@/lib/types';
import { useTaskActions } from './queries';

export function TaskRowMenu({
  task,
  disabled,
  reorderTasks,
  statuses,
}: {
  task: Task;
  disabled: boolean;
  reorderTasks?: Task[];
  statuses?: Status[];
}) {
  const [isOpen, setOpen] = useState(false);
  const touch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [moveProjectId, setMoveProjectId] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const tree = useSubtaskContext();
  const change = useTaskActions(task.listId);
  const navigate = useNavigate();
  return (
    <>
      <DropdownMenu open={isOpen} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 text-muted-foreground"
            aria-label={t('m323', { v0: task.title })}
            disabled={disabled || change.isPending}
            onPointerDown={(event) => {
              touch.current = null;
              if (event.pointerType !== 'touch') return;
              // Radix opens on pointerdown by default, before a scroll can be detected.
              event.preventDefault();
              touch.current = { x: event.clientX, y: event.clientY, moved: false };
            }}
            onPointerMove={(event) => {
              if (!touch.current) return;
              if (Math.hypot(event.clientX - touch.current.x, event.clientY - touch.current.y) > 8)
                touch.current.moved = true;
            }}
            onPointerCancel={() => {
              if (touch.current) touch.current.moved = true;
            }}
            onClick={() => {
              if (touch.current && !touch.current.moved) setOpen((open) => !open);
              touch.current = null;
            }}
          >
            <MoreHorizontal className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {!task.parentId && tree && (
            <DropdownMenuItem onSelect={() => tree.add(task.id)}>
              {t('addSubtask')}
            </DropdownMenuItem>
          )}
          {statuses && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <CircleDot className="size-4" />
                {t('m015')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {statuses.map((status) => (
                  <DropdownMenuItem
                    key={status.id}
                    onSelect={() =>
                      change.mutate({
                        type: 'update',
                        id: task.id,
                        changes: { statusId: status.id },
                      })
                    }
                  >
                    {status.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}

          {reorderTasks &&
            [
              {
                label: t('m154', { v0: task.title }),
                icon: <ArrowUp />,
                target: reorderTasks.findIndex((candidate) => candidate.id === task.id) - 1,
                up: true,
              },
              {
                label: t('m155', { v0: task.title }),
                icon: <ArrowDown />,
                target: reorderTasks.findIndex((candidate) => candidate.id === task.id) + 1,
                up: false,
              },
              { label: t('moveToTop'), icon: <ArrowUpToLine />, target: 0, up: true },
              {
                label: t('moveToBottom'),
                icon: <ArrowDownToLine />,
                target: reorderTasks.length - 1,
                up: false,
              },
            ].map(({ label, icon, target, up }) => (
              <DropdownMenuItem
                key={label}
                disabled={
                  target < 0 || target >= reorderTasks.length || reorderTasks[target].id === task.id
                }
                onSelect={() =>
                  change.mutate({
                    type: 'move',
                    id: task.id,
                    statusId: task.statusId,
                    anchor: up
                      ? { nextId: reorderTasks[target].id }
                      : { previousId: reorderTasks[target].id },
                  })
                }
              >
                {icon}
                {label}
              </DropdownMenuItem>
            ))}
          <DropdownMenuItem
            onSelect={() => {
              void change
                .mutateAsync({ type: 'duplicate', id: task.id })
                .then((copy) =>
                  navigate({
                    to: '.',
                    search: (previous) => ({ ...previous, task: copy.code }),
                    resetScroll: false,
                  })
                )
                .catch(() => {});
            }}
          >
            <Copy />
            {t('m308')}{' '}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              void api
                .task(task.id)
                .then((detail) => setMoveProjectId(detail.projectId))
                .catch(showError);
            }}
          >
            <FolderInput />
            {t('moveTask')}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            <Trash2 />
            {t('deleteTask')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {moveProjectId && (
        <ContainerMoveDialog
          entity={{ kind: 'task', task }}
          sourceProjectId={moveProjectId}
          onClose={() => setMoveProjectId(null)}
        />
      )}
      {isDeleting && <TaskDeleteDialog task={task} onClose={() => setDeleting(false)} />}
    </>
  );
}
