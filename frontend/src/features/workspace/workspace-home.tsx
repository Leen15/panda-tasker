import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  Circle,
  FolderClosed,
  GripVertical,
  List,
  Plus,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { keys } from '@/lib/query-client';
import { colorValue, formatCount, formatDate } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { WorkspaceOverview } from '@/lib/types';
import { useContext } from '../users/queries';
import { Loading, QueryError } from '../shared/feedback';
import { EntityDialog } from './entity-dialogs';
import { ProjectOrder } from './project-order';
import { useProjects } from './queries';

type OverviewProject = WorkspaceOverview['projects'][number];

function ProjectCard({ project }: { project: OverviewProject }) {
  const color = colorValue(project.color);
  return (
    <article
      data-project-id={project.id}
      className="group relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow hover:shadow-md"
    >
      <div className="h-1" style={{ backgroundColor: color }} />
      <div className="flex-1 p-5">
        <Link
          to="/projects/$projectId"
          params={{ projectId: project.code }}
          className="flex items-start gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-lg"
            style={{ color, backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)` }}
          >
            {project.icon || <FolderClosed className="size-5" />}
          </span>
          <div className="min-w-0 flex-1 py-0.5">
            <h2 className="truncate font-semibold tracking-tight">{project.name}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {project.lists.length === 1
                ? t('overviewOneList')
                : t('overviewListCount', { count: project.lists.length })}
            </p>
          </div>
          <ArrowUpRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
        </Link>
        {project.description && (
          <p className="mt-4 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {project.description}
          </p>
        )}
        <dl className="mt-6 grid grid-cols-3 gap-2">
          {[
            { label: t('overviewOpen'), value: project.open, className: '' },
            {
              label: t('overviewOverdue'),
              value: project.overdue,
              className: project.overdue ? 'text-destructive' : '',
            },
            { label: t('overviewDueSoon'), value: project.dueSoon, className: '' },
          ].map((stat) => (
            <div key={stat.label} className={stat.className}>
              <dd className="text-2xl font-semibold tracking-tight tabular-nums">
                {formatCount(stat.value)}
              </dd>
              <dt className="mt-1 text-[11px] text-muted-foreground">{stat.label}</dt>
            </div>
          ))}
        </dl>
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <CheckCheck className="size-3.5" />
              {t('overviewCompleted', { count: project.completed })}
            </span>
            <span className="tabular-nums">{project.completionPercent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={t('overviewProgress', { name: project.name })}
            aria-valuenow={project.completionPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${project.completionPercent}%`, backgroundColor: color }}
            />
          </div>
        </div>
      </div>
      <nav
        aria-label={t('overviewProjectLists', { name: project.name })}
        className="flex max-h-28 flex-wrap gap-1.5 overflow-auto border-t bg-muted/25 px-5 py-3"
      >
        {project.lists.map((list) => (
          <Link
            key={list.id}
            to="/projects/$projectId/lists/$listId"
            params={{ projectId: project.code, listId: list.id }}
            className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <List className="size-3 shrink-0" />
            <span className="truncate">{list.name}</span>
          </Link>
        ))}
        {!project.lists.length && (
          <span className="py-1 text-xs text-muted-foreground">{t('overviewNoLists')}</span>
        )}
      </nav>
    </article>
  );
}

export function WorkspaceHome() {
  const context = useContext();
  const projects = useProjects();
  const overview = useQuery({
    queryKey: keys.overview,
    queryFn: ({ signal }) => api.overview(signal),
    staleTime: 0,
  });
  const [isCreating, setCreating] = useState(false);
  const [isReordering, setReordering] = useState(false);
  // Share the optimistic project order with the sidebar and existing reorder dialog.
  const positions = new Map(projects.data?.map((project) => [project.id, project.position]));
  const cards = overview.data?.projects.slice().sort((a, b) => {
    const left = positions.get(a.id) ?? a.position;
    const right = positions.get(b.id) ?? b.position;
    return left < right ? -1 : left > right ? 1 : a.id.localeCompare(b.id);
  });
  return (
    <main className="mx-auto w-full max-w-7xl px-5 py-8 md:px-10 md:py-12">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="mb-3 text-xs font-medium uppercase tracking-widest text-primary">
            {t('m322')}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{t('m393')}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            {t('overviewIntro')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="md:w-auto md:gap-1.5 md:px-2.5"
                aria-label={t('overviewReorder')}
                disabled={!projects.data?.length}
                onClick={() => setReordering(true)}
              >
                <GripVertical />
                <span className="hidden md:inline">{t('overviewReorder')}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('overviewReorder')}</TooltipContent>
          </Tooltip>
          {context.data?.isAdmin && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  className="md:w-auto md:gap-1.5 md:px-2.5"
                  aria-label={t('m395')}
                  onClick={() => setCreating(true)}
                >
                  <Plus />
                  <span className="hidden md:inline">{t('m395')}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('m395')}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </header>
      {overview.isPending ? (
        <Loading />
      ) : overview.isError ? (
        <QueryError retry={overview.refetch} />
      ) : (
        <>
          <section aria-label={t('m393')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {cards?.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
            {!cards?.length && (
              <p className="col-span-full rounded-xl border border-dashed py-14 text-center text-sm text-muted-foreground">
                {context.data?.isAdmin ? t('m396') : t('m397')}
              </p>
            )}
          </section>
          <section className="mt-12" aria-labelledby="my-open-tasks">
            <div className="mb-4 flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg border bg-card">
                <CalendarDays className="size-4 text-primary" />
              </span>
              <div>
                <h2 id="my-open-tasks" className="font-semibold tracking-tight">
                  {t('overviewMyTasks')}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('overviewMyTasksHint')}</p>
              </div>
              <span className="ml-auto rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums">
                {formatCount(overview.data.myTasks.length)}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border bg-card">
              {overview.data.myTasks.map((task) => (
                <Link
                  key={task.id}
                  to="/tasks/$taskId"
                  params={{ taskId: task.code }}
                  className="flex items-center gap-3 border-b px-4 py-3 last:border-0 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
                >
                  <Circle
                    className="size-4 shrink-0"
                    style={{ color: colorValue(task.projectColor) }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{task.title}</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {task.projectName} <span className="px-1 text-muted-foreground/50">/</span>{' '}
                      {task.listName}
                    </p>
                  </div>
                  <div
                    className={`shrink-0 text-right text-xs ${task.isOverdue ? 'text-destructive' : 'text-muted-foreground'}`}
                  >
                    {task.dueDate ? (
                      <time dateTime={task.dueDate}>{formatDate(task.dueDate)}</time>
                    ) : (
                      t('overviewNoDate')
                    )}
                    {task.isOverdue && (
                      <p className="mt-1 text-[10px] font-medium">{t('overviewOverdue')}</p>
                    )}
                  </div>
                  <ArrowUpRight className="hidden size-4 text-muted-foreground sm:block" />
                </Link>
              ))}
              {!overview.data.myTasks.length && (
                <div className="px-6 py-10 text-center">
                  <CheckCheck className="mx-auto mb-3 size-6 text-muted-foreground" />
                  <p className="text-sm font-medium">{t('overviewNoTasks')}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{t('overviewNoTasksHint')}</p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
      <Dialog open={isReordering} onOpenChange={setReordering}>
        <DialogContent>
          <DialogTitle>{t('overviewReorder')}</DialogTitle>
          <DialogDescription>{t('overviewReorderHint')}</DialogDescription>
          {projects.isError ? (
            <QueryError retry={projects.refetch} />
          ) : (
            <div className="max-h-[60dvh] overflow-y-auto">
              <ProjectOrder projects={projects.data ?? []} />
            </div>
          )}
        </DialogContent>
      </Dialog>
      {isCreating && (
        <EntityDialog
          action={{ kind: 'project', mode: 'create' }}
          onClose={() => {
            setCreating(false);
            void overview.refetch();
          }}
        />
      )}
    </main>
  );
}
