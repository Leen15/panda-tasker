import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { generateKeyBetween } from 'fractional-indexing';
import { ArrowUpRight, List as ListIcon, GripVertical } from 'lucide-react';
import { api } from '@/lib/api';
import { byPosition } from '@/lib/format';
import { keys } from '@/lib/query-client';
import { t } from '@/lib/i18n';
import { dragAccessibility } from '@/lib/drag-accessibility';
import type { Anchor, TaskList } from '@/lib/types';
import { Button } from '@/components/ui/button';

function ListRow({
  list,
  projectCode,
  disabled,
}: {
  list: TaskList;
  projectCode: string;
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: list.id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-list-id={list.id}
      className="group flex items-center gap-2 bg-background px-2 hover:bg-accent"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="touch-none shrink-0 text-muted-foreground"
        disabled={disabled}
        aria-label={t('reorderList', { name: list.name })}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </Button>
      <Link
        to="/projects/$projectId/lists/$listId"
        params={{ projectId: projectCode, listId: list.id }}
        className="flex min-w-0 flex-1 items-center gap-4 py-5"
      >
        <ListIcon className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{list.name}</h2>
        </div>
        <ArrowUpRight className="size-4 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </Link>
    </div>
  );
}

export function ListOrder({
  projectId,
  projectCode,
  lists,
}: {
  projectId: string;
  projectCode: string;
  lists: TaskList[];
}) {
  const client = useQueryClient();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const change = useMutation({
    mutationFn: ({ id, anchor }: { id: string; anchor: Anchor }) =>
      api.moveList(id, projectId, anchor),
    onMutate: async ({ id, anchor }) => {
      await client.cancelQueries({ queryKey: keys.lists(projectId) });
      const previous = client.getQueryData<TaskList[]>(keys.lists(projectId));
      const others = previous?.filter((list) => list.id !== id) ?? [];
      const index = anchor.previousId
        ? others.findIndex((list) => list.id === anchor.previousId) + 1
        : others.findIndex((list) => list.id === anchor.nextId);
      const position = generateKeyBetween(
        others[index - 1]?.position ?? null,
        others[index]?.position ?? null
      );
      client.setQueryData<TaskList[]>(
        keys.lists(projectId),
        previous?.map((list) => (list.id === id ? { ...list, position } : list)).sort(byPosition)
      );
      return { previous };
    },
    onError: (_error, _input, context) =>
      client.setQueryData(keys.lists(projectId), context?.previous),
    onSuccess: (list) =>
      client.setQueryData<TaskList[]>(keys.lists(projectId), (rows) =>
        rows?.map((row) => (row.id === list.id ? list : row)).sort(byPosition)
      ),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.overview });
    },
  });
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={dragAccessibility()}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id || change.isPending) return;
        const from = lists.findIndex((list) => list.id === active.id);
        const to = lists.findIndex((list) => list.id === over.id);
        if (from < 0 || to < 0) return;
        const ordered = arrayMove(lists, from, to);
        change.mutate({
          id: String(active.id),
          anchor: to > 0 ? { previousId: ordered[to - 1].id } : { nextId: ordered[1].id },
        });
      }}
    >
      <SortableContext items={lists} strategy={verticalListSortingStrategy}>
        <div className="divide-y">
          {lists.map((list) => (
            <ListRow
              key={list.id}
              list={list}
              projectCode={projectCode}
              disabled={change.isPending}
            />
          ))}
        </div>
      </SortableContext>
      {change.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('m050')}
        </p>
      )}
      {change.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t('m174')}
        </p>
      )}
    </DndContext>
  );
}
