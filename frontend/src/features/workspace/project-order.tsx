import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { generateKeyBetween } from 'fractional-indexing';
import { ArrowUpRight, FolderClosed, GripVertical } from 'lucide-react';
import { api } from '@/lib/api';
import { byPosition, colorValue } from '@/lib/format';
import { keys } from '@/lib/query-client';
import { t } from '@/lib/i18n';
import { dragAccessibility } from '@/lib/drag-accessibility';
import type { Anchor, Project } from '@/lib/types';
import { Button } from '@/components/ui/button';

function ProjectRow({ project, disabled }: { project: Project; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: project.id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-project-id={project.id}
      className="group flex items-center gap-2 bg-background px-2 hover:bg-accent"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="touch-none shrink-0 text-muted-foreground"
        disabled={disabled}
        aria-label={t('reorderProject', { name: project.name })}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </Button>
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.code }}
        className="flex min-w-0 flex-1 items-center gap-4 py-5"
      >
        <FolderClosed className="size-5 shrink-0" style={{ color: colorValue(project.color) }} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{project.name}</h2>
          {project.description && (
            <p className="mt-1 truncate text-xs text-muted-foreground">{project.description}</p>
          )}
        </div>
        <ArrowUpRight className="size-4 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </Link>
    </div>
  );
}

export function ProjectOrder({ projects }: { projects: Project[] }) {
  const client = useQueryClient();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const change = useMutation({
    mutationFn: ({ id, anchor }: { id: string; anchor: Anchor }) => api.moveProject(id, anchor),
    onMutate: async ({ id, anchor }) => {
      await client.cancelQueries({ queryKey: keys.projects });
      const previous = client.getQueryData<Project[]>(keys.projects);
      const others = previous?.filter((project) => project.id !== id) ?? [];
      const index = anchor.previousId
        ? others.findIndex((project) => project.id === anchor.previousId) + 1
        : others.findIndex((project) => project.id === anchor.nextId);
      const position = generateKeyBetween(
        others[index - 1]?.position ?? null,
        others[index]?.position ?? null
      );
      client.setQueryData<Project[]>(
        keys.projects,
        previous
          ?.map((project) => (project.id === id ? { ...project, position } : project))
          .sort(byPosition)
      );
      return { previous };
    },
    onError: (_error, _input, context) => client.setQueryData(keys.projects, context?.previous),
    onSuccess: (project) =>
      client.setQueryData<Project[]>(keys.projects, (rows) =>
        rows?.map((row) => (row.id === project.id ? project : row)).sort(byPosition)
      ),
  });
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={dragAccessibility()}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id || change.isPending) return;
        const from = projects.findIndex((project) => project.id === active.id);
        const to = projects.findIndex((project) => project.id === over.id);
        if (from < 0 || to < 0) return;
        const ordered = arrayMove(projects, from, to);
        change.mutate({
          id: String(active.id),
          anchor: to > 0 ? { previousId: ordered[to - 1].id } : { nextId: ordered[1].id },
        });
      }}
    >
      <SortableContext items={projects} strategy={verticalListSortingStrategy}>
        <div className="divide-y">
          {projects.map((project) => (
            <ProjectRow key={project.id} project={project} disabled={change.isPending} />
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
