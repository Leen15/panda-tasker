import { ProjectMenu } from './project-menu';
import { formatCount } from '@/lib/format';
import { t } from '@/lib/i18n';
import { ProjectMembers } from '../users/admin-page';
import { SelectionScope } from '../tasks/selection';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { Link as LinkIcon, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useLists, useProjectChange, useProjectReference } from '@/features/workspace/queries';
import { EntityDialog, type EntityAction } from '@/features/workspace/entity-dialogs';
import { ListSection } from '@/features/lists/list-section';
import { EntityTitle } from '@/features/shared/entity-title';
import { Loading, QueryError } from '@/features/shared/feedback';
import { Button } from '@/components/ui/button';

export function ProjectView() {
  const { projectId: reference } = useParams({ from: '/projects/$projectId' });
  const projectReference = useProjectReference(reference);
  const project = projectReference.data;
  const projectId = project?.id ?? '';
  const redirectCode =
    project && reference !== project.id && reference !== project.code ? project.code : undefined;
  const navigate = useNavigate();
  useEffect(() => {
    if (redirectCode)
      void navigate({
        to: '/projects/$projectId',
        params: { projectId: redirectCode },
        replace: true,
        search: (previous) => previous,
      });
  }, [navigate, redirectCode]);
  const lists = useLists(projectId);
  const change = useProjectChange();
  const [action, setAction] = useState<EntityAction | null>(null);
  if (projectReference.isError || lists.isError)
    return (
      <QueryError
        retry={() => {
          if (projectReference.isError) void projectReference.refetch();
          else void lists.refetch();
        }}
      />
    );
  if (!project || redirectCode || lists.isPending) return <Loading />;
  return (
    <SelectionScope key={projectId} projectId={projectId}>
      <main className="min-w-0 px-5 py-8 md:px-10">
        <div className="mb-6 flex items-center gap-2">
          <div className="min-w-0">
            <p className="text-muted-foreground mb-2 text-xs">
              {project.code} · {formatCount(lists.data.length)} {t('m400')}
            </p>
            <h1 className="min-w-0" title={project.name}>
              <EntityTitle
                kind="project"
                id={projectId}
                className="max-w-full text-2xl font-semibold tracking-tight"
                label={t('m401')}
                value={project.name}
                onSave={(name) => change.mutateAsync({ id: projectId, name })}
              />
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1 pt-5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('copyLink')}
              onClick={() => {
                void navigator.clipboard
                  .writeText(new URL(`/projects/${project.code}`, window.location.origin).href)
                  .then(() => toast.success(t('linkCopied')))
                  .catch(() => toast.error(t('copyLinkFailed')));
              }}
            >
              <LinkIcon />
            </Button>
            <ProjectMenu project={project} onAction={setAction}>
              <Button variant="ghost" size="icon-sm" aria-label={t('m362', { v0: project.name })}>
                <MoreHorizontal />
              </Button>
            </ProjectMenu>
            <ProjectMembers projectId={projectId} />
          </div>
        </div>
        <div className="space-y-12">
          {lists.data.map((list) => (
            <ListSection key={list.id} list={list} />
          ))}
        </div>
        {!lists.data.length && (
          <div className="text-muted-foreground rounded-lg border border-dashed px-6 py-16 text-center">
            {t('m402')}{' '}
          </div>
        )}
        {action && <EntityDialog action={action} onClose={() => setAction(null)} />}
      </main>
    </SelectionScope>
  );
}
export function ListView() {
  const { projectId: reference, listId } = useParams({
    from: '/projects/$projectId/lists/$listId',
  });
  const projectReference = useProjectReference(reference);
  const project = projectReference.data;
  const projectId = project?.id ?? '';
  const redirectCode =
    project && reference !== project.id && reference !== project.code ? project.code : undefined;
  const navigate = useNavigate();
  useEffect(() => {
    if (redirectCode)
      void navigate({
        to: '/projects/$projectId/lists/$listId',
        params: { projectId: redirectCode, listId },
        replace: true,
        search: (previous) => previous,
      });
  }, [listId, navigate, redirectCode]);
  const lists = useLists(projectId);
  if (projectReference.isError) return <QueryError retry={projectReference.refetch} />;
  if (redirectCode || lists.isPending) return <Loading />;
  if (lists.isError) return <QueryError retry={lists.refetch} />;
  const list = lists.data.find((l) => l.id === listId);
  if (!list) return <main className="p-10">{t('m403')}</main>;
  return (
    <SelectionScope key={listId} projectId={projectId}>
      <main className="min-w-0 px-5 py-8 md:px-10">
        <nav
          aria-label={t('m404')}
          className="text-muted-foreground mb-7 flex items-center gap-2 text-xs"
        >
          <Link
            to="/projects/$projectId"
            params={{ projectId: project?.code ?? projectId }}
            className="hover:text-foreground"
          >
            {project?.name ?? t('m304')}
          </Link>
          <span>{t('m305')}</span>
          <span className="text-foreground">{list.name}</span>
        </nav>
        <ListSection key={list.id} list={list} />
      </main>
    </SelectionScope>
  );
}
